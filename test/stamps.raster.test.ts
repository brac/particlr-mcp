// Stamped trails through the CPU rasterizer (PIXEL_TRAILS 15b, D2/D5): a small
// multiply + stamps effect, normal blend, one white opaque square texture, a
// known tint, on a known solid background. Pixel colours are asserted against
// the hand formula tint * a + bg * (1 - a): stamps are full-texture quads, the
// oldest is fainter than the newest, and the gap between two diagonal stamps
// stays background (a ribbon would have filled it).
import { describe, it, expect } from "vitest";
import {
  Effect,
  computeRenderState,
  makeRenderBuffers,
  makeTrailGeometryFor,
  computeTrailGeometry,
  type LayerSim,
  type ParticleDoc,
  type TrailConfig,
} from "@particlr/runtime";
import { renderEffect } from "../src/raster/render.js";
import { encodePng } from "../src/png/encode.js";
import { singleSprite } from "./fixtures/rasterFixtures.js";

const TINT = { r: 1, g: 0.5, b: 0.25 };
const BG = { r: 0x20 / 255, g: 0x40 / 255, b: 0x60 / 255 };
const SIZE = 8;
const T = 1; // seconds; the particle has moved (60, 60)

function whiteSquareDataUrl(): string {
  const px = new Uint8Array(4 * 4 * 4).fill(255);
  return `data:image/png;base64,${Buffer.from(encodePng(px, 4, 4)).toString("base64")}`;
}

function stampDoc(style: "stamps" | "ribbon"): ParticleDoc {
  return singleSprite((l, doc) => {
    doc.textures = { sq: whiteSquareDataUrl() };
    doc.params = [{ kind: "color", name: "tint", default: { r: TINT.r, g: TINT.g, b: TINT.b, a: 1 } }];
    l.tintParam = "tint";
    l.texture = { ref: "user:sq", frames: null };
    l.initial.size = { mode: "constant", value: SIZE };
    l.overLifetime.velocity.x = { mode: "constant", value: 60 };
    l.overLifetime.velocity.y = { mode: "constant", value: 60 };
    l.trail = {
      mode: "perParticle",
      style,
      maxPoints: 4,
      minVertexDistance: 20,
      width: { mode: "constant", value: SIZE },
      color: { keys: [{ t: 0, r: 1, g: 1, b: 1, a: 1 }, { t: 1, r: 1, g: 1, b: 1, a: 0.25 }] },
      colorMode: "multiply",
    } as TrailConfig;
  });
}

/** The stamp centres and alphas the rasterizer will draw, from the same sim. */
function stampsOf(doc: ParticleDoc): { x: number; y: number; a: number }[] {
  const fx = new Effect(doc, { seed: 1 });
  for (let i = 0; i < Math.round(T * 60); i++) fx.step(1 / 60);
  const ls = fx.layers[0] as LayerSim;
  const buf = makeRenderBuffers(ls.pool.capacity);
  computeRenderState(ls, buf);
  const g = makeTrailGeometryFor(ls.layer.trail!, ls.pool.capacity);
  computeTrailGeometry(ls, buf, g);
  const out: { x: number; y: number; a: number }[] = [];
  for (let s = 0; s < g.vertexCount / 4; s++) {
    const v = s * 4;
    out.push({
      x: (g.positions[v * 2]! + g.positions[(v + 3) * 2]!) / 2,
      y: (g.positions[v * 2 + 1]! + g.positions[(v + 3) * 2 + 1]!) / 2,
      a: g.colors[v * 4 + 3]!,
    });
  }
  return out;
}

function render(doc: ParticleDoc) {
  const r = renderEffect(doc, {
    width: 128,
    height: 128,
    layout: "separate",
    times: [T],
    background: "#204060",
    viewport: { x: -32, y: -32, width: 128, height: 128 }, // pxScale 1, screen = world + 32
  });
  const rgba = r.frames[0]!.rgba;
  return (wx: number, wy: number): [number, number, number] => {
    const i = (Math.floor(wy + 32) * 128 + Math.floor(wx + 32)) * 4;
    return [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!];
  };
}

const expected = (a: number): [number, number, number] => [
  (TINT.r * a + BG.r * (1 - a)) * 255,
  (TINT.g * a + BG.g * (1 - a)) * 255,
  (TINT.b * a + BG.b * (1 - a)) * 255,
];

function expectNear(got: [number, number, number], want: [number, number, number]): void {
  for (let c = 0; c < 3; c++) expect(Math.abs(got[c]! - want[c]!)).toBeLessThanOrEqual(1);
}

describe("stamped trails through the CPU rasterizer (15b)", () => {
  const doc = stampDoc("stamps");
  const stamps = stampsOf(doc);
  const px = render(doc);

  it("the scene has four separated diagonal stamps, oldest first", () => {
    expect(stamps.length).toBe(4);
    for (let k = 1; k < 4; k++) {
      expect(stamps[k]!.x - stamps[k - 1]!.x).toBeGreaterThan(SIZE);
      expect(stamps[k]!.y - stamps[k - 1]!.y).toBeGreaterThan(SIZE);
      expect(stamps[k]!.a).toBeGreaterThan(stamps[k - 1]!.a);
    }
  });

  it("each stamp's centre pixel is the tint over the background at the stamp's alpha", () => {
    for (const s of stamps) expectNear(px(s.x, s.y), expected(s.a));
  });

  it("the oldest stamp is fainter than the newest", () => {
    const oldest = px(stamps[0]!.x, stamps[0]!.y);
    const newest = px(stamps[3]!.x, stamps[3]!.y);
    // tint red 1 is above the background red, so more alpha = more red.
    expect(oldest[0]).toBeLessThan(newest[0]);
    expect(stamps[0]!.a).toBeCloseTo(0.25, 6);
  });

  it("the gap between two diagonal stamps is background (no ribbon fill)", () => {
    const bg: [number, number, number] = [0x20, 0x40, 0x60];
    for (let k = 1; k < 4; k++) {
      const mx = (stamps[k]!.x + stamps[k - 1]!.x) / 2;
      const my = (stamps[k]!.y + stamps[k - 1]!.y) / 2;
      expect(px(mx, my)).toEqual(bg);
    }
    // control: the same doc as a ribbon does fill that gap.
    const ribbon = render(stampDoc("ribbon"));
    const mx = (stamps[1]!.x + stamps[0]!.x) / 2;
    const my = (stamps[1]!.y + stamps[0]!.y) / 2;
    expect(ribbon(mx, my)).not.toEqual(bg);
  });
});
