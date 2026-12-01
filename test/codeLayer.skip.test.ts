// Task 6 (phase 18), amended at phase 19 M5: a code layer WITHOUT baked frames
// draws nothing on the CPU surfaces. A document with one emitter and one such
// code layer behaves exactly as the emitter-only document and reports one
// warning naming the code layer. (`hash` stays silent: a hash is not a
// render.) Baked code layers do render: see codeLayer.baked.test.ts.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { CODE_LAYER_LIMITS } from "@particlr/runtime";
import { handleSimulate } from "../src/tools/simulate.js";
import { handleRender } from "../src/tools/render.js";
import { readPresetText } from "../src/assets.js";

const base = JSON.parse(readPresetText("dust-puff")) as { layers: unknown[] };
const emitterOnly = JSON.stringify(base);
const withCode = JSON.stringify({
  ...base,
  layers: [
    ...base.layers,
    {
      id: "code1",
      name: "glow",
      kind: "code",
      enabled: true,
      blend: "add",
      offset: { x: 0, y: 0 },
      source: "function draw(p, t, ctx) {}",
      width: 8,
      height: 8,
      scale: CODE_LAYER_LIMITS.defaultScale,
    },
  ],
});
const WARNING = 'Code layer "glow" has no baked frames: export it from the particlr editor to play it here.';

describe("code layers on the MCP surfaces", () => {
  it("simulate_effect: same emitter output, one warning naming the code layer", () => {
    const a = handleSimulate({ doc: emitterOnly, seed: 9, duration: 1 }).structuredContent as any;
    const b = handleSimulate({ doc: withCode, seed: 9, duration: 1 }).structuredContent as any;
    expect(b.statehash).toBe(a.statehash);
    expect(b.layers.slice(0, a.layers.length)).toEqual(a.layers);
    expect(b.warnings.filter((w: string) => w.includes("glow"))).toEqual([WARNING]);
    expect(a.warnings).not.toContain(WARNING);
  });

  it("render_effect: same pixels, one warning naming the code layer", () => {
    const args = { seed: 9, frames: 2, width: 64, height: 64 };
    const ra = handleRender({ doc: emitterOnly, ...args });
    const rb = handleRender({ doc: withCode, ...args });
    const a = ra.structuredContent as any;
    const b = rb.structuredContent as any;
    // renderHash covers the serialized doc, so compare the PNG pixels instead.
    const png = (r: typeof ra) => r.content.filter((c) => c.type === "image").map((c: any) => c.data);
    expect(png(rb).length).toBeGreaterThan(0);
    expect(png(rb)).toEqual(png(ra));
    expect(b.warnings.filter((w: string) => w.includes("glow"))).toEqual([WARNING]);
    expect(a.warnings).not.toContain(WARNING);
  });

  it("simulate_effect still skips a BAKED code layer (no particles), without the no-baked warning", () => {
    const baked = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "fixtures", "code-layer-baked.prt"), "utf8");
    const r = handleSimulate({ doc: baked, seed: 9, duration: 1 }).structuredContent as any;
    expect(r.layers.map((l: any) => l.peakLive)).toEqual([0, 0]);
    expect(r.warnings.filter((w: string) => w.startsWith("Code layer"))).toEqual([]);
  });
});
