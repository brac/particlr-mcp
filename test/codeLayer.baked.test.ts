// Phase 19 M5: the CPU rasteriser draws baked code layers (schemaVersion 15).
// fixtures/code-layer-baked.prt is a byte copy of the runtime's fixture of the
// same name (copied, not imported, because this package is mirrored standalone).
// Layers: "ring" 12x12 scale 2, offset (0,-8), normal, 4 frames; "bolt" 16x16
// scale 4, offset (0,0), add, 8 frames; looping, duration 1.
//
// The expected colours come from cropping the baked sheet cell straight out of
// the fixture PNG; the renderer must pick the cell (frame choice), place it
// (width*scale by height*scale centred on emitter + offset), sample it nearest,
// and composite it with the layer's blend, tint and opacity, in document order.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { decodeBase64, parseParticle, type CodeLayer, type ParticleDoc } from "@particlr/runtime";
import { renderEffect } from "../src/raster/render.js";
import { decodePng } from "../src/png/decode.js";

const fixture = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "fixtures", "code-layer-baked.prt"), "utf8");

function loadDoc(): ParticleDoc {
  const r = parseParticle(fixture);
  if (!r.ok || r.doc === null) throw new Error(JSON.stringify(r.errors));
  return r.doc;
}

const code = (doc: ParticleDoc, i: number): CodeLayer => doc.layers[i] as CodeLayer;

/** Straight RGBA of every texel of baked cell `k`, as rows of [r,g,b,a]. */
function cell(layer: CodeLayer, k: number): number[][] {
  const b = layer.baked!;
  const png = decodePng(decodeBase64(b.image.slice(b.image.indexOf(",") + 1))!);
  const ox = (k % b.cols) * layer.width;
  const oy = Math.floor(k / b.cols) * layer.height;
  const out: number[][] = [];
  for (let j = 0; j < layer.height; j++) {
    for (let i = 0; i < layer.width; i++) {
      const o = ((oy + j) * png.width + ox + i) * 4;
      out.push([png.pixels[o]!, png.pixels[o + 1]!, png.pixels[o + 2]!, png.pixels[o + 3]!]);
    }
  }
  return out;
}

// 128x128 px over a 128x128 world box centred on the origin: 1 px per unit.
const VIEW = { viewport: { x: -64, y: -64, width: 128, height: 128 }, width: 128, height: 128, layout: "separate" as const };

const px = (rgba: Uint8Array, x: number, y: number): number[] => {
  const o = (y * 128 + x) * 4;
  return [rgba[o]!, rgba[o + 1]!, rgba[o + 2]!, rgba[o + 3]!];
};

/** Straight-alpha compare, 1 LSB of float round-trip slack; a fully transparent
 * texel only has to come out fully transparent. */
function expectTexel(got: number[], want: number[], where: string): void {
  if (want[3] === 0) {
    expect(got[3], where).toBe(0);
    return;
  }
  for (let c = 0; c < 4; c++) expect(Math.abs(got[c]! - want[c]!), `${where} channel ${c}: got ${got} want ${want}`).toBeLessThanOrEqual(1);
}

/** Every texel of `layer` frame `k` at its block centre in `rgba`. Quad top-left
 * in pixels is (64 + offset - w*scale/2), each texel `scale` px wide. */
function expectQuad(rgba: Uint8Array, layer: CodeLayer, k: number, mapWant = (w: number[]) => w): void {
  const want = cell(layer, k);
  const s = layer.scale;
  const left = 64 + layer.offset.x - (layer.width * s) / 2;
  const top = 64 + layer.offset.y - (layer.height * s) / 2;
  for (let j = 0; j < layer.height; j++) {
    for (let i = 0; i < layer.width; i++) {
      const x = left + i * s + Math.floor(s / 2);
      const y = top + j * s + Math.floor(s / 2);
      expectTexel(px(rgba, x, y), mapWant(want[j * layer.width + i]!), `${layer.name} k=${k} texel (${i},${j})`);
    }
  }
}

const opaque = (c: number[]): boolean => c[3]! > 0;

