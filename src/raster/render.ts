// render.ts — CPU rasterizer orchestration (MCP_M1_PLAN fact 6/7/8/9). Pure:
// same inputs ⇒ same bytes. Steps a real Effect at fixed dt = 1/60 from t=0;
// requested times snap to step boundaries (fact 8) so every rendered frame sits
// on the same deterministic trajectory as simulate_effect. Per snapped time, for
// each enabled layer in document order: computeRenderState → (M2) the layer's
// TRAIL pass, then per live particle, transform + rasterize the textured quad
// into a premultiplied framebuffer with the layer's blend mode. The trail draws
// UNDER the layer's sprites, sharing its texture and blend (fact 2), exactly like
// the pixi adapter's child order. DISSOLVE is still NOT rasterized (unscheduled):
// a dissolve-bearing doc renders its sprites unmodified. A CODE layer (schema 15)
// draws its baked sheet frame as one nearest-sampled quad at its document index,
// placed, blended and tinted like the runtime adapters; without `baked` it is
// skipped with a warning (this package never runs layer code, so cannot bake).
import {
  Effect,
  bakedFrameIndex,
  codeFingerprint,
  codeLayerNoBakedWarning,
  codeLayerStaleBakeWarning,
  computeRenderState,
  isEmitterLayer,
  makeRenderBuffers,
  makeTrailGeometryFor,
  serializeParticle,
  type CodeLayer,
  type CodeLayerSlot,
  type EmitterLayer,
  type LayerRenderBuffers,
  type ParticleDoc,
  type Flipbook,
  type TrailGeometry,
  type TrailMode,
} from "@particlr/runtime";
import { Framebuffer, parseBackground, type Background } from "./framebuffer.js";
import { blendFn, type BlendFn } from "./blend.js";
import { prepareTexture, prepareBakedSheet, cellRect, invFrameWidth, type PreparedTexture } from "./texture.js";
import { drawSprite, type Viewport } from "./sprite.js";
import { drawTrailPass } from "./trail.js";
import { fnv1aString } from "./fnv.js";
import { RenderError } from "./errors.js";

const DT = 1 / 60;
const DEG2RAD = Math.PI / 180;

export const DEFAULT_SIZE = 256;
export const MAX_EDGE = 1024;
export const DEFAULT_FRAMES = 16;
export const MAX_FRAMES = 64;
export const SHEET_MAX_EDGE = 1536;
const MARGIN = 0.12; // 12% each side (fact 7)
export const MAX_DURATION = 60; // completion-probe ceiling AND explicit-time ceiling, seconds
const FALLBACK_VIEW = 100; // world-unit box when nothing ever spawns
/** fps ceiling (R-4). 240 covers every high-refresh capture rate; anything above
 * it can only ever blow the MAX_FRAMES cap anyway. */
export const MAX_FPS = 240;
/** Ceiling on the frames/fps time RANGE (R-5). `end` comes from the doc
 * (completion probe or `duration`, which the validator only floors at 0.05s), so
 * a doc claiming duration 1e9 would step ~6e10 times. 10 minutes is far past any
 * effect worth contact-sheeting; explicit `times` stay the escape hatch. */
const MAX_RANGE_SECONDS = 600;
/** Total emitted pixels across every returned frame (R-8). 16 Mpx = 16 frames at
 * the 1024px edge cap, or the full 64-frame set at 512², i.e. ≤64 MB of RGBA
 * before PNG+base64 — ~7× the largest possible contact sheet (1536² = 2.4 Mpx),
 * and well under the audit's 64×1024² = 67 Mpx / ~536 MB separate-layout case. */
export const MAX_OUTPUT_PIXELS = 16 * 1024 * 1024;
/** Pixels in ONE supersampled framebuffer (Float32 ×4 ⇒ 16 B/px). Exactly the
 * documented worst case (1024² at 4×, ~268 MB) so no request valid today is
 * rejected; it exists so a MAX_EDGE or supersample change can't silently
 * multiply the transient peak. */
export const MAX_FRAME_PIXELS = 16 * 1024 * 1024;

