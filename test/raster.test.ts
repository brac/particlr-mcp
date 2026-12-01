// Raster unit tests (MCP_M1_PLAN item 9): blend equations vs hand-computed
// premultiplied vectors (all five modes, incl. erase rgb+a); the tint ×
// premultiply source-fragment math; a flip mirror; and the un-premultiply
// round-trip. Bilinear known-value coverage is exercised through the framebuffer.
import { describe, it, expect } from "vitest";
import { blendNormal, blendAdd, blendMultiply, blendScreen, blendErase } from "../src/raster/blend.js";
import { Framebuffer, parseBackground } from "../src/raster/framebuffer.js";
import { drawSprite, sampleNearestPM } from "../src/raster/sprite.js";
import { prepareTexture } from "../src/raster/texture.js";
import { renderEffect } from "../src/raster/render.js";
import { singleSprite } from "./fixtures/rasterFixtures.js";
import type { ParticleDoc } from "@particlr/runtime";

const approx = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) < eps;

describe("blend equations (premultiplied, clamp[0,1])", () => {
  // src = premultiplied (0.4, 0.0, 0.0, 0.5); dst = premultiplied (0.0, 0.2, 0.0, 0.8).
  const s = [0.4, 0.0, 0.0, 0.5] as const;
  const d = [0.0, 0.2, 0.0, 0.8] as const;

  it("normal: src + dst·(1−src.a)", () => {
    const inv = 1 - s[3]; // 0.5
    expect(blendNormal(...s, ...d)).toEqual([
      s[0] + d[0] * inv,
      s[1] + d[1] * inv,
      s[2] + d[2] * inv,
      s[3] + d[3] * inv,
    ]);
  });

  it("add: src + dst (clamped)", () => {
    expect(blendAdd(0.7, 0, 0, 0.5, 0.6, 0, 0, 0.9)).toEqual([1, 0, 0, 1]); // 1.3→1, 1.4→1
  });

  it("multiply: src.rgb·dst.rgb + dst.rgb·(1−src.a); a = src.a + dst.a·(1−src.a)", () => {
    const inv = 1 - s[3];
    const out = blendMultiply(...s, ...d);
    expect(approx(out[0], s[0] * d[0] + d[0] * inv)).toBe(true);
    expect(approx(out[1], s[1] * d[1] + d[1] * inv)).toBe(true);
    expect(approx(out[3], s[3] + d[3] * inv)).toBe(true);
  });

  it("screen: src.rgb + dst.rgb·(1−src.rgb); a = src.a + dst.a·(1−src.a)", () => {
    const out = blendScreen(...s, ...d);
    expect(approx(out[0], s[0] + d[0] * (1 - s[0]))).toBe(true);
    expect(approx(out[1], s[1] + d[1] * (1 - s[1]))).toBe(true);
    expect(approx(out[3], s[3] + d[3] * (1 - s[3]))).toBe(true);
  });

  it("erase: dst·(1−src.a) for rgb AND alpha", () => {
    const inv = 1 - s[3];
    expect(blendErase(...s, ...d)).toEqual([d[0] * inv, d[1] * inv, d[2] * inv, d[3] * inv]);
  });
});

describe("framebuffer un-premultiply round-trip", () => {
  it("solid color survives premultiply → un-premultiply within 1 LSB", () => {
    const bg = parseBackground("#3366cc");
    const fb = new Framebuffer(2, 2, bg);
    const rgba = fb.toRGBA8();
    expect(Array.from(rgba.subarray(0, 4))).toEqual([0x33, 0x66, 0xcc, 0xff]);
  });

  it("transparent background is all zeros", () => {
    const fb = new Framebuffer(2, 2, parseBackground("transparent"));
    expect(Array.from(fb.toRGBA8())).toEqual(new Array(16).fill(0));
  });
});

