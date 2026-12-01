// Input bounds for the published MCP surface (audit R-4…R-8). Every tool
// argument here is agent-supplied and therefore prompt-injectable, and the stdio
// server is single-threaded and long-lived: an unbounded value doesn't just fail
// one call, it wedges or OOM-kills the process holding every open session
// handle. Each bound gets a just-INSIDE case (must still work, byte-for-byte)
// and a just-OUTSIDE case (must reject fast, with an actionable message — never
// a hang, never an allocation attempt). The outside values are deliberately
// absurd but cheap: we assert the rejection, not the wall clock.
import { describe, it, expect } from "vitest";
import { z } from "zod";
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import {
  renderEffect,
  MAX_FRAMES,
  MAX_FPS,
  MAX_DURATION,
  MAX_OUTPUT_PIXELS,
} from "../src/raster/render.js";
import { renderInputShape, handleRender } from "../src/tools/render.js";
import { simulateInputShape, handleSimulate } from "../src/tools/simulate.js";
import { decodePng, MAX_PNG_EDGE } from "../src/png/decode.js";
import { prepareTexture } from "../src/raster/texture.js";
import { encodePng } from "../src/png/encode.js";
import { crc32 } from "../src/png/crc32.js";
import { RenderError } from "../src/raster/errors.js";
import { singleSprite, asymmetricPngDataUrl } from "./fixtures/rasterFixtures.js";
import { readPresetText } from "../src/assets.js";
import type { ParticleDoc } from "@particlr/runtime";

const renderArgs = z.object(renderInputShape);
const simulateArgs = z.object(simulateInputShape);
const doc = (): ParticleDoc => singleSprite(() => {});
const explosionText = readPresetText("explosion");

type SimOut = {
  layers: { samples: { t: number; count: number }[] }[];
  statehash: string;
  echo: { seed: number; dt: number; steps: number };
  warnings: string[];
};
const sim = (args: Parameters<typeof handleSimulate>[0]): SimOut =>
  handleSimulate(args).structuredContent as unknown as SimOut;

describe("R-4 — frames/fps are bounded before the times array is materialized", () => {
  it("frames at the cap still renders", () => {
    const r = renderEffect(doc(), { frames: MAX_FRAMES, width: 32, height: 32 });
    expect(r.snappedTimes.length).toBe(MAX_FRAMES);
  });

  it("an absurd `frames` throws RenderError instead of allocating", () => {
    expect(() => renderEffect(doc(), { frames: 1e8 })).toThrow(RenderError);
    expect(() => renderEffect(doc(), { frames: 1e8 })).toThrow(/exceeds the cap of 64/);
  });

  it("an absurd `fps` throws RenderError instead of allocating", () => {
    expect(() => renderEffect(doc(), { fps: 1e7 })).toThrow(/exceeds the cap of 64/);
    expect(() => renderEffect(doc(), { fps: Number.POSITIVE_INFINITY })).toThrow(RenderError);
  });

  it("the zod schema rejects out-of-range frames/fps at the tool boundary", () => {
    expect(renderArgs.safeParse({ frames: MAX_FRAMES }).success).toBe(true);
    expect(renderArgs.safeParse({ frames: MAX_FRAMES + 1 }).success).toBe(false);
    expect(renderArgs.safeParse({ fps: MAX_FPS }).success).toBe(true);
    expect(renderArgs.safeParse({ fps: MAX_FPS + 1 }).success).toBe(false);
  });

  it("handleRender surfaces the overshoot as a clean isError, not a throw", () => {
    const res = handleRender({ doc: explosionText, frames: 1e8 });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.structuredContent)).toMatch(/exceeds the cap/);
  });
});