export interface RenderOptions {
  seed?: number;
  /** Explicit render times (seconds). Overrides frames/fps. */
  times?: number[];
  /** Evenly-spaced frame COUNT over [0, completionTime||duration]. Default 16. */
  frames?: number;
  /** Frames at 0, 1/fps, 2/fps … up to the range end. Overrides `frames`. */
  fps?: number;
  /** Extend the frames/fps time range to duration + overrunSeconds so the loop
   * seam is visible. Looping docs only; ignored (with a warning) otherwise. The
   * explicit `times` path already accepts any time. */
  overrunSeconds?: number;
  width?: number;
  height?: number;
  background?: string;
  /** Explicit world viewport; auto-framed from a bounds scan when omitted. */
  viewport?: { x: number; y: number; width: number; height: number };
  supersample?: 1 | 2 | 4;
  layout?: "sheet" | "separate";
}

export interface RenderedImage {
  rgba: Uint8Array;
  width: number;
  height: number;
}

export interface RenderResult {
  layout: "sheet" | "separate";
  /** The deliverable image(s): one contact sheet, or N separate frames. */
  images: RenderedImage[];
  /** Per-frame straight-RGBA8 images (before sheet assembly) — the golden units. */
  frames: RenderedImage[];
  frameWidth: number;
  frameHeight: number;
  snappedTimes: number[];
  viewport: { x: number; y: number; width: number; height: number };
  grid: { cols: number; rows: number } | null;
  renderHash: string;
  warnings: string[];
  completionTime: number | null;
}

/** Precomputed per-layer render context, reused across every frame + both passes. */
interface LayerCtx {
  tex: PreparedTexture;
  fb: Flipbook | null;
  inv: number;
  blend: BlendFn;
  buffers: LayerRenderBuffers;
  /** Trail ribbon geometry, allocated once at capacity (fact 1); null when the
   * layer has no trail module. Refilled by the trail pass each frame. */
  trailGeom: TrailGeometry | null;
  trailMode: TrailMode | null;
}

/** A drawable code layer (schemaVersion 15): its decoded baked sheet. */
interface CodeCtx {
  layer: CodeLayer;
  sheet: PreparedTexture;
  blend: BlendFn;
}

/** Per-layer contexts, both index-aligned with `fx.layers`. An emitter layer
 * has a LayerCtx and a null CodeCtx; a code layer has a null LayerCtx and a
 * CodeCtx only when it is enabled and its baked sheet decoded. */
interface Ctxs {
  layers: (LayerCtx | null)[];
  code: (CodeCtx | null)[];
}

/** A code layer's context, with the runtime adapters' one-time warnings (the
 * render is one pass, so "once per renderer" is once here). No frozen-param
 * warning: render_effect has no param input, so every param is its default,
 * which is exactly what the baked frames used. */
function buildCodeCtx(layer: CodeLayer, warnings: string[]): CodeCtx | null {
  if (!layer.enabled) return null;
  const baked = layer.baked;
  if (!baked) {
    warnings.push(codeLayerNoBakedWarning(layer.name));
    return null;
  }
  if (baked.fingerprint !== codeFingerprint(layer.source)) warnings.push(codeLayerStaleBakeWarning(layer.name));
  const sheet = prepareBakedSheet(baked.image);
  if (sheet === null) {
    // Same text as the runtime adapters' failed decode.
    warnings.push(`Code layer "${layer.name}": baked frames could not be decoded.`);
    return null;
  }
  return { layer, sheet, blend: blendFn(layer.blend) };
}

/** Build every layer's context in document order (warnings in that order too). */
function buildCtxs(doc: ParticleDoc, warnings: string[]): Ctxs {
  const code: (CodeCtx | null)[] = [];
  const layers = doc.layers.map((layer) => {
    if (!isEmitterLayer(layer)) {
      code.push(buildCodeCtx(layer, warnings));
      return null;
    }
    code.push(null);
    return buildLayerCtx(layer, doc, warnings);
  });
  return { layers, code };
}

/** The baked quad a code slot shows now, or null (one-shot past its end).
 * Placement as every runtime adapter: `width * scale` by `height * scale`
 * centred on the emitter origin plus `offset`, unrotated; the cell is frame
 * `bakedFrameIndex(...)`, row-major from the sheet's top-left. Tint and opacity
 * follow the Pixi v8 adapter: tint RGB quantised to 8 bits, tint alpha times
 * the opacity param, clamped. */
