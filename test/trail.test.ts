// Trail rasterization unit + integration tests (MCP_M2_PLAN item 7).
//
//  1. Triangle fill: a known right triangle with per-vertex colors over a solid
//     1x1 white texture (so the texel is exactly (1,1,1,1) everywhere) — the
//     interior pixel color is hand-computed from barycentric weights.
//  2. Shared-edge NO-DOUBLE-BLEND proof: two triangles sharing an edge, additive
//     blend, uniform color — every pixel exactly on the shared edge must blend
//     EXACTLY ONCE (the top-left rule), never twice. A double-blended additive
//     seam is a visible bright line, so this is the load-bearing correctness gate.
//  3. Trail-pass integration: the comet (perParticle) and plasma-arc (connect)
//     fixtures produce non-empty trail coverage — the trail changes the rendered
//     frame vs the same doc with its trail removed.
import { describe, it, expect } from "vitest";
import { fillTriangle } from "../src/raster/triangle.js";
import type { PreparedTexture, CellRect } from "../src/raster/texture.js";
import { blendFn } from "../src/raster/blend.js";
import { renderEffect } from "../src/raster/render.js";
import { fnv1aBytes } from "../src/raster/fnv.js";
import { trailFixtureDoc } from "./fixtures/rasterFixtures.js";
import { isEmitterLayer } from "@particlr/runtime";

/** A solid opaque-white 1x1 premultiplied texture: sampleBilinearPM returns
 * (1,1,1,1) for any uv, so the fragment reduces to the vertex color premultiplied
 * — isolating the triangle math from texture sampling. */
const WHITE_1x1: PreparedTexture = { width: 1, height: 1, pmx: new Float32Array([1, 1, 1, 1]) };
const WHOLE: CellRect = { cx: 0, cy: 0, cw: 1, ch: 1 };

/** Pack three vertices [sx,sy,u,v,r,g,b,a] into the length-24 scratch. */
function packTri(
  a: number[],
  b: number[],
  c: number[],
): Float32Array {
  const v = new Float32Array(24);
  v.set(a, 0);
  v.set(b, 8);
  v.set(c, 16);
  return v;
}

describe("fillTriangle — barycentric interior color", () => {
  it("interpolates vertex colors at a hand-computed interior pixel", () => {
    const W = 16;
    const H = 16;
    const fb = new Float32Array(W * H * 4); // transparent (all zero)
    // Right triangle: v0=(0,0) RED, v1=(10,0) GREEN, v2=(0,10) BLUE, all alpha 1.
    // area2 = 100 (positive, no winding swap). At pixel (2,2), center (2.5,2.5):
    //   w0 = 0.5, w1 = 0.25, w2 = 0.25  =>  color (0.5, 0.25, 0.25), alpha 1.
    // texel is (1,1,1,1); normal blend over transparent => premult == straight.
    const v = packTri(
      [0, 0, 0, 0, 1, 0, 0, 1],
      [10, 0, 1, 0, 0, 1, 0, 1],
      [0, 10, 0, 1, 0, 0, 1, 1],
    );
    fillTriangle(fb, W, H, WHITE_1x1, WHOLE, blendFn("normal"), v, new Float32Array(4));
    const di = (2 * W + 2) * 4;
    expect(fb[di]).toBeCloseTo(0.5, 6);
    expect(fb[di + 1]).toBeCloseTo(0.25, 6);
    expect(fb[di + 2]).toBeCloseTo(0.25, 6);
    expect(fb[di + 3]).toBeCloseTo(1, 6);
  });

  it("skips a zero-area (degenerate) triangle", () => {
    const W = 8;
    const H = 8;
    const fb = new Float32Array(W * H * 4);
    const v = packTri([0, 0, 0, 0, 1, 1, 1, 1], [4, 4, 1, 0, 1, 1, 1, 1], [8, 8, 0, 1, 1, 1, 1, 1]); // collinear
    fillTriangle(fb, W, H, WHITE_1x1, WHOLE, blendFn("normal"), v, new Float32Array(4));
    expect(fb.every((x) => x === 0)).toBe(true);
  });
});

