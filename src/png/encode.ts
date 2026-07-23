// Minimal PNG encoder (MCP_M1_PLAN fact 5): 8-bit colorType 6 (RGBA),
// non-interlaced, filter type 0 (None) on every scanline. IHDR + IDAT
// (node:zlib deflateSync) + IEND, each chunk CRC-32'd. Zero dependencies.
//
// PNG is DELIVERY ONLY (arc-doc M1 gate correction): deflate output can drift
// across Node majors, so goldens hash the raw RGBA framebuffer, never PNG bytes.
// Two encodes of the same buffer in one process are byte-identical (the e2e
// asserts it), which is all the tool's cross-process determinism needs at a
// pinned Node major.
import { deflateSync } from "node:zlib";
import { crc32 } from "./crc32.js";

const SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function u32(v: number): Uint8Array {
  const b = new Uint8Array(4);
  b[0] = (v >>> 24) & 0xff;
  b[1] = (v >>> 16) & 0xff;
  b[2] = (v >>> 8) & 0xff;
  b[3] = v & 0xff;
  return b;
}

/** Assemble one PNG chunk: length + type + data + CRC(type+data). */
function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new Uint8Array(4);
  for (let i = 0; i < 4; i++) typeBytes[i] = type.charCodeAt(i);
  const typeAndData = new Uint8Array(4 + data.length);
  typeAndData.set(typeBytes, 0);
  typeAndData.set(data, 4);
  const out = new Uint8Array(4 + typeAndData.length + 4);
  out.set(u32(data.length), 0);
  out.set(typeAndData, 4);
  out.set(u32(crc32(typeAndData)), 4 + typeAndData.length);
  return out;
}

/**
 * Encode straight (non-premultiplied) RGBA8 pixels (row-major, length w*h*4)
 * into a PNG byte array. Every scanline is prefixed with filter byte 0 (None) —
 * the simplest deterministic filter; the plan does not require adaptive
 * filtering and it would only complicate cross-Node reproducibility reasoning.
 */
export function encodePng(rgba: Uint8Array, width: number, height: number): Uint8Array {
  if (rgba.length !== width * height * 4) {
    throw new Error(`encodePng: expected ${width * height * 4} bytes, got ${rgba.length}`);
  }
  // IHDR: width, height, bitDepth 8, colorType 6 (RGBA), compression 0, filter 0, interlace 0.
  const ihdr = new Uint8Array(13);
  ihdr.set(u32(width), 0);
  ihdr.set(u32(height), 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // interlace: none

  // Filtered raw stream: one filter-0 byte per row, then the row's RGBA bytes.
  const stride = width * 4;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const src = y * stride;
    const dst = y * (stride + 1);
    raw[dst] = 0; // filter: None
    raw.set(rgba.subarray(src, src + stride), dst + 1);
  }
  const idatData = deflateSync(raw);

  const ihdrChunk = chunk("IHDR", ihdr);
  const idatChunk = chunk("IDAT", idatData);
  const iendChunk = chunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(
    SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let o = 0;
  out.set(SIGNATURE, o);
  o += SIGNATURE.length;
  out.set(ihdrChunk, o);
  o += ihdrChunk.length;
  out.set(idatChunk, o);
  o += idatChunk.length;
  out.set(iendChunk, o);
  return out;
}
