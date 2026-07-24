// Software triangle fill for the trail pass (MCP_M2_PLAN facts 3-4). Standard
// barycentric rasterization over the triangle's screen-space AABB, pixel-center
// coverage, PERSPECTIVE-FREE (2D affine — plain barycentric interpolation of the
// straight vertex color + uv is exact here). The per-fragment source shape is
// sprite.ts's EXACTLY (fact 3): sample the PREMULTIPLIED texture at the
// interpolated uv, multiply by the interpolated STRAIGHT vertex RGBA (tint <-
// vertex rgb, alpha <- vertex a), premultiply, then the layer's blend equation.
//
// HALF-OPEN EDGE RULE (fact 4 — CRITICAL for additive trails). A trail strip is a
// mesh of triangles sharing edges; if a shared edge blended in BOTH triangles the
// seam would double-blend into a visible bright line under `add`. We use the
// top-left fill rule: a boundary pixel (an edge function == 0) is covered only if
// that edge is a TOP or LEFT edge. Two triangles share an edge traversed in
// OPPOSITE directions, and a directed edge is top-left for exactly one of the two
// directions, so every shared-edge pixel is covered exactly once. Equivalently:
// right/bottom edges are half-open (excluded). Derived for POSITIVE winding in
// y-DOWN screen space (see isTopLeft); each triangle is normalized to positive
// winding first, so the rule is expressed for one orientation.
import type { BlendFn } from "./blend.js";
import type { PreparedTexture, CellRect } from "./texture.js";
import { sampleBilinearPM } from "./sprite.js";

// Packed scratch stride: one vertex is [sx, sy, u, v, r, g, b, a] (screen x/y,
// texture u/v, straight RGBA). Three vertices fill a length-24 Float32Array.
const STRIDE = 8;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Is directed edge A->B a top or left edge, for a POSITIVE-winding triangle in
 * y-DOWN screen space? Derived from the edge function used below:
 *   E(A,B,P) = (B.x-A.x)(P.y-A.y) - (B.y-A.y)(P.x-A.x)
 * For a positive triangle (area2 > 0) the interior sits where every E >= 0.
 *   - TOP edge  = horizontal (A.y == B.y) directed RIGHT (B.x > A.x).
 *   - LEFT edge = directed UP (B.y < A.y).
 * A directed edge is top-left XOR its reverse is (for any non-degenerate edge),
 * which is what makes a shared edge blend exactly once.
 */
function isTopLeft(ax: number, ay: number, bx: number, by: number): boolean {
  return (ay === by && bx > ax) || by < ay;
}

/**
 * Rasterize one textured, vertex-colored triangle into the premultiplied
 * framebuffer `fb` (Float32Array, W x H). `v` is a length-24 packed scratch of 3
 * vertices [sx, sy, u, v, r, g, b, a]; `sample` is a length-4 scratch reused for
 * the texel. `cell` is the sub-rectangle sampled — for a trail it is the WHOLE
 * texture (the pixi trail mesh binds the layer's full texture, not a flipbook
 * cell). Pure: same inputs => same bytes. NOTE: v's vertex-1/2 blocks may be
 * swapped in place (winding normalization); the caller rebuilds v per triangle.
 */
export function fillTriangle(
  fb: Float32Array,
  W: number,
  H: number,
  tex: PreparedTexture,
  cell: CellRect,
  blend: BlendFn,
  v: Float32Array,
  sample: Float32Array,
): void {
  let ax = v[0]!;
  let ay = v[1]!;
  let bx = v[8]!;
  let by = v[9]!;
  let cx = v[16]!;
  let cy = v[17]!;
  let area2 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (area2 === 0) return; // zero-area (degenerate) triangle: no coverage
  // Normalize to positive winding so the top-left rule is expressed for one
  // orientation. Swap v1 <-> v2 (whole 8-float blocks, so each vertex's uv/color
  // stays attached to its position) and flip the area sign.
  if (area2 < 0) {
    for (let k = 0; k < STRIDE; k++) {
      const tmp = v[8 + k]!;
      v[8 + k] = v[16 + k]!;
      v[16 + k] = tmp;
    }
    bx = v[8]!;
    by = v[9]!;
    cx = v[16]!;
    cy = v[17]!;
    area2 = -area2;
  }
  const inv = 1 / area2;

  // Directed edges of the positive triangle: e0 = v1->v2 (opposite v0),
  // e1 = v2->v0 (opposite v1), e2 = v0->v1 (opposite v2).
  const tl0 = isTopLeft(bx, by, cx, cy);
  const tl1 = isTopLeft(cx, cy, ax, ay);
  const tl2 = isTopLeft(ax, ay, bx, by);

  let minX = Math.floor(Math.min(ax, bx, cx));
  let maxX = Math.ceil(Math.max(ax, bx, cx));
  let minY = Math.floor(Math.min(ay, by, cy));
  let maxY = Math.ceil(Math.max(ay, by, cy));
  if (minX < 0) minX = 0;
  if (minY < 0) minY = 0;
  if (maxX > W) maxX = W;
  if (maxY > H) maxY = H;

  for (let py = minY; py < maxY; py++) {
    const pcy = py + 0.5;
    for (let px = minX; px < maxX; px++) {
      const pcx = px + 0.5;
      // Edge functions at the pixel CENTER (barycentric numerators).
      const e0 = (cx - bx) * (pcy - by) - (cy - by) * (pcx - bx);
      const e1 = (ax - cx) * (pcy - cy) - (ay - cy) * (pcx - cx);
      const e2 = (bx - ax) * (pcy - ay) - (by - ay) * (pcx - ax);
      // Coverage: strictly inside, or exactly on a TOP/LEFT edge (half-open).
      if (e0 < 0 || e1 < 0 || e2 < 0) continue;
      if (e0 === 0 && !tl0) continue;
      if (e1 === 0 && !tl1) continue;
      if (e2 === 0 && !tl2) continue;

      const w0 = e0 * inv;
      const w1 = e1 * inv;
      const w2 = e2 * inv;
      // Affine (perspective-free) interpolation — exact for 2D.
      const u = w0 * v[2]! + w1 * v[10]! + w2 * v[18]!;
      const vv = w0 * v[3]! + w1 * v[11]! + w2 * v[19]!;
      const vr = w0 * v[4]! + w1 * v[12]! + w2 * v[20]!;
      const vg = w0 * v[5]! + w1 * v[13]! + w2 * v[21]!;
      const vb = w0 * v[6]! + w1 * v[14]! + w2 * v[22]!;
      const va = w0 * v[7]! + w1 * v[15]! + w2 * v[23]!;

      sampleBilinearPM(tex, cell, cell.cx + u * cell.cw, cell.cy + vv * cell.ch, sample);

      // Source fragment (fact 3) — sprite.ts's exact shape with the tint replaced
      // by the interpolated straight vertex color:
      //   src.rgb = texelPM.rgb * vertRGB * vertA ; src.a = texelPM.a * vertA
      const a = clamp01(va);
      const sr = sample[0]! * clamp01(vr) * a;
      const sg = sample[1]! * clamp01(vg) * a;
      const sb = sample[2]! * clamp01(vb) * a;
      const sa = sample[3]! * a;

      const di = (py * W + px) * 4;
      const [or, og, ob, oa] = blend(sr, sg, sb, sa, fb[di]!, fb[di + 1]!, fb[di + 2]!, fb[di + 3]!);
      fb[di] = or;
      fb[di + 1] = og;
      fb[di + 2] = ob;
      fb[di + 3] = oa;
    }
  }
}
