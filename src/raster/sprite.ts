// The per-particle quad pass — THE PARITY CONTRACT (MCP_M1_PLAN facts 1, 3, 6).
// Every transform, sample, and source-fragment decision here mirrors pixi v8's
// stock particle path (packages/runtime/src/pixi/renderer.ts, read-only). Where
// a choice reproduces specific pixi behavior it is annotated with the pixi
// source ref, the way the plan asks.
//
// Transform (pixi renderer.ts sync(), P4.1):
//   - center pivot: Particle anchorX/anchorY = 0.5 (renderer.ts particle alloc).
//   - scale = size · invFrameWidth so a particle is `size` px wide regardless of
//     texture/sheet resolution (renderer.ts `s = b.size[j] * inv`).
//   - rotation = degrees · DEG2RAD; velAngle when the extended body applies (a
//     render/randomFlip layer), else pool.rotation (renderer.ts two loop bodies).
//   - stretch multiplies scaleX; flip = NEGATIVE scale applied AFTER stretch — a
//     genuine mirror, not a UV flip (renderer.ts extended body §M5).
//
// Resampling (fact 6): inverse-map bilinear, no supersampling. Iterate the
// transformed quad's dest AABB, inverse-transform each pixel CENTER to UV, use
// UV∈[0,1]² as the coverage test, bilinear-sample the PREMULTIPLIED texture.
// Matches GPU behavior for the soft-alpha builtins; GPU↔CPU parity is Ben-judged
// structural (sub-LSB tap-weight differences are expected). Bilinear taps are
// clamped to the cell rect so a flipbook frame never bleeds from its neighbor.
import type { BlendFn } from "./blend.js";
import type { CellRect, PreparedTexture } from "./texture.js";

/** Screen mapping: screenPx = (world − origin) · pxScale (uniform, square pixels). */
export interface Viewport {
  vx: number;
  vy: number;
  pxScale: number;
}

export interface SpriteParams {
  worldX: number;
  worldY: number;
  /** Signed world-space full width/height of the quad (negative = flipped). */
  ax: number;
  ay: number;
  rot: number; // radians
  tintR: number; // [0,1]
  tintG: number;
  tintB: number;
  alpha: number; // [0,1]
  blend: BlendFn;
  /** Nearest texel instead of bilinear (code layers); absent = bilinear. */
  nearest?: boolean;
}

/** Bilinear sample of the premultiplied texture at sheet-pixel (sx, sy), taps
 * clamped to the cell rect (clamp-to-edge within the frame). Writes the 4
 * premultiplied channels into `out`. Exported so the trail pass (triangle.ts)
 * samples with byte-identical math (M2 parity — the trail shares the layer's
 * texture, so its taps must match the sprite path exactly). */
export function sampleBilinearPM(tex: PreparedTexture, cell: CellRect, sx: number, sy: number, out: Float32Array): void {
  // Clamp taps in INTEGER texel space so every tap index is a whole texel inside
  // the cell (R-3). When cols/rows don't divide the sheet, cell.cx/cw are
  // fractional; using them raw as clamp bounds made a tap index fractional →
  // pmx[fractional] is undefined → undefined*w is NaN, which then poisons the
  // premultiplied framebuffer through every blend. ceil/floor on already-integer
  // bounds (the common evenly-dividing case) are identities, so byte-identical.
  const minX = Math.ceil(cell.cx);
  const maxX = Math.floor(cell.cx + cell.cw) - 1;
  const minY = Math.ceil(cell.cy);
  const maxY = Math.floor(cell.cy + cell.ch) - 1;
  // Degenerate sub-texel cell (no whole texel to sample): emit transparent black
  // rather than read out of bounds / NaN.
  if (maxX < minX || maxY < minY) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return;
  }
  const fx = sx - 0.5;
  const fy = sy - 0.5;
  let x0 = Math.floor(fx);
  let y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  let x1 = x0 + 1;
  let y1 = y0 + 1;
  // Clamp taps to the cell (integer texel coords).
  x0 = x0 < minX ? minX : x0 > maxX ? maxX : x0;
  x1 = x1 < minX ? minX : x1 > maxX ? maxX : x1;
  y0 = y0 < minY ? minY : y0 > maxY ? maxY : y0;
  y1 = y1 < minY ? minY : y1 > maxY ? maxY : y1;
  const w = tex.width;
  const pmx = tex.pmx;
  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;
  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;
  for (let c = 0; c < 4; c++) {
    out[c] = pmx[i00 + c]! * w00 + pmx[i10 + c]! * w10 + pmx[i01 + c]! * w01 + pmx[i11 + c]! * w11;
  }
}

/** Nearest sample of the premultiplied texture at sheet-pixel (sx, sy), the
 * texel clamped to the cell rect. Code layers sample this way (the runtime
 * adapters set their baked sheets to nearest so each cell stays a hard square). */