function codeQuad(fx: Effect, slot: CodeLayerSlot, c: CodeCtx): QuadXf | null {
  const layer = c.layer;
  const baked = layer.baked!;
  const k = bakedFrameIndex(fx.normalizedTime(), baked.frames, fx.doc.looping);
  if (k < 0) return null;
  const w = layer.width;
  const h = layer.height;
  const tm = slot.tintMul;
  let a = slot.opacityMul ?? 1;
  let tintR = 1;
  let tintG = 1;
  let tintB = 1;
  if (tm !== null) {
    const q8 = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255))) / 255;
    tintR = q8(tm.r);
    tintG = q8(tm.g);
    tintB = q8(tm.b);
    a *= tm.a;
  }
  return {
    worldX: fx.emitterX + layer.offset.x,
    worldY: fx.emitterY + layer.offset.y,
    ax: w * layer.scale,
    ay: h * layer.scale,
    rot: 0,
    cx: (k % baked.cols) * w,
    cy: Math.floor(k / baked.cols) * h,
    cw: w,
    ch: h,
    tintR,
    tintG,
    tintB,
    alpha: clamp01(a),
  };
}

function buildLayerCtx(layer: EmitterLayer, doc: ParticleDoc, warnings: string[]): LayerCtx {
  const resolved = prepareTexture(layer.texture.ref, doc); // throws RenderError on unsupported embedded
  if (resolved.warning) warnings.push(resolved.warning);
  const fb = layer.texture.frames;
  // R-3: a flipbook grid that doesn't evenly divide the sheet leaves fractional
  // cell rects. The CPU rasterizer clamps taps to whole texels (so no NaN/holes),
  // but edge cells get cropped and won't match the GPU adapters' fractional-UV
  // sampling. Warn ONCE per offending layer/texture so the author can re-slice.
  if (fb !== null && fb.cols * fb.rows > 1 && (resolved.tex.width % fb.cols !== 0 || resolved.tex.height % fb.rows !== 0)) {
    warnings.push(
      `Texture "${layer.texture.ref}" is ${resolved.tex.width}×${resolved.tex.height}px but its flipbook grid is ` +
        `${fb.cols}×${fb.rows}, which does not divide evenly; the CPU renderer clamps frame samples to whole ` +
        `texels and edge cells may be cropped. Use sheet dimensions divisible by the grid.`,
    );
  }
  const max = Math.max(1, layer.emission.maxParticles);
  // Trail geometry sizing is the shared core rule every adapter uses
  // (makeTrailGeometryFor): connect -> ONE ribbon of up to `max` points;
  // perParticle -> `max` ribbons of `maxPoints`, or `max * maxPoints` stamps.
  const trail = layer.trail;
  let trailGeom: TrailGeometry | null = null;
  let trailMode: TrailMode | null = null;
  if (trail !== null) {
    trailGeom = makeTrailGeometryFor(trail, max);
    trailMode = trail.mode;
  }
  return {
    tex: resolved.tex,
    fb,
    inv: invFrameWidth(resolved.tex, fb),
    blend: blendFn(layer.blend),
    buffers: makeRenderBuffers(max),
    trailGeom,
    trailMode,
  };
}

/** Step a fresh Effect and probe the one-shot completion time (fact 7). Looping
 * effects never complete → null (the caller uses `duration` for the range). */
function probeCompletion(doc: ParticleDoc, seed: number): number | null {
  if (doc.looping) return null;
  const fx = new Effect(doc, { seed });
  let done: number | null = null;
  fx.onDone = () => {
    done = fx.time;
  };
  const cap = Math.round(MAX_DURATION / DT);
  for (let s = 0; s < cap && done === null; s++) fx.step(DT);
  return done;
}

const tooManyFrames = (n: number): RenderError =>
  new RenderError(`requested ${n} frames exceeds the cap of ${MAX_FRAMES}; reduce times/fps/frames`);

/** Resolve the requested times, snap each to a 1/60 step index (fact 8).
 * Every path checks its COUNT before materializing the array (R-4) and its
 * per-element magnitude before anything steps an Effect (R-5) — the zod schema
 * bounds the same values, this is the belt for library callers. */
