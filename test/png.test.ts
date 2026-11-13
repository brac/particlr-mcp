// PNG codec (MCP_M1_PLAN item 9): encode→decode round-trips pixel-exact; the
// decoder rejects interlaced/16-bit/palette with actionable errors and validates
// CRCs; two in-process encodes of one buffer are byte-identical (all the tool's
// cross-process determinism needs at a pinned Node major).
import { describe, it, expect } from "vitest";
import { deflateSync } from "node:zlib";
import { encodePng } from "../src/png/encode.js";
import { decodePng } from "../src/png/decode.js";
import { crc32 } from "../src/png/crc32.js";

function makeRGBA(w: number, h: number): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    px[i * 4] = (i * 7) & 0xff;
    px[i * 4 + 1] = (i * 13) & 0xff;
    px[i * 4 + 2] = (i * 29) & 0xff;
    px[i * 4 + 3] = (i * 5 + 3) & 0xff;
  }
  return px;
}

describe("png codec", () => {
  it("round-trips RGBA pixel-exact (several sizes)", () => {
    for (const [w, h] of [[1, 1], [2, 3], [16, 16], [17, 9], [64, 8]] as const) {
      const src = makeRGBA(w, h);
      const png = encodePng(src, w, h);
      const dec = decodePng(png);
      expect(dec.width).toBe(w);
      expect(dec.height).toBe(h);
      expect(Buffer.from(dec.pixels).equals(Buffer.from(src))).toBe(true);
    }
  });

  it("two in-process encodes of one buffer are byte-identical", () => {
    const src = makeRGBA(20, 12);
    const a = encodePng(src, 20, 12);
    const b = encodePng(src, 20, 12);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it("decodes an RGB (colorType 2) PNG to opaque RGBA", () => {
    // Hand-build a 2×2 RGB PNG via the encoder path is RGBA-only, so assemble a
    // minimal colorType-2 stream directly to exercise the RGB→RGBA expansion.
    const w = 2;
    const h = 2;
    const rgb = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]);
    const stride = w * 3;
    const raw = new Uint8Array(h * (stride + 1));
    for (let y = 0; y < h; y++) {
      raw[y * (stride + 1)] = 0;
      raw.set(rgb.subarray(y * stride, y * stride + stride), y * (stride + 1) + 1);
    }
    const png = buildPng(w, h, 2, deflateSync(raw));
    const dec = decodePng(png);
    expect(Array.from(dec.pixels)).toEqual([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255]);
  });

  it("decodes 8-bit grayscale (colorType 0) to opaque RGBA with gray replicated", () => {
    const w = 3;
    const h = 2;
    const gray = [0, 100, 255, 7, 8, 9];
    const raw = new Uint8Array(h * (w + 1));
    for (let y = 0; y < h; y++) {
      raw[y * (w + 1)] = 0;
      for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = gray[y * w + x]!;
    }
    const dec = decodePng(buildPng(w, h, 0, deflateSync(raw)));
    expect(dec.width).toBe(w);
    expect(dec.height).toBe(h);
    expect(Array.from(dec.pixels)).toEqual(gray.flatMap((g) => [g, g, g, 255]));
  });

  it("decodes 8-bit gray+alpha (colorType 4) under every scanline filter (stride is 2 bytes per pixel)", () => {
    const w = 4;
    const h = 5;
    const ga = new Uint8Array(w * h * 2);
    for (let i = 0; i < w * h; i++) {
      ga[i * 2] = (i * 37 + 11) & 0xff;
      ga[i * 2 + 1] = (i * 53 + 90) & 0xff;
    }
    const raw = filterRows(ga, w, h, 2, [0, 1, 2, 3, 4]);
    const dec = decodePng(buildPng(w, h, 4, deflateSync(raw)));
    const want: number[] = [];
    for (let i = 0; i < w * h; i++) want.push(ga[i * 2]!, ga[i * 2]!, ga[i * 2]!, ga[i * 2 + 1]!);
    expect(Array.from(dec.pixels)).toEqual(want);
  });

  it("rejects interlaced, 16-bit, and palette PNGs actionably", () => {
    const good = encodePng(makeRGBA(4, 4), 4, 4);
    // interlace byte is IHDR data offset 12 (after 8-byte sig + 8-byte chunk header + 12 IHDR bytes).
    const interlaced = good.slice();
    interlaced[8 + 8 + 12] = 1;
    fixIhdrCrc(interlaced);
    expect(() => decodePng(interlaced)).toThrow(/interlaced/i);

    const deep = good.slice();
    deep[8 + 8 + 8] = 16; // bit depth
    fixIhdrCrc(deep);
    expect(() => decodePng(deep)).toThrow(/bit depth/i);

    const palette = good.slice();
    palette[8 + 8 + 9] = 3; // color type palette
    fixIhdrCrc(palette);
    expect(() => decodePng(palette)).toThrow(/color type/i);
  });

  it("rejects a corrupt CRC", () => {
    const good = encodePng(makeRGBA(4, 4), 4, 4);
    const bad = good.slice();
    bad[18] = (bad[18]! ^ 0xff) & 0xff; // flip a byte inside IHDR (CRC no longer matches)
    expect(() => decodePng(bad)).toThrow(/CRC|corrupt/i);
  });

  it("rejects a non-PNG signature", () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow(/signature|PNG/i);
  });
});

// --- helpers: assemble a raw PNG for the colorType/IHDR-tamper cases ----------

function u32(v: number): Uint8Array {
  return new Uint8Array([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]);
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const t = new Uint8Array(4);
  for (let i = 0; i < 4; i++) t[i] = type.charCodeAt(i);
  const td = new Uint8Array(4 + data.length);
  td.set(t, 0);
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
  const total = sig.length + chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  out.set(sig, o);
  o += sig.length;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
/** Recompute the IHDR chunk CRC after tampering a header byte, so the decoder
 * reaches the semantic rejection instead of failing on the CRC first. */
function fixIhdrCrc(png: Uint8Array): void {
  const typeAndData = png.subarray(8 + 4, 8 + 8 + 13); // IHDR type(4)+data(13)
  png.set(u32(crc32(typeAndData)), 8 + 8 + 13);
}

/** Filter tight pixel data row by row (filter type per row from `types`, cycled) so
 * the decoder's per-bpp neighbour lookups are exercised. */
function filterRows(px: Uint8Array, w: number, h: number, bpp: number, types: number[]): Uint8Array {
  const stride = w * bpp;
  const out = new Uint8Array(h * (stride + 1));
  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < h; y++) {
    const f = types[y % types.length]!;
    out[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const cur = px[y * stride + x]!;
      const a = x >= bpp ? px[y * stride + x - bpp]! : 0;
      const b = y > 0 ? px[(y - 1) * stride + x]! : 0;
      const c = y > 0 && x >= bpp ? px[(y - 1) * stride + x - bpp]! : 0;
      const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c);
      out[y * (stride + 1) + 1 + x] = (cur - pred) & 0xff;
    }
  }
  return out;
}
