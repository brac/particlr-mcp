// Minimal PNG decoder (MCP_M1_PLAN fact 5): 8-bit, non-interlaced, colorType 0
// (gray), 2 (RGB), 4 (gray+alpha) or 6 (RGBA), expanded to straight RGBA8.
// Palette PNGs are rejected, and a tRNS chunk is ignored (a colour-keyed image
// decodes opaque). Everything else is rejected with an actionable message.
// This is the ONLY path for embedded textures: Node has
// no `createImageBitmap`, so the CPU renderer decodes base64 PNG payloads here.
// Zero dependencies (node:zlib inflate + hand-rolled un-filtering).
import { inflateSync } from "node:zlib";
import { crc32 } from "./crc32.js";

export interface DecodedPng {
  width: number;
  height: number;
  /** Straight (non-premultiplied) RGBA8, row-major, length width*height*4. */
  pixels: Uint8Array;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Per-edge cap on a decoded texture (R-7). 4096 is the max texture size every
 * WebGL2/WebGPU baseline guarantees, so no texture this renderer could pair with
 * the GPU adapters is excluded — while IHDR can otherwise claim 2^31-1. */
export const MAX_PNG_EDGE = 4096;
/** Total pixels, i.e. the square of the edge cap (~67 MB of RGBA, ~268 MB once
 * premultiplied to Float32). Checked separately so a future edge bump can't
 * silently authorize a gigapixel decode. */
export const MAX_PNG_PIXELS = MAX_PNG_EDGE * MAX_PNG_EDGE;
/** Slack over the exact filtered-scanline size when inflating: a conforming
 * stream produces exactly `expected` bytes; anything materially larger is a
 * bomb, not a texture. */
const INFLATE_SLACK = 4096;

function readU32(b: Uint8Array, o: number): number {
  return ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
}

/** Paeth predictor (PNG filter type 4). */
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode a PNG byte array to straight RGBA8. Throws Error with an actionable
 * message on anything outside the supported subset (interlaced, non-8-bit, palette
 * colour type 3; colour types 0, 2, 4 and 6 are read, and a tRNS chunk is ignored)
 * or on a corrupt/mismatched CRC — the tool surfaces these as an
 * `isError` so an agent knows to supply a plain 8-bit PNG.
 */
export function decodePng(bytes: Uint8Array): DecodedPng {
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== SIGNATURE[i]) throw new Error("not a PNG (bad signature)");
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatParts: Uint8Array[] = [];
  let sawIHDR = false;
  let sawIEND = false;

  let o = 8;
  while (o < bytes.length) {
    if (o + 8 > bytes.length) throw new Error("truncated PNG (chunk header past EOF)");
    const len = readU32(bytes, o);
    const type = String.fromCharCode(bytes[o + 4]!, bytes[o + 5]!, bytes[o + 6]!, bytes[o + 7]!);
    const dataStart = o + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) throw new Error(`truncated PNG (chunk "${type}" past EOF)`);
    const crcStored = readU32(bytes, dataEnd);
    const crcCalc = crc32(bytes.subarray(o + 4, dataEnd));
    if (crcStored !== crcCalc) throw new Error(`PNG chunk "${type}" CRC mismatch (corrupt data)`);

    if (type === "IHDR") {
      width = readU32(bytes, dataStart);
      height = readU32(bytes, dataStart + 4);
      bitDepth = bytes[dataStart + 8]!;
      colorType = bytes[dataStart + 9]!;
      interlace = bytes[dataStart + 12]!;
      sawIHDR = true;
    } else if (type === "IDAT") {
      idatParts.push(bytes.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      sawIEND = true;
      break;
    }
    o = dataEnd + 4;
  }