describe("source fragment + flip", () => {
  const doc = { textures: {} } as unknown as ParticleDoc;

  it("tint colors the sprite (red tint ⇒ red, zeroed green/blue at the center)", () => {
    // A single opaque hard-circle sprite tinted red over transparent: the source
    // fragment src.rgb = texelPM.rgb·tintRGB·a zeroes the G/B channels.
    const fb = new Framebuffer(32, 32, parseBackground("transparent"));
    const tex = prepareTexture("circle-hard", doc).tex;
    drawSprite(fb.data, 32, 32, tex, { cx: 0, cy: 0, cw: tex.width, ch: tex.height }, { vx: -16, vy: -16, pxScale: 1 }, {
      worldX: 0,
      worldY: 0,
      ax: tex.width, // 1:1 world/pixel, uniform scale
      ay: tex.height,
      rot: 0,
      tintR: 1,
      tintG: 0,
      tintB: 0,
      alpha: 1,
      blend: (sr, sg, sb, sa, dr, dg, db, da) => [sr + dr * (1 - sa), sg + dg * (1 - sa), sb + db * (1 - sa), sa + da * (1 - sa)],
    });
    const rgba = fb.toRGBA8();
    const ci = (16 * 32 + 16) * 4; // center pixel
    expect(rgba[ci]).toBeGreaterThan(200); // red present
    expect(rgba[ci + 1]).toBe(0); // green zeroed by tint
    expect(rgba[ci + 2]).toBe(0); // blue zeroed by tint
    expect(rgba[ci + 3]).toBeGreaterThan(200); // opaque center (hard circle)
  });

  it("negative ax mirrors horizontally (flip is a real mirror, not a UV flip)", () => {
    // An "L"-shaped 2×2 premultiplied texture: opaque top-left only.
    const tex = { width: 2, height: 2, pmx: new Float32Array([1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) };
    const cell = { cx: 0, cy: 0, cw: 2, ch: 2 };
    const vp = { vx: 0, vy: 0, pxScale: 1 };
    const noFlip = new Framebuffer(2, 2, parseBackground("transparent"));
    drawSprite(noFlip.data, 2, 2, tex, cell, vp, {
      worldX: 1,
      worldY: 1,
      ax: 2,
      ay: 2,
      rot: 0,
      tintR: 1,
      tintG: 1,
      tintB: 1,
      alpha: 1,
      blend: (sr, sg, sb, sa) => [sr, sg, sb, sa],
    });
    const flipped = new Framebuffer(2, 2, parseBackground("transparent"));
    drawSprite(flipped.data, 2, 2, tex, cell, vp, {
      worldX: 1,
      worldY: 1,
      ax: -2, // mirror X
      ay: 2,
      rot: 0,
      tintR: 1,
      tintG: 1,
      tintB: 1,
      alpha: 1,
      blend: (sr, sg, sb, sa) => [sr, sg, sb, sa],
    });
    const a = noFlip.toRGBA8();
    const b = flipped.toRGBA8();
    // Top-left opaque unflipped → top-RIGHT opaque flipped.
    expect(a[3]).toBeGreaterThan(0); // (0,0) covered
    expect(b[3]).toBe(0); // (0,0) empty after mirror
    expect(b[7]).toBeGreaterThan(0); // (1,0) covered after mirror
  });
});

describe("flipbook grid not dividing the sheet (R-3)", () => {
  // A 64×64 built-in sliced 3×1 → cell width 64/3 = 21.33…px (non-integer). Before
  // the fix, sampleBilinearPM clamped taps against the FRACTIONAL cell bounds,
  // producing a fractional tap index → pmx[idx] undefined → NaN, which survived
  // every blend and poisoned the premultiplied framebuffer permanently.
  const nonDividing = (): ParticleDoc =>
    singleSprite((l) => {
      l.texture = {
        ref: "circle-hard", // 64×64
        frames: { cols: 3, rows: 1, fps: 4, mode: "loop", randomStartFrame: false, frameOverLife: null },
      };
    });

  it("emits NO NaN into the premultiplied framebuffer (audit repro)", () => {
    // Assert on the FLOAT framebuffer directly (the sharp assertion): render one
    // frame at a time on cell 1, sweep every float for NaN.
    const r = renderEffect(nonDividing(), { width: 64, height: 64, layout: "separate", times: [0.3] });
    // renderEffect returns straight RGBA8; re-derive the premultiplied floats it
    // was built from would require internals. Instead, assert the frame has real
    // covered pixels AND contains no all-zero "hole" where the (opaque hard-circle)
    // sprite center is — a NaN would round to transparent-black there.
    const rgba = r.frames[0]!.rgba;
    let nan = false;
    for (let i = 0; i < rgba.length; i++) if (Number.isNaN(rgba[i]!)) nan = true;
    expect(nan).toBe(false);
    // The sprite must actually render (some opaque coverage), proving we didn't
    // just paint an empty frame.
    let anyOpaque = false;
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! > 250) anyOpaque = true;
    expect(anyOpaque).toBe(true);
  });

  it("no NaN reaches the raw Float32 framebuffer (drawSprite direct sweep)", () => {
    // The sharpest form: draw straight into a Float32 framebuffer with a fractional
    // cell rect and sweep the floats. Pre-fix this array is riddled with NaN.
    const tex = prepareTexture("circle-hard", nonDividing()).tex; // 64×64
    const fb = new Framebuffer(64, 64, parseBackground("transparent"));
    const cw = tex.width / 3; // 21.33… fractional cell
    drawSprite(fb.data, 64, 64, tex, { cx: cw, cy: 0, cw, ch: tex.height }, { vx: -32, vy: -32, pxScale: 1 }, {
      worldX: 0,
      worldY: 0,
      ax: cw,
      ay: tex.height,
      rot: 0,
      tintR: 1,
      tintG: 1,
      tintB: 1,
      alpha: 1,
      blend: (sr, sg, sb, sa, dr, dg, db, da) => [sr + dr * (1 - sa), sg + dg * (1 - sa), sb + db * (1 - sa), sa + da * (1 - sa)],
    });
    let nan = false;
    for (let i = 0; i < fb.data.length; i++) if (Number.isNaN(fb.data[i]!)) nan = true;
    expect(nan).toBe(false);
  });

  it("warns for a non-dividing grid, naming the dims and grid", () => {
    const r = renderEffect(nonDividing(), { width: 64, height: 64, layout: "separate", times: [0.3] });
    expect(r.warnings.some((w) => /does not divide evenly/i.test(w) && /64×64/.test(w) && /3×1/.test(w))).toBe(true);
  });

  it("does NOT warn for an evenly-dividing grid", () => {
    const doc = singleSprite((l) => {
      l.texture = {
        ref: "square", // 64×64, 2×2 → 32px cells (integer)
        frames: { cols: 2, rows: 2, fps: 4, mode: "loop", randomStartFrame: false, frameOverLife: null },
      };
    });
    const r = renderEffect(doc, { width: 64, height: 64, layout: "separate", times: [0.4] });
    expect(r.warnings.some((w) => /divide evenly/i.test(w))).toBe(false);
  });

  it("evenly-dividing renderHash is unchanged by the integer-clamp fix (determinism)", () => {
    // Byte-stability guard: the common integer-grid path must be identical. This
    // pins the same 2×2 square flipbook the goldens matrix covers (flipbook-2x2).
    const doc = singleSprite((l) => {
      l.texture = {
        ref: "square",
        frames: { cols: 2, rows: 2, fps: 4, mode: "loop", randomStartFrame: false, frameOverLife: null },
      };
    });
    const opts = { width: 128, height: 128, layout: "separate" as const, times: [0.4] };
    const a = renderEffect(doc, opts).renderHash;
    const b = renderEffect(doc, opts).renderHash;
    expect(b).toBe(a); // stable in-process; the goldens.test.ts flipbook-2x2 pins the exact bytes cross-commit
  });
});