describe("R-5 — explicit `times` are bounded per element and in length", () => {
  it("a time at the MAX_DURATION ceiling still renders", () => {
    const r = renderEffect(doc(), { times: [0, MAX_DURATION], width: 16, height: 16 });
    expect(r.snappedTimes.length).toBe(2);
    expect(r.snappedTimes[1]).toBeCloseTo(MAX_DURATION, 3);
  });

  it("a nonsense time throws instead of stepping ~6e10 times", () => {
    expect(() => renderEffect(doc(), { times: [1e9] })).toThrow(RenderError);
    expect(() => renderEffect(doc(), { times: [1e9] })).toThrow(/outside the supported range/);
    expect(() => renderEffect(doc(), { times: [Number.NaN] })).toThrow(/outside the supported range/);
  });

  it("more than MAX_FRAMES times is rejected", () => {
    const many = Array.from({ length: MAX_FRAMES + 1 }, (_, i) => i * 0.01);
    expect(() => renderEffect(doc(), { times: many })).toThrow(/exceeds the cap of 64/);
  });

  it("the frames/fps range itself is bounded (a doc claiming an absurd duration)", () => {
    const d = doc();
    const wild: ParticleDoc = { ...d, looping: true, duration: 1e9 };
    expect(() => renderEffect(wild, { frames: 4 })).toThrow(/ceiling/);
  });

  it("the zod schema bounds each time and the array length", () => {
    expect(renderArgs.safeParse({ times: [0, MAX_DURATION] }).success).toBe(true);
    expect(renderArgs.safeParse({ times: [MAX_DURATION + 1] }).success).toBe(false);
    expect(renderArgs.safeParse({ times: new Array(MAX_FRAMES + 1).fill(0) }).success).toBe(false);
  });
});

describe("R-6 — simulate_effect floors dt and sampleInterval", () => {
  it("the zod schema rejects sub-millisecond dt / sampleInterval", () => {
    expect(simulateArgs.safeParse({ dt: 1 / 1000 }).success).toBe(true);
    expect(simulateArgs.safeParse({ dt: 1e-9 }).success).toBe(false);
    expect(simulateArgs.safeParse({ sampleInterval: 1 / 1000 }).success).toBe(true);
    expect(simulateArgs.safeParse({ sampleInterval: 1e-12 }).success).toBe(false);
  });

  it("the handler floors a denormal dt instead of running ~3e9 steps", () => {
    const out = sim({ doc: explosionText, duration: 1, dt: 1e-9 });
    expect(out.echo.dt).toBe(1 / 1000);
    expect(out.echo.steps).toBe(1000);
  });

  it("a fine-but-legal sampleInterval is untouched", () => {
    const out = sim({ doc: explosionText, duration: 3, dt: 1 / 60, sampleInterval: 0.001 });
    expect(out.layers[0]!.samples.length).toBe(3001);
    expect(out.warnings.join(" ")).not.toMatch(/widened/);
  });

  it("a denormal sampleInterval widens (with a warning) instead of growing the response", () => {
    // At the 60s duration cap even the floored 1ms interval would emit 60001
    // samples per layer; the widen keeps the series spanning the whole run.
    const out = sim({ doc: explosionText, duration: 60, sampleInterval: 1e-9 });
    for (const l of out.layers) expect(l.samples.length).toBeLessThanOrEqual(4097);
    expect(out.warnings.join(" ")).toMatch(/widened/);
  });
});

describe("R-7 — the PNG decoder refuses decompression bombs", () => {
  it("an ordinary PNG still round-trips", () => {
    const px = new Uint8Array(64 * 64 * 4).fill(200);
    const dec = decodePng(encodePng(px, 64, 64));
    expect(dec.width).toBe(64);
    expect(dec.height).toBe(64);
  });

  it("rejects an oversized IHDR before inflating anything", () => {
    const png = buildPng(20000, 20000, 6, deflateSync(new Uint8Array(16)));
    expect(() => decodePng(png)).toThrow(new RegExp(`${MAX_PNG_EDGE}px per edge`));
  });

  it("accepts the edge cap itself (fails later, on the truncated data)", () => {
    const png = buildPng(MAX_PNG_EDGE, MAX_PNG_EDGE, 6, deflateSync(new Uint8Array(16)));
    expect(() => decodePng(png)).toThrow(/underflow/);
  });

  it("rejects an IDAT that inflates far past its declared size", () => {
    // 4 MB of zeros deflates to a few KB: the classic bomb shape. The header
    // claims 4x4 (68 raw bytes), so maxOutputLength stops zlib immediately.
    const bomb = deflateSync(new Uint8Array(4 * 1024 * 1024));
    expect(bomb.length).toBeLessThan(64 * 1024);
    expect(() => decodePng(buildPng(4, 4, 6, bomb))).toThrow(/decompression bomb|inflate/i);
  });

  it("prepareTexture decodes a small embedded PNG but caps the raw base64 length", () => {
    const ok = doc();
    ok.textures = { t: asymmetricPngDataUrl() };
    expect(prepareTexture("user:t", ok).tex.width).toBe(8);

    const huge = doc();
    huge.textures = { t: `data:image/png;base64,${"A".repeat(8 * 1024 * 1024 + 1)}` };
    expect(() => prepareTexture("user:t", huge)).toThrow(RenderError);
    expect(() => prepareTexture("user:t", huge)).toThrow(/capped at/);
  });
});