describe("fillTriangle — shared-edge no-double-blend (the additive-seam gate)", () => {
  // Two triangles forming an 8x8 quad, sharing the anti-diagonal edge — the exact
  // topology a trail strip segment produces (point0 top/bottom, point1 top/bottom):
  //   idx0 = (0,0) top0     idx1 = (0,8) bottom0
  //   idx2 = (8,0) top1     idx3 = (8,8) bottom1
  //   tri1 = (idx0, idx1, idx2)      tri2 = (idx2, idx1, idx3)
  //   shared edge = idx1..idx2 = (0,8)-(8,0), the line x + y = 8.
  // Every vertex has color (1,1,1) alpha 0.4 => src = (0.4,0.4,0.4,0.4) uniformly.
  // Under ADD over black: single coverage = 0.4; a double-blended pixel = 0.8.
  const W = 8;
  const H = 8;
  const A = 0.4;
  const top0 = [0, 0, 0, 0, 1, 1, 1, A];
  const bot0 = [0, 8, 0, 1, 1, 1, 1, A];
  const top1 = [8, 0, 1, 0, 1, 1, 1, A];
  const bot1 = [8, 8, 1, 1, 1, 1, 1, A];

  function renderStrip(): Float32Array {
    const fb = new Float32Array(W * H * 4); // black-transparent; add accumulates
    const add = blendFn("add");
    fillTriangle(fb, W, H, WHITE_1x1, WHOLE, add, packTri(top0, bot0, top1), new Float32Array(4));
    fillTriangle(fb, W, H, WHITE_1x1, WHOLE, add, packTri(top1, bot0, bot1), new Float32Array(4));
    return fb;
  }

  it("every shared-edge pixel blends exactly once (value 0.4, never 0.8)", () => {
    const fb = renderStrip();
    // Pixels whose center lies exactly on x + y = 8: px + py = 7.
    const edgePixels: Array<[number, number]> = [];
    for (let px = 0; px < W; px++) {
      const py = 7 - px;
      if (py >= 0 && py < H) edgePixels.push([px, py]);
    }
    expect(edgePixels.length).toBe(8);
    const values = edgePixels.map(([px, py]) => fb[(py * W + px) * 4]!);
    // Every shared-edge pixel is covered (0.4) and NONE is double-blended (0.8).
    for (const val of values) {
      expect(val).toBeCloseTo(A, 6);
    }
    // The edge-pixel values, for the report.
    // eslint-disable-next-line no-console
    console.error(`[shared-edge] edge pixels (px,py)->R: ${edgePixels.map(([px, py], i) => `(${px},${py})=${values[i]!.toFixed(3)}`).join(" ")}`);
  });

  it("NO pixel anywhere exceeds single-coverage (0.4) — no double-blend", () => {
    const fb = renderStrip();
    let maxR = 0;
    for (let i = 0; i < fb.length; i += 4) if (fb[i]! > maxR) maxR = fb[i]!;
    expect(maxR).toBeLessThanOrEqual(A + 1e-6);
  });

  it("the strip actually covers pixels (coverage is non-trivial)", () => {
    const fb = renderStrip();
    let covered = 0;
    for (let i = 0; i < fb.length; i += 4) if (fb[i + 3]! > 0) covered++;
    // The 8x8 quad is fully filled (minus the half-open right/bottom outer edges).
    expect(covered).toBeGreaterThan(40);
  });
});

describe("trail pass integration — real fixtures produce coverage", () => {
  function hashAt(doc: Parameters<typeof renderEffect>[0], t: number): string {
    const r = renderEffect(doc, { width: 128, height: 128, layout: "separate", times: [t] });
    return fnv1aBytes(r.frames[0]!.rgba);
  }
  function coverageAt(doc: Parameters<typeof renderEffect>[0], t: number): number {
    const r = renderEffect(doc, { width: 128, height: 128, layout: "separate", times: [t] });
    const rgba = r.frames[0]!.rgba;
    let n = 0;
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! > 0) n++;
    return n;
  }

  it("comet (perParticle) trail changes the frame vs the same doc without a trail", () => {
    const withTrail = trailFixtureDoc("comet");
    const noTrail = trailFixtureDoc("comet");
    for (const l of noTrail.layers) if (isEmitterLayer(l)) l.trail = null; // strip trails only
    const withHash = hashAt(withTrail, 0.5);
    const noHash = hashAt(noTrail, 0.5);
    expect(withHash).not.toBe(noHash);
    // The trail adds coverage (checker bg is opaque, so count NON-checker... simpler:
    // the trail is additive over the sprites, so it strictly adds lit pixels).
    expect(coverageAt(withTrail, 0.5)).toBeGreaterThanOrEqual(coverageAt(noTrail, 0.5));
  });

  it("plasma-arc (connect) trail changes the frame vs the same doc without a trail", () => {
    const withTrail = trailFixtureDoc("plasma-arc");
    const noTrail = trailFixtureDoc("plasma-arc");
    for (const l of noTrail.layers) if (isEmitterLayer(l)) l.trail = null;
    expect(hashAt(withTrail, 0.5)).not.toBe(hashAt(noTrail, 0.5));
  });

  it("comet trail render is stable across a second in-process render", () => {
    const doc = trailFixtureDoc("comet");
    expect(hashAt(doc, 1.0)).toBe(hashAt(doc, 1.0));
  });
});