function resolveTimes(opts: RenderOptions, end: number): { times: number[]; indices: number[] } {
  let requested: number[];
  if (opts.times !== undefined && opts.times.length > 0) {
    if (opts.times.length > MAX_FRAMES) throw tooManyFrames(opts.times.length);
    for (const t of opts.times) {
      if (!Number.isFinite(t) || t < 0 || t > MAX_DURATION) {
        throw new RenderError(
          `render time ${t}s is outside the supported range [0, ${MAX_DURATION}]s; each entry in \`times\` is stepped at 1/60s from t=0`,
        );
      }
    }
    requested = opts.times;
  } else {
    if (!Number.isFinite(end) || end > MAX_RANGE_SECONDS) {
      throw new RenderError(
        `the frames/fps range is ${end}s, past the ${MAX_RANGE_SECONDS}s ceiling (the doc's duration/completion time); ` +
          `shorten the doc's duration or pass explicit \`times\``,
      );
    }
    if (opts.fps !== undefined && opts.fps > 0) {
      // Count FIRST: the loop below would otherwise materialize gigabytes for an
      // absurd fps before the MAX_FRAMES check could fire (R-4). The +1 slack
      // leaves the exact count to the loop, whose float accumulation decides
      // whether the last boundary lands inside the range.
      const expected = Math.floor((end + 1e-9) * opts.fps) + 1;
      if (expected > MAX_FRAMES + 1) throw tooManyFrames(expected);
      requested = [];
      for (let t = 0; t <= end + 1e-9; t += 1 / opts.fps) requested.push(t);
      if (requested.length === 0) requested = [0];
    } else {
      const n = Math.max(1, Math.floor(opts.frames ?? DEFAULT_FRAMES));
      if (n > MAX_FRAMES) throw tooManyFrames(n);
      requested = n === 1 ? [0] : Array.from({ length: n }, (_, i) => (end * i) / (n - 1));
    }
  }
  if (requested.length > MAX_FRAMES) {
    throw tooManyFrames(requested.length);
  }
  const indices = requested.map((t) => Math.max(0, Math.round(t / DT)));
  const times = indices.map((i) => Number((i * DT).toFixed(6)));
  return { times, indices };
}

