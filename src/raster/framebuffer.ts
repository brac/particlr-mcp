// Float32 PREMULTIPLIED RGBA framebuffer (MCP_M1_PLAN fact 1): the compositing
// target sprites blend into, and the source of the final straight-RGBA8 buffer
// the goldens hash and the PNG encoder consumes. All math in byte/255 float
// space, no gamma conversion.
import { RenderError } from "./errors.js";

export interface Background {
  kind: "transparent" | "solid" | "checker";
  /** Premultiplied RGBA in [0,1] for the solid case. */
  r?: number;
  g?: number;
  b?: number;
  a?: number;
}

// Checker palette mirrors the editor preview's transparency checker
// (apps/editor/src/styles/app.css .bg-checker: base #3a3d44, squares #2a2c31),
// 8px tiles. Opaque, so premultiplied === straight/255.
const CHECKER_TILE = 8;
const CHECKER_A: [number, number, number] = [0x3a / 255, 0x3d / 255, 0x44 / 255];
const CHECKER_B: [number, number, number] = [0x2a / 255, 0x2c / 255, 0x31 / 255];

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Parse a background spec: "transparent" | "checker" | a hex color
 * ("#rgb", "#rrggbb", "#rrggbbaa"). Anything else is an actionable RenderError.
 * A hex color is stored premultiplied.
 */
export function parseBackground(spec: string | undefined): Background {
  if (spec === undefined || spec === "checker") return { kind: "checker" };
  if (spec === "transparent") return { kind: "transparent" };
  if (spec.startsWith("#")) {
    const hex = spec.slice(1);
    let r: number, g: number, b: number, a = 255;
    if (hex.length === 3) {
      r = parseInt(hex[0]! + hex[0]!, 16);
      g = parseInt(hex[1]! + hex[1]!, 16);
      b = parseInt(hex[2]! + hex[2]!, 16);
    } else if (hex.length === 6 || hex.length === 8) {
      r = parseInt(hex.slice(0, 2), 16);
      g = parseInt(hex.slice(2, 4), 16);
      b = parseInt(hex.slice(4, 6), 16);
      if (hex.length === 8) a = parseInt(hex.slice(6, 8), 16);
    } else {
      throw new RenderError(`background "${spec}" is not a valid hex color; use #rgb, #rrggbb, or #rrggbbaa`);
    }
    if ([r, g, b, a].some((v) => Number.isNaN(v))) {
      throw new RenderError(`background "${spec}" is not a valid hex color; use #rgb, #rrggbb, or #rrggbbaa`);
    }
    const af = a / 255;
    return { kind: "solid", r: (r / 255) * af, g: (g / 255) * af, b: (b / 255) * af, a: af };
  }
  throw new RenderError(`background "${spec}" is not recognized; use "checker", "transparent", or a hex color`);
}

export class Framebuffer {
  readonly width: number;
  readonly height: number;
  /** Premultiplied RGBA in [0,1], row-major, length width*height*4. */
  readonly data: Float32Array;

  constructor(width: number, height: number, bg: Background) {
    this.width = width;
    this.height = height;
    this.data = new Float32Array(width * height * 4);
    this.fillBackground(bg);
  }

  private fillBackground(bg: Background): void {
    const d = this.data;
    if (bg.kind === "transparent") return; // already all zeros
    if (bg.kind === "solid") {
      const { r = 0, g = 0, b = 0, a = 0 } = bg;
      for (let i = 0; i < this.width * this.height; i++) {
        d[i * 4] = r;
        d[i * 4 + 1] = g;
        d[i * 4 + 2] = b;
        d[i * 4 + 3] = a;
      }
      return;
    }
    // checker (opaque; premultiplied === straight)
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const even = ((Math.floor(x / CHECKER_TILE) + Math.floor(y / CHECKER_TILE)) & 1) === 0;
        const c = even ? CHECKER_A : CHECKER_B;
        const i = (y * this.width + x) * 4;
        d[i] = c[0];
        d[i + 1] = c[1];
        d[i + 2] = c[2];
        d[i + 3] = 1;
      }
    }
  }

  /** Un-premultiply → straight RGBA8 (row-major, length width*height*4). This is
   * the buffer the goldens hash and the PNG encoder writes (fact 1). */
  toRGBA8(): Uint8Array {
    const d = this.data;
    const out = new Uint8Array(this.width * this.height * 4);
    for (let i = 0; i < this.width * this.height; i++) {
      const pa = d[i * 4 + 3]!;
      if (pa <= 0) {
        out[i * 4] = 0;
        out[i * 4 + 1] = 0;
        out[i * 4 + 2] = 0;
        out[i * 4 + 3] = 0;
      } else {
        out[i * 4] = Math.round(clamp01(d[i * 4]! / pa) * 255);
        out[i * 4 + 1] = Math.round(clamp01(d[i * 4 + 1]! / pa) * 255);
        out[i * 4 + 2] = Math.round(clamp01(d[i * 4 + 2]! / pa) * 255);
        out[i * 4 + 3] = Math.round(clamp01(pa) * 255);
      }
    }
    return out;
  }
}
