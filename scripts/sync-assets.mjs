// Sync the monorepo's preset corpus and format spec into this package:
//   - <repo>/presets/*.prt      -> packages/mcp/assets/presets/*.prt
//   - <repo>/docs/FORMAT_SPEC.md -> packages/mcp/assets/FORMAT_SPEC.md
//
// packages/mcp is mirrored to a standalone public repo (git subtree split), where
// the repo root does not exist, so the package carries committed copies of both.
// Run this after changing presets/ or docs/FORMAT_SPEC.md; test/standalone.test.ts
// fails on drift. Presets removed at the root are removed here too.
//
// Presets with code layers are BAKED as they are copied (code preset pack M4,
// spec docs/superpowers/specs/2026-12-01-code-preset-pack-design.md, "Shipping
// baked copies (A)"): the repo keeps them unbaked, and the copy here carries
// `baked` frames on every enabled code layer so render_effect and every game
// adapter can draw them. The bake follows the editor's export
// (apps/editor/src/code/bakeCodeLayers.ts): same grid rule, frame k at
// t = k / frames, the layer's derived seed, param defaults, the resolved
// palette, and the worker's compile (helpers in scope, strict mode, and the
// worker's lockdown: the SHADOWED names of apps/editor/src/code/lockdown.ts,
// imported from that file rather than copied, so a preset that reaches for
// Math.random or Date fails here exactly as it fails in the editor). A layer
// that would need the frame cap, fails to draw, or encodes past the image
// limit exits 1 rather than ship a silently different bake. Emitter-only
// presets are still copied byte for byte. The parity test in
// apps/editor/test/codePresets.test.ts ties this bake to the editor's.
//
// Outside the monorepo (no root presets/) there is nothing to sync from: print
// one line and exit 0. This script is the only code in the package allowed to
// reach above the package directory.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { deflateSync } from "node:zlib";

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(pkgDir, "../..");
const presetsSrc = resolve(repoRoot, "presets");
const specSrc = resolve(repoRoot, "docs", "FORMAT_SPEC.md");
// The editor worker's lockdown module. It has no imports and only erasable
// TypeScript, so Node (22.18+, 23.6+) loads it directly by stripping types.
const lockdownSrc = resolve(repoRoot, "apps", "editor", "src", "code", "lockdown.ts");

export async function loadRuntime() {
  try {
    return {
      rt: await import("@particlr/runtime"),
      code: await import("@particlr/runtime/code"),
      lock: await import(pathToFileURL(lockdownSrc).href),
    };
  } catch (err) {
    console.error(
      "sync-assets: cannot load the @particlr/runtime dist or the editor's lockdown.ts, which the code-layer bake needs. " +
        "Run `npm run build -w @particlr/runtime` first, on a Node that strips TypeScript types.\n  " +
        (err instanceof Error ? err.message : String(err)),
    );
    process.exit(1);
  }
}

// --- PNG (straight RGBA8, filter 0 rows, zlib deflate), as packages/mcp/src/png/encode.ts.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  Buffer.from(data.buffer, data.byteOffset, data.length).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function encodePngDataUrl(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", new Uint8Array(0)),
  ]);
  return "data:image/png;base64," + png.toString("base64");
}

// --- The bake, by the rules of apps/editor/src/code/bakeCodeLayers.ts.
/** bakeGrid without the cap: a pack layer that needs it is an error here. */
function bakeGrid(limits, duration, width, height, bakeFps) {
  const fps = bakeFps ?? limits.defaultFps;
  const perRow = Math.floor(limits.maxSheet / width);
  const capacity = Math.min(limits.maxFrames, perRow * Math.floor(limits.maxSheet / height));
  const frames = Math.max(1, Math.round(duration * fps));
  if (frames > capacity) return { capped: true, frames, capacity };
  const cols = Math.min(frames, perRow);
  return { fps, frames, cols, rows: Math.ceil(frames / cols) };
}

/**
 * Compile as the editor's worker does (wrap in apps/editor/src/code/codeWorker.ts):
 * the lockdown's SHADOWED names bound to a locked-down scope, then the helpers
 * as plain names, strict mode.
 */
function compileDraw(source, helpers, lock) {
  const names = Object.keys(helpers);
  const shadow = lock.createShadowScope();
  const factory = new Function(
    "p",
    "t",
    "ctx",
    ...lock.SHADOWED,
    ...names,
    '"use strict";' + source + '\nreturn typeof draw === "function" ? draw : undefined;',
  );
  const draw = factory(
    undefined,
    0,
    undefined,
    ...lock.SHADOWED.map((n) => shadow[n]),
    ...names.map((n) => helpers[n]),
  );
  if (typeof draw !== "function") throw new Error("the code declares no draw function");
  return (p, t, ctx) => draw(p, t, ctx);
}