describe("render_effect draws baked code layers", () => {
  it("bolt alone: the quad centre pixel is the baked frame's centre cell, and every texel lands nearest-sampled", () => {
    const doc = loadDoc();
    code(doc, 0).enabled = false;
    const bolt = code(doc, 1);
    const r = renderEffect(doc, { ...VIEW, times: [0.3], background: "transparent" });
    const rgba = r.frames[0]!.rgba;
    // t = 0.3 of an 8-frame loop is frame 2; the quad centre (64,64) is texel (8,8).
    const centre = cell(bolt, 2)[8 * 16 + 8]!;
    expect(opaque(centre)).toBe(true);
    expectTexel(px(rgba, 64, 64), centre, "centre");
    expectQuad(rgba, bolt, 2);
    // Outside the 64x64 quad nothing is drawn.
    expect(px(rgba, 31, 64)[3]).toBe(0);
    expect(px(rgba, 96, 64)[3]).toBe(0);
    expect(r.warnings).toEqual([]);
  });

  it("the frame follows time (looping): 0.06, 0.3, 0.7 show frames 0, 2, 5", () => {
    const doc = loadDoc();
    code(doc, 0).enabled = false;
    const bolt = code(doc, 1);
    const ks = [0, 2, 5];
    const flat = ks.map((k) => cell(bolt, k).flat().join(","));
    expect(new Set(flat).size).toBe(3); // the fixture's frames really differ
    const r = renderEffect(doc, { ...VIEW, times: [0.06, 0.3, 0.7], background: "transparent" });
    ks.forEach((k, i) => expectQuad(r.frames[i]!.rgba, bolt, k));
    // Past one loop the frame wraps: 1.3 shows frame 2 again.
    const wrap = renderEffect(doc, { ...VIEW, times: [1.3], background: "transparent" });
    expectQuad(wrap.frames[0]!.rgba, bolt, 2);
  });

  it("ring: offset and scale place the quad; a 4-frame layer picks its own frame", () => {
    const doc = loadDoc();
    code(doc, 1).enabled = false;
    const r = renderEffect(doc, { ...VIEW, times: [0.6], background: "transparent" });
    expectQuad(r.frames[0]!.rgba, code(doc, 0), 2); // floor(0.6 * 4)
  });

  it("document order and blend: ring (normal) under bolt (add) over opaque black", () => {
    const doc = loadDoc();
    const ring = code(doc, 0);
    const bolt = code(doc, 1);
    const r = renderEffect(doc, { ...VIEW, times: [0.3], background: "#000000" });
    const rgba = r.frames[0]!.rgba;
    const ringCell = cell(ring, 1);
    const boltCell = cell(bolt, 2);
    let checked = 0;
    // Pixels inside the ring quad (x 52..75, y 44..67) at ring texel centres.
    for (let j = 0; j < 12; j++) {
      for (let i = 0; i < 12; i++) {
        const x = 52 + i * 2 + 1;
        const y = 44 + j * 2 + 1;
        const rc = ringCell[j * 12 + i]!;
        const bc = boltCell[Math.floor((y - 32) / 4) * 16 + Math.floor((x - 32) / 4)]!;
        // ring normal over black, then bolt add, premultiplied, then straight (alpha 1).
        const want = [0, 1, 2].map((c) => {
          const v = (rc[c]! / 255) * (rc[3]! / 255) + (bc[c]! / 255) * (bc[3]! / 255);
          return Math.round(Math.min(1, v) * 255);
        });
        expectTexel(px(rgba, x, y), [...want, 255], `overlap (${x},${y})`);
        if (rc[3]! > 0 && bc[3]! > 0) checked++;
      }
    }
    expect(checked).toBeGreaterThan(0); // the two layers really overlap somewhere
  });

  it("tint and opacity params multiply the quad like a particle's tint", () => {
    const doc = loadDoc();
    code(doc, 0).enabled = false;
    const bolt = code(doc, 1);
    doc.params.push({ kind: "color", name: "hue", default: { r: 1, g: 0.5, b: 0.25, a: 0.8 } });
    doc.params.push({ kind: "scalar", name: "fade", default: 0.5, min: 0, max: 1 });
    bolt.tintParam = "hue";
    bolt.opacityParam = "fade";
    const r = renderEffect(doc, { ...VIEW, times: [0.3], background: "transparent" });
    expectQuad(r.frames[0]!.rgba, bolt, 2, (w) =>
      w[3] === 0 ? w : [w[0]!, Math.round(w[1]! * 0.5), Math.round(w[2]! * 0.25), Math.round(w[3]! * 0.8 * 0.5)],
    );
  });

  it("a one-shot holds its last frame until the end, then draws nothing", () => {
    const doc = loadDoc();
    doc.looping = false;
    code(doc, 0).enabled = false;
    const bolt = code(doc, 1);
    const r = renderEffect(doc, { ...VIEW, times: [0.95, 1.2], background: "transparent" });
    expectQuad(r.frames[0]!.rgba, bolt, 7);
    expect(r.frames[1]!.rgba.every((v) => v === 0)).toBe(true);
  });

  it("warns once when the baked frames are out of date with the code, and still draws them", () => {
    const doc = loadDoc();
    code(doc, 0).enabled = false;
    const bolt = code(doc, 1);
    bolt.source += "\n// edited";
    const r = renderEffect(doc, { ...VIEW, times: [0.06, 0.3], background: "transparent" });
    expect(r.warnings).toEqual(['Code layer "bolt": baked frames are out of date with its code; re-export from the editor.']);
    expectQuad(r.frames[1]!.rgba, bolt, 2);
  });

  it("an undecodable sheet warns and draws nothing instead of failing the render", () => {
    const doc = loadDoc();
    code(doc, 0).enabled = false;
    code(doc, 1).baked!.image = "data:image/png;base64,AAAA";
    const r = renderEffect(doc, { ...VIEW, times: [0.3], background: "transparent" });
    expect(r.warnings).toEqual(['Code layer "bolt": baked frames could not be decoded.']);
    expect(r.frames[0]!.rgba.every((v) => v === 0)).toBe(true);
  });

  it("auto-framing includes the code quad", () => {
    const doc = loadDoc();
    code(doc, 0).enabled = false;
    const r = renderEffect(doc, { times: [0.3], width: 128, height: 128, layout: "separate", background: "transparent" });
    // The 64-unit bolt quad, centred on the origin, fits inside the framed box.
    expect(r.viewport.x).toBeLessThanOrEqual(-32);
    expect(r.viewport.x + r.viewport.width).toBeGreaterThanOrEqual(32);
    expect(r.viewport.width).toBeLessThan(100); // framed on the quad, not the 100-unit empty fallback
  });
});
