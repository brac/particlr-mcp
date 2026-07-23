// Minimal PNG decoder (MCP_M1_PLAN fact 5): 8-bit, non-interlaced, colorType 6
// (RGBA) or 2 (RGB → expanded to opaque RGBA). Everything else is rejected with
// an actionable message. This is the ONLY path for embedded textures: Node has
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
 * message on anything outside the supported subset (interlaced, 16-bit, palette,
 * grayscale) or on a corrupt/mismatched CRC — the tool surfaces these as an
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
  if (colorType !== 6 && colorType !== 2) {
    throw new Error(
      `unsupported PNG color type ${colorType}; the CPU renderer needs truecolor RGBA (6) or RGB (2), not palette/grayscale`,
    );
  }
  const channels = colorType === 6 ? 4 : 3;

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
  const raw = new Uint8Array(inflateSync(zdata));

  const stride = width * channels;
  const expected = height * (stride + 1);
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

  // Expand to RGBA8 (colorType 2 → opaque alpha).
  const pixels = new Uint8Array(width * height * 4);
  if (channels === 4) {
    pixels.set(unfiltered.subarray(0, width * height * 4));
  } else {
    for (let i = 0; i < width * height; i++) {
      pixels[i * 4] = unfiltered[i * 3]!;
      pixels[i * 4 + 1] = unfiltered[i * 3 + 1]!;
      pixels[i * 4 + 2] = unfiltered[i * 3 + 2]!;
      pixels[i * 4 + 3] = 255;
    }
  }

  return { width, height, pixels };
}