function bakeLayer({ rt, code, lock }, doc, layer, index, where) {
  const grid = bakeGrid(rt.CODE_BAKE_LIMITS, doc.duration, layer.width, layer.height, layer.bakeFps);
  if (grid.capped) {
    throw new Error(
      `${where}: ${grid.frames} frames do not fit the ${rt.CODE_BAKE_LIMITS.maxSheet} px sheet (room for ${grid.capacity}); ` +
        "lower its bakeFps or size rather than let the bake cap it",
    );
  }
  const helpers = {
    noise: code.noise,
    ease: Object.freeze({ ...code.ease }),
    lerp: code.lerp,
    mix: code.mix,
    fit: code.fit,
    cycle: code.cycle,
    stream: code.stream,
  };
  let draw;
  try {
    draw = compileDraw(layer.source, helpers, lock);
  } catch (err) {
    throw new Error(`${where}: does not compile: ${err instanceof Error ? err.message : String(err)}`);
  }
  const { width: w, height: h } = layer;
  const params = {};
  for (const p of doc.params ?? []) if (p.kind === "scalar") params[p.name] = p.default;
  const palette = rt.resolvePalette(doc);
  const seed = rt.deriveLayerSeed(doc.seed, index);
  const sheetW = grid.cols * w;
  const sheet = new Uint8ClampedArray(sheetW * grid.rows * h * 4);
  const frame = code.createFrame(w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let k = 0; k < grid.frames; k++) {
    const t = k / grid.frames;
    const data = { seconds: t * doc.duration, duration: doc.duration, seed, params, palette, width: w, height: h, looping: doc.looping };
    try {
      code.renderCodeFrame(draw, frame, t, data, out);
    } catch (err) {
      throw new Error(`${where}: frame ${k} threw: ${err instanceof Error ? err.message : String(err)}`);
    }
    const x0 = (k % grid.cols) * w;
    const y0 = Math.floor(k / grid.cols) * h;
    for (let y = 0; y < h; y++) sheet.set(out.subarray(y * w * 4, (y + 1) * w * 4), ((y0 + y) * sheetW + x0) * 4);
  }
  const image = encodePngDataUrl(sheetW, grid.rows * h, sheet);
  if (image.length > rt.CODE_BAKE_LIMITS.maxImageChars) {
    throw new Error(`${where}: baked sheet is ${image.length} characters, over the ${rt.CODE_BAKE_LIMITS.maxImageChars} limit`);
  }
  return {
    image,
    frames: grid.frames,
    cols: grid.cols,
    rows: grid.rows,
    fps: grid.fps,
    fingerprint: rt.codeFingerprint(layer.source),
    params: rt.codeParamReads(layer.source),
  };
}

/** The synced text for a preset with code layers: every enabled one baked. */
export function bakedText(runtime, file, text) {
  const { rt } = runtime;
  const parsed = rt.parseParticle(text);
  if (!parsed.ok) throw new Error(`${file}: does not parse: ${JSON.stringify(parsed.errors)}`);
  const doc = parsed.doc;
  const layers = doc.layers.map((layer, index) => {
    if (!rt.isCodeLayer(layer)) return layer;
    const { baked: _stale, ...bare } = layer;
    if (!bare.enabled) return bare;
    return { ...bare, baked: bakeLayer(runtime, doc, bare, index, `${file} / ${layer.name}`) };
  });
  const out = { ...doc, layers };
  const v = rt.validateParticle(out);
  if (!v.ok) throw new Error(`${file}: baked copy is invalid: ${JSON.stringify(v.errors)}`);
  return rt.serializeParticle(out);
}

// Run as a script only; tests import bakedText and loadRuntime.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();

async function main() {
  if (!existsSync(presetsSrc)) {
    console.error("sync-assets: no monorepo presets/ found; assets/ is used as committed.");
    process.exit(0);
  }

  const assetsDir = resolve(pkgDir, "assets");
  const presetsDest = resolve(assetsDir, "presets");
  mkdirSync(presetsDest, { recursive: true });

  const prts = readdirSync(presetsSrc).filter((f) => f.endsWith(".prt"));
  const keep = new Set(prts);
  let removed = 0;
  for (const f of readdirSync(presetsDest)) {
    if (f.endsWith(".prt") && !keep.has(f)) {
      rmSync(resolve(presetsDest, f));
      removed++;
    }
  }

  let runtime = null;
  const baked = [];
  try {
    for (const f of prts) {
      const text = readFileSync(resolve(presetsSrc, f), "utf8");
      const hasCode = JSON.parse(text).layers?.some((l) => l && l.kind === "code");
      if (!hasCode) {
        copyFileSync(resolve(presetsSrc, f), resolve(presetsDest, f));
        continue;
      }
      runtime ??= await loadRuntime();
      const outText = bakedText(runtime, f, text);
      writeFileSync(resolve(presetsDest, f), outText);
      baked.push(`${f} ${(Buffer.byteLength(outText) / 1024).toFixed(1)} KB`);
    }
  } catch (err) {
    console.error(`sync-assets: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
  copyFileSync(specSrc, resolve(assetsDir, "FORMAT_SPEC.md"));

  console.error(
    `sync-assets: ${prts.length} presets + FORMAT_SPEC.md -> packages/mcp/assets/` +
      (removed > 0 ? ` (removed ${removed} stale)` : "") +
      (baked.length > 0 ? `; baked code layers in ${baked.length}: ${baked.join(", ")}` : ""),
  );
}