/** Per-particle world-space signed quad extents + transform for one particle. */
interface QuadXf {
  worldX: number;
  worldY: number;
  ax: number;
  ay: number;
  rot: number;
  cx: number;
  cy: number;
  cw: number;
  ch: number;
  tintR: number;
  tintG: number;
  tintB: number;
  alpha: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Compute a particle's transform, mirroring the pixi adapter's two loop bodies
 * (renderer.ts sync(): plain body when render+randomFlip are null, else the
 * velAngle/stretch/flip extended body). */
function quadFor(ctx: LayerCtx, ls: import("@particlr/runtime").LayerSim, j: number, emitterX: number, emitterY: number): QuadXf {
  const layer = ls.layer;
  const p = ls.pool;
  const b = ctx.buffers;
  const worldX = p.x[j]! + (layer.space === "world" ? 0 : emitterX);
  const worldY = p.y[j]! + (layer.space === "world" ? 0 : emitterY);
  const size = b.size[j]! * ctx.inv;
  const extended = layer.render !== null || layer.randomFlip !== null;
  let rot: number;
  let sx: number;
  let sy: number;
  if (!extended) {
    rot = p.rotation[j]! * DEG2RAD;
    sx = size;
    sy = size;
  } else {
    rot = b.velAngle[j]! * DEG2RAD;
    sx = size * b.stretch[j]!;
    sy = size;
    const flip = b.flip[j]!;
    if (flip & 1) sx = -sx; // flip AFTER stretch — genuine mirror (fact 1 / §M5)
    if (flip & 2) sy = -sy;
  }
  const cell = cellRect(ctx.tex, ctx.fb, b.frame[j]!);
  return {
    worldX,
    worldY,
    ax: cell.cw * sx,
    ay: cell.ch * sy,
    rot,
    cx: cell.cx,
    cy: cell.cy,
    cw: cell.cw,
    ch: cell.ch,
    tintR: clamp01(b.r[j]!),
    tintG: clamp01(b.g[j]!),
    tintB: clamp01(b.b[j]!),
    alpha: clamp01(b.a[j]!),
  };
}

/** Bounds scan across the snapped frames for auto-framing (fact 7). */
function scanBounds(
  doc: ParticleDoc,
  seed: number,
  ctxs: Ctxs,
  indices: number[],
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const targets = Array.from(new Set(indices)).sort((a, b) => a - b);
  const fx = new Effect(doc, { seed });
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let saw = false;
  let step = 0;
  for (const target of targets) {
    while (step < target) {
      fx.step(DT);
      step++;
    }
    fx.layers.forEach((ls, li) => {
      if (ls.kind === "code") {
        const c = ctxs.code[li];
        const q = c ? codeQuad(fx, ls, c) : null;
        if (q !== null) {
          const hx = Math.abs(q.ax) / 2;
          const hy = Math.abs(q.ay) / 2;
          if (q.worldX - hx < minX) minX = q.worldX - hx;
          if (q.worldX + hx > maxX) maxX = q.worldX + hx;
          if (q.worldY - hy < minY) minY = q.worldY - hy;
          if (q.worldY + hy > maxY) maxY = q.worldY + hy;
          saw = true;
        }
        return;
      }
      const ctx = ctxs.layers[li];
      if (!ctx || !ls.layer.enabled) return;
      const count = ls.count;
      if (count === 0) return;
      computeRenderState(ls, ctx.buffers);
      for (let j = 0; j < count; j++) {
        const q = quadFor(ctx, ls, j, fx.emitterX, fx.emitterY);
        const radius = 0.5 * Math.hypot(q.ax, q.ay); // circumradius of the (rotated) quad
        if (q.worldX - radius < minX) minX = q.worldX - radius;
        if (q.worldX + radius > maxX) maxX = q.worldX + radius;
        if (q.worldY - radius < minY) minY = q.worldY - radius;
        if (q.worldY + radius > maxY) maxY = q.worldY + radius;
        saw = true;
      }
    });
  }
  return saw ? { minX, minY, maxX, maxY } : null;
}

function computeViewport(
  opts: RenderOptions,
  doc: ParticleDoc,
  seed: number,
  ctxs: Ctxs,
  indices: number[],
  frameW: number,
  frameH: number,
): { vp: Viewport; rect: { x: number; y: number; width: number; height: number } } {
  let cx: number, cy: number, bw: number, bh: number;
  if (opts.viewport !== undefined) {
    const v = opts.viewport;
    cx = v.x + v.width / 2;
    cy = v.y + v.height / 2;
    bw = v.width;
    bh = v.height;
  } else {
    const b = scanBounds(doc, seed, ctxs, indices);
    if (b === null) {
      cx = 0;
      cy = 0;
      bw = FALLBACK_VIEW;
      bh = FALLBACK_VIEW;
    } else {
      cx = (b.minX + b.maxX) / 2;
      cy = (b.minY + b.maxY) / 2;
      bw = Math.max(b.maxX - b.minX, 1e-3) * (1 + 2 * MARGIN);
      bh = Math.max(b.maxY - b.minY, 1e-3) * (1 + 2 * MARGIN);
    }
  }
  // Uniform (square-pixel) scale that fits the world box into the frame.
  const pxScale = Math.min(frameW / bw, frameH / bh);
  const worldW = frameW / pxScale;
  const worldH = frameH / pxScale;
  const vx = cx - worldW / 2;
  const vy = cy - worldH / 2;
  return { vp: { vx, vy, pxScale }, rect: { x: vx, y: vy, width: worldW, height: worldH } };
}

/** Rasterize one frame at (W×H) with the given viewport into straight RGBA8. */
function renderOneFrame(fx: Effect, ctxs: Ctxs, vp: Viewport, W: number, H: number, bg: Background): Uint8Array {
  const fb = new Framebuffer(W, H, bg);
  fx.layers.forEach((ls, li) => {
    if (ls.kind === "code") {
      // A baked code layer: one nearest-sampled quad at its document index.
      const c = ctxs.code[li];
      const q = c ? codeQuad(fx, ls, c) : null;
      if (c && q !== null) {
        drawSprite(fb.data, W, H, c.sheet, { cx: q.cx, cy: q.cy, cw: q.cw, ch: q.ch }, vp, {
          worldX: q.worldX,
          worldY: q.worldY,
          ax: q.ax,
          ay: q.ay,
          rot: 0,
          tintR: q.tintR,
          tintG: q.tintG,
          tintB: q.tintB,
          alpha: q.alpha,
          blend: c.blend,
          nearest: true,
        });
      }
      return;
    }
    const ctx = ctxs.layers[li];
    if (!ctx || !ls.layer.enabled) return;
    const count = ls.count;
    if (count === 0) return;
    computeRenderState(ls, ctx.buffers);
    // TRAIL pass (M2): drawn BEFORE the sprites so it composites UNDER them, in
    // the layer's own texture + blend (fact 2). computeRenderState above filled
    // ctx.buffers, which the ribbon's null-color path reads for particle RGBA.
    if (ctx.trailGeom !== null) {
      const world = ls.layer.space === "world";
      drawTrailPass(
        fb.data,
        W,
        H,
        ctx.tex,
        ctx.blend,
        ctx.trailGeom,
        ctx.trailMode!,
        ls,
        ctx.buffers,
        vp,
        world ? 0 : fx.emitterX,
        world ? 0 : fx.emitterY,
      );
    }
    for (let j = 0; j < count; j++) {
      const q = quadFor(ctx, ls, j, fx.emitterX, fx.emitterY);
      drawSprite(fb.data, W, H, ctx.tex, { cx: q.cx, cy: q.cy, cw: q.cw, ch: q.ch }, vp, {
        worldX: q.worldX,
        worldY: q.worldY,
        ax: q.ax,
        ay: q.ay,
        rot: q.rot,
        tintR: q.tintR,
        tintG: q.tintG,
        tintB: q.tintB,
        alpha: q.alpha,
        blend: ctx.blend,
      });
    }
  });
  return fb.toRGBA8();
}

/** Box-downsample a straight-RGBA8 frame rendered at ss× into 1× (supersample). */
function downsample(hi: Uint8Array, W: number, H: number, ss: number): Uint8Array {
  const w = W / ss;
  const h = H / ss;
  const out = new Uint8Array(w * h * 4);
  const n = ss * ss;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < ss; dy++) {
        for (let dx = 0; dx < ss; dx++) {
          const i = ((y * ss + dy) * W + (x * ss + dx)) * 4;
          r += hi[i]!;
          g += hi[i + 1]!;
          b += hi[i + 2]!;
          a += hi[i + 3]!;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
      out[o + 3] = Math.round(a / n);
    }
  }
  return out;
}