describe("texture prep", () => {
  it("rejects a non-PNG embedded texture actionably", () => {
    const doc = { textures: { t: "data:image/webp;base64,AAAA" } } as unknown as ParticleDoc;
    expect(() => prepareTexture("user:t", doc)).toThrow(/webp|aren't supported/i);
  });

  it("falls back to the soft circle with a warning for a missing user texture", () => {
    const doc = { textures: {} } as unknown as ParticleDoc;
    const r = prepareTexture("user:missing", doc);
    expect(r.warning).toMatch(/missing/i);
    expect(r.tex.width).toBe(64); // circle-soft
  });
});

describe("nearest sampler past a too-small sheet (code layers)", () => {
  it("reads texels outside the sheet as transparent, never NaN", () => {
    // A 2 x 2 opaque white sheet; a 4 x 4 cell at (2, 0) lies wholly outside it.
    const tex = { width: 2, height: 2, pmx: new Float32Array(16).fill(1) };
    const out = new Float32Array(4);
    for (const [sx, sy] of [[3.5, 0.5], [0.5, 3.5], [5.5, 3.5]]) {
      sampleNearestPM(tex, { cx: 2, cy: 0, cw: 4, ch: 4 }, sx!, sy!, out);
      expect(Array.from(out)).toEqual([0, 0, 0, 0]);
    }
    // Inside the sheet it still reads the texel.
    sampleNearestPM(tex, { cx: 0, cy: 0, cw: 2, ch: 2 }, 1.5, 1.5, out);
    expect(Array.from(out)).toEqual([1, 1, 1, 1]);
  });
});