export function sampleNearestPM(tex: PreparedTexture, cell: CellRect, sx: number, sy: number, out: Float32Array): void {
  const minX = Math.ceil(cell.cx);
  const maxX = Math.floor(cell.cx + cell.cw) - 1;
  const minY = Math.ceil(cell.cy);
  const maxY = Math.floor(cell.cy + cell.ch) - 1;
  if (maxX < minX || maxY < minY) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return;
  }
  let x = Math.floor(sx);
  let y = Math.floor(sy);
  x = x < minX ? minX : x > maxX ? maxX : x;
  y = y < minY ? minY : y > maxY ? maxY : y;
  // A cell past the sheet's edge (a sheet smaller than the layer grid, which
  // the validator rejects) reads transparent rather than wrapping or NaN.
  if (x < 0 || y < 0 || x >= tex.width || y >= tex.height) {
    out.fill(0, 0, 4);
    return;
  }
  const i = (y * tex.width + x) * 4;
  out[0] = tex.pmx[i]!;
  out[1] = tex.pmx[i + 1]!;
  out[2] = tex.pmx[i + 2]!;
  out[3] = tex.pmx[i + 3]!;
}

const clampInt = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/**
 * Rasterize one particle quad into the premultiplied framebuffer `fb`
 * (Float32Array, width `W` × height `H`). Pure: same inputs ⇒ same bytes.
 */
export function drawSprite(
  fb: Float32Array,
  W: number,
  H: number,
  tex: PreparedTexture,
  cell: CellRect,
  vp: Viewport,
  p: SpriteParams,
): void {
  if (p.ax === 0 || p.ay === 0) return; // zero-size sprite: nothing to draw
  const cos = Math.cos(p.rot);
  const sin = Math.sin(p.rot);
  const halfAx = p.ax / 2;
  const halfAy = p.ay / 2;

  // Dest AABB from the four transformed corners (world → screen).
  let minSx = Infinity;
  let minSy = Infinity;
  let maxSx = -Infinity;
  let maxSy = -Infinity;
  for (let cIdx = 0; cIdx < 4; cIdx++) {
    const lx = cIdx & 1 ? halfAx : -halfAx;
    const ly = cIdx & 2 ? halfAy : -halfAy;
    const wx = p.worldX + (lx * cos - ly * sin);
    const wy = p.worldY + (lx * sin + ly * cos);
    const scx = (wx - vp.vx) * vp.pxScale;
    const scy = (wy - vp.vy) * vp.pxScale;
    if (scx < minSx) minSx = scx;
    if (scx > maxSx) maxSx = scx;
    if (scy < minSy) minSy = scy;
    if (scy > maxSy) maxSy = scy;
  }
  const x0 = clampInt(Math.floor(minSx), 0, W);
  const x1 = clampInt(Math.ceil(maxSx), 0, W);
  const y0 = clampInt(Math.floor(minSy), 0, H);
  const y1 = clampInt(Math.ceil(maxSy), 0, H);
  if (x0 >= x1 || y0 >= y1) return;

  const invScale = 1 / vp.pxScale;
  const sample = new Float32Array(4);

  for (let py = y0; py < y1; py++) {
    const worldY = (py + 0.5) * invScale + vp.vy;
    const dy = worldY - p.worldY;
    for (let px = x0; px < x1; px++) {
      const worldX = (px + 0.5) * invScale + vp.vx;
      const dx = worldX - p.worldX;
      // Inverse-rotate into the sprite's local frame (R(−rot)).
      const localX = dx * cos + dy * sin;
      const localY = -dx * sin + dy * cos;
      // Local → UV (center pivot); the [0,1]² test is the coverage test (fact 6).
      const u = localX / p.ax + 0.5;
      const v = localY / p.ay + 0.5;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;

      if (p.nearest === true) sampleNearestPM(tex, cell, cell.cx + u * cell.cw, cell.cy + v * cell.ch, sample);
      else sampleBilinearPM(tex, cell, cell.cx + u * cell.cw, cell.cy + v * cell.ch, sample);

      // Source fragment (fact 3): straight tint over a premultiplied texel.
      //   src.rgb = texelPM.rgb · tintRGB · a ; src.a = texelPM.a · a
      const a = p.alpha;
      const sr = sample[0]! * p.tintR * a;
      const sg = sample[1]! * p.tintG * a;
      const sb = sample[2]! * p.tintB * a;
      const sa = sample[3]! * a;

      const di = (py * W + px) * 4;
      const [or, og, ob, oa] = p.blend(sr, sg, sb, sa, fb[di]!, fb[di + 1]!, fb[di + 2]!, fb[di + 3]!);
      fb[di] = or;
      fb[di + 1] = og;
      fb[di + 2] = ob;
      fb[di + 3] = oa;
    }
  }
}