describe("R-8 — the total output-pixel budget", () => {
  it("a large-but-reasonable separate render still works", () => {
    const r = renderEffect(doc(), { layout: "separate", frames: 16, width: 256, height: 256 });
    expect(r.images.length).toBe(16);
    expect(16 * 256 * 256).toBeLessThanOrEqual(MAX_OUTPUT_PIXELS);
  });

  it("rejects the documented worst case BEFORE rendering, naming the combination", () => {
    const t0 = Date.now();
    expect(() =>
      renderEffect(doc(), { layout: "separate", frames: 64, width: 1024, height: 1024, supersample: 4 }),
    ).toThrow(/64 frames at 1024x1024px .* output pixels/);
    expect(Date.now() - t0).toBeLessThan(5000); // rejected, not rendered
  });

  it("the same request through the tool is a clean isError", () => {
    const res = handleRender({ doc: explosionText, layout: "separate", frames: 64, width: 1024, height: 1024 });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.structuredContent)).toMatch(/output pixels/);
  });

  it("contact sheets are unaffected (the sheet shrink already bounds them)", () => {
    const r = renderEffect(doc(), { layout: "sheet", frames: 64, width: 1024, height: 1024 });
    expect(r.images.length).toBe(1);
    expect(r.images[0]!.width).toBeLessThanOrEqual(1536);
  });
});

describe("determinism is untouched by the bounds", () => {
  it("an in-budget render is byte-identical run to run and hash-stable", () => {
    const opts = { width: 64, height: 64, layout: "separate" as const, times: [0.1] };
    const a = renderEffect(doc(), opts);
    const b = renderEffect(doc(), opts);
    expect(a.renderHash).toBe(b.renderHash);
    expect(Buffer.from(a.frames[0]!.rgba).equals(Buffer.from(b.frames[0]!.rgba))).toBe(true);
    // The bounds must not move any valid render. The pixels are pinned directly: this
    // sha256 of frames[0].rgba was measured identical at base bcc59c7 (schema 13) and
    // at schema 14. renderHash also folds in serializeParticle(doc), so the schema 14
    // stamp moved it from 8039ccc0 to d349d5e1 with no pixel change, and the schema 15
    // stamp from d349d5e1 to b2cf340a, again with the pixel sha unchanged.
    expect(createHash("sha256").update(Buffer.from(a.frames[0]!.rgba)).digest("hex")).toBe(
      "a915548964d4e7c5e69d49a1b702ba87295a6be4fd96cc362ec3a59aa0ded909",
    );
    expect(a.renderHash).toBe("b2cf340a");
  });

  it("an in-budget simulate keeps its statehash", () => {
    const out = sim({ doc: explosionText, seed: 42, duration: 2 });
    expect(out.echo.dt).toBe(1 / 60);
    expect(out.statehash).toBe("5110bd39");
  });
});

// --- helpers: assemble a raw PNG with valid CRCs (mirrors png.test.ts) --------

function u32(v: number): Uint8Array {
  return new Uint8Array([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]);
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const td = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) td[i] = type.charCodeAt(i);
  td.set(data, 4);
  const out = new Uint8Array(4 + td.length + 4);
  out.set(u32(data.length), 0);
  out.set(td, 4);
  out.set(u32(crc32(td)), 4 + td.length);
  return out;
}
function buildPng(w: number, h: number, colorType: number, idat: Uint8Array): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  ihdr.set(u32(w), 0);
  ihdr.set(u32(h), 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  const chunks = [chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(sig.length + chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  out.set(sig, o);
  o += sig.length;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