  if (!sawIHDR) throw new Error("PNG missing IHDR");
  if (!sawIEND) throw new Error("PNG missing IEND");
  if (bitDepth !== 8) throw new Error(`unsupported PNG bit depth ${bitDepth}; the CPU renderer needs 8-bit`);
  if (interlace !== 0) throw new Error("unsupported interlaced PNG; re-export as non-interlaced (Adam7 not supported)");
  // Channels per pixel by colour type: 0 gray, 2 RGB, 4 gray+alpha, 6 RGBA. Palette (3) is unsupported.
  const channelsByType: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };
  const channels = channelsByType[colorType];
  if (channels === undefined) {
    throw new Error(
      `unsupported PNG color type ${colorType}; the CPU renderer supports grayscale (0), RGB (2), gray+alpha (4) and RGBA (6), not palette`,
    );
  }

  // R-7: IHDR is attacker-controlled — bound it BEFORE inflating or allocating.
  // A ~1 MB IDAT declaring 20000×20000 otherwise inflates to gigabytes and
  // OOM-kills the server (taking every in-memory session handle with it).
  if (width < 1 || height < 1) {
    throw new Error(`PNG declares ${width}x${height}px; width and height must be >= 1`);
  }
  if (width > MAX_PNG_EDGE || height > MAX_PNG_EDGE) {
    throw new Error(`PNG is ${width}x${height}px; embedded textures are capped at ${MAX_PNG_EDGE}px per edge`);
  }
  if (width * height > MAX_PNG_PIXELS) {
    throw new Error(`PNG is ${width}x${height} = ${width * height}px; embedded textures are capped at ${MAX_PNG_PIXELS}px`);
  }

  // Concatenate IDAT payloads and inflate.
  let total = 0;
  for (const p of idatParts) total += p.length;
  const zdata = new Uint8Array(total);
  {
    let z = 0;
    for (const p of idatParts) {
      zdata.set(p, z);
      z += p.length;
    }
  }
  const stride = width * channels;
  const expected = height * (stride + 1);
  // Bound the inflate itself too (R-7): the dimension caps above bound `expected`,
  // and zlib aborts past maxOutputLength instead of growing the heap.
  let raw: Uint8Array;
  try {
    raw = new Uint8Array(inflateSync(zdata, { maxOutputLength: expected + INFLATE_SLACK }));
  } catch (e) {
    throw new Error(
      `PNG IDAT did not inflate within the ${expected} bytes its ${width}x${height} header declares ` +
        `(corrupt, or a decompression bomb): ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  if (raw.length < expected) throw new Error("PNG data underflow after inflate (corrupt)");

  // Un-filter into a tight per-channel buffer, then expand to RGBA8.
  const unfiltered = new Uint8Array(height * stride);
  const bpp = channels; // bit depth is 8, so bytes-per-pixel === channels
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;
    for (let x = 0; x < stride; x++) {
      const rawByte = raw[srcRow + x]!;
      const a = x >= bpp ? unfiltered[dstRow + x - bpp]! : 0;
      const b = y > 0 ? unfiltered[dstRow - stride + x]! : 0;
      const c = y > 0 && x >= bpp ? unfiltered[dstRow - stride + x - bpp]! : 0;
      let val: number;
      switch (filter) {
        case 0:
          val = rawByte;
          break;
        case 1:
          val = rawByte + a;
          break;
        case 2:
          val = rawByte + b;
          break;
        case 3:
          val = rawByte + ((a + b) >> 1);
          break;
        case 4:
          val = rawByte + paeth(a, b, c);
          break;
        default:
          throw new Error(`unsupported PNG filter type ${filter}`);
      }
      unfiltered[dstRow + x] = val & 0xff;
    }
  }

  // Expand to RGBA8 (types without alpha get opaque alpha; gray is replicated to R, G, B).
  const pixels = new Uint8Array(width * height * 4);
  if (channels === 4) {
    pixels.set(unfiltered.subarray(0, width * height * 4));
  } else {
    for (let i = 0; i < width * height; i++) {
      const s = i * channels;
      if (channels >= 3) {
        pixels[i * 4] = unfiltered[s]!;
        pixels[i * 4 + 1] = unfiltered[s + 1]!;
        pixels[i * 4 + 2] = unfiltered[s + 2]!;
        pixels[i * 4 + 3] = 255;
      } else {
        const g = unfiltered[s]!;
        pixels[i * 4] = g;
        pixels[i * 4 + 1] = g;
        pixels[i * 4 + 2] = g;
        pixels[i * 4 + 3] = channels === 2 ? unfiltered[s + 1]! : 255;
      }
    }
  }

  return { width, height, pixels };
}