/** Assemble N frames into one contact sheet over `bg` (empty trailing cells keep
 * the background). Grid: ceil(√N) columns (fact 7). */
function assembleSheet(
  frames: RenderedImage[],
  cols: number,
  rows: number,
  frameW: number,
  frameH: number,
  bg: Background,
): RenderedImage {
  const sheetW = cols * frameW;
  const sheetH = rows * frameH;
  const sheet = new Framebuffer(sheetW, sheetH, bg).toRGBA8();
  frames.forEach((frame, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = col * frameW;
    const oy = row * frameH;
    for (let y = 0; y < frameH; y++) {
      const srcRow = y * frameW * 4;
      const dstRow = ((oy + y) * sheetW + ox) * 4;
      sheet.set(frame.rgba.subarray(srcRow, srcRow + frameW * 4), dstRow);
    }
  });
  return { rgba: sheet, width: sheetW, height: sheetH };
}

/** Render an effect to frame(s) / a contact sheet. Pure & deterministic. */
export function renderEffect(doc: ParticleDoc, opts: RenderOptions = {}): RenderResult {
  const seed = (opts.seed ?? doc.seed) >>> 0;
  const layout = opts.layout ?? "sheet";
  const ss = opts.supersample ?? 1;
  if (ss !== 1 && ss !== 2 && ss !== 4) throw new RenderError("supersample must be 1, 2, or 4");

  // Requested output size (frame size), 1024-longest-edge cap (fact 7).
  let reqW = Math.round(opts.width ?? DEFAULT_SIZE);
  let reqH = Math.round(opts.height ?? DEFAULT_SIZE);
  if (reqW < 1 || reqH < 1) throw new RenderError("width and height must be >= 1");
  if (Math.max(reqW, reqH) > MAX_EDGE) {
    throw new RenderError(`width/height cap is ${MAX_EDGE}px on the longest edge; requested ${reqW}x${reqH}`);
  }

  const bg = parseBackground(opts.background);
  const warnings: string[] = [];
  const ctxs = buildCtxs(doc, warnings); // may throw RenderError (unsupported embedded)

  const completionTime = probeCompletion(doc, seed);
  // Loop-seam overrun (M2.5): widen the frames/fps range past duration so the
  // wrap is visible. Only meaningful for a looping doc — a non-looping doc has no
  // seam to reveal, so we ignore the option and warn (never synthesize a wrap).
  let end = completionTime ?? doc.duration;
  if (opts.overrunSeconds !== undefined) {
    if (doc.looping) {
      end = (completionTime ?? doc.duration) + opts.overrunSeconds;
    } else {
      warnings.push(
        "doc is not looping; overrunSeconds ignored (no seam to show — set looping: true or use explicit times)",
      );
    }
  }
  const { times, indices } = resolveTimes(opts, end);
  const N = times.length;

  // Sheet frame size: shrink so the sheet's longest edge stays <= 1536 (fact 7).
  let cols = 0;
  let rows = 0;
  let frameW = reqW;
  let frameH = reqH;
  if (layout === "sheet") {
    cols = Math.ceil(Math.sqrt(N));
    rows = Math.ceil(N / cols);
    frameW = Math.min(reqW, Math.floor(SHEET_MAX_EDGE / cols));
    frameH = Math.min(reqH, Math.floor(SHEET_MAX_EDGE / rows));
    frameW = Math.max(1, frameW);
    frameH = Math.max(1, frameH);
  }

  // Output budget (R-8): layout "separate" skips the sheet shrink above, so N
  // full-size frames are all held in memory and base64'd into ONE JSON-RPC
  // result — every value inside its own documented cap can still add up to
  // hundreds of MB. Reject BEFORE rendering, naming the combination.
  // (Streaming or shrinking separate frames like sheet mode is the deeper fix
  // and is out of scope here.)
  const outputPixels = N * frameW * frameH;
  if (outputPixels > MAX_OUTPUT_PIXELS) {
    throw new RenderError(
      `${N} frames at ${frameW}x${frameH}px is ${outputPixels} output pixels, over the ${MAX_OUTPUT_PIXELS}-pixel budget ` +
        `for one render; reduce frames, width/height, or use layout "sheet" (which shrinks frames to fit)`,
    );
  }
  const framePixels = frameW * ss * frameH * ss;
  if (framePixels > MAX_FRAME_PIXELS) {
    throw new RenderError(
      `a ${frameW}x${frameH}px frame at ${ss}x supersample rasterizes ${framePixels} pixels, over the ` +
        `${MAX_FRAME_PIXELS}-pixel per-frame budget; reduce width/height or supersample`,
    );
  }

  const { vp, rect } = computeViewport(opts, doc, seed, ctxs, indices, frameW, frameH);
  // Supersample: render at ss× then box-downsample. Viewport origin unchanged;
  // pxScale scales with ss so the framed world region is identical.
  const rW = frameW * ss;
  const rH = frameH * ss;
  const rvp: Viewport = { vx: vp.vx, vy: vp.vy, pxScale: vp.pxScale * ss };

  // Render each UNIQUE snapped index once (monotonic stepping), then map back.
  const uniqueSorted = Array.from(new Set(indices)).sort((a, b) => a - b);
  const byIndex = new Map<number, Uint8Array>();
  const fx = new Effect(doc, { seed });
  let step = 0;
  for (const target of uniqueSorted) {
    while (step < target) {
      fx.step(DT);
      step++;
    }
    const hi = renderOneFrame(fx, ctxs, rvp, rW, rH, bg);
    byIndex.set(target, ss === 1 ? hi : downsample(hi, rW, rH, ss));
  }

  const frames: RenderedImage[] = indices.map((idx) => ({
    rgba: byIndex.get(idx)!,
    width: frameW,
    height: frameH,
  }));

  const renderHash = fnv1aString(
    [
      serializeParticle(doc),
      seed,
      times.join(","),
      `${frameW}x${frameH}`,
      `${rect.x},${rect.y},${rect.width},${rect.height}`,
      opts.background ?? "checker",
      layout,
      ss,
    ].join("|"),
  );

  if (layout === "separate") {
    return {
      layout,
      images: frames.map((f) => ({ rgba: f.rgba, width: f.width, height: f.height })),
      frames,
      frameWidth: frameW,
      frameHeight: frameH,
      snappedTimes: times,
      viewport: rect,
      grid: null,
      renderHash,
      warnings,
      completionTime,
    };
  }

  const sheet = assembleSheet(frames, cols, rows, frameW, frameH, bg);
  return {
    layout,
    images: [sheet],
    frames,
    frameWidth: frameW,
    frameHeight: frameH,
    snappedTimes: times,
    viewport: rect,
    grid: { cols, rows },
    renderHash,
    warnings,
    completionTime,
  };
}
