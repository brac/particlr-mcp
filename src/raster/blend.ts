// The five .prt blend modes as pure per-pixel functions over PREMULTIPLIED RGBA
// (MCP_M1_PLAN fact 2). This is pixi v8's GL blend map, equation ADD, with a
// clamp to [0,1] after each op. `src` and `dst` are premultiplied; the result is
// premultiplied. Reference: pixi's blend-mode GL factors
// (packages/runtime/src/pixi/renderer.ts binds `layer.blend` straight onto
// ParticleContainer.blendMode, whose strings are our enum values — these
// formulas reproduce that GPU output on the CPU).
//
// IMPORTANT — erase scope: pixi's GL `erase` zeroes RGB *and* alpha via
// dst·(1−src.a). The three.js adapter's `-SRC_COLOR` variant was pixi's WebGPU
// table and is deliberately NOT used here (fact 2).
import type { BlendMode } from "@particlr/runtime";

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Four premultiplied channels, in place order [r, g, b, a]. */
export type RGBA4 = [number, number, number, number];

// Each mode composites premultiplied `src` over premultiplied `dst`.
// out = src + dst·(1−src.a)
export function blendNormal(sr: number, sg: number, sb: number, sa: number, dr: number, dg: number, db: number, da: number): RGBA4 {
  const inv = 1 - sa;
  return [clamp01(sr + dr * inv), clamp01(sg + dg * inv), clamp01(sb + db * inv), clamp01(sa + da * inv)];
}

// out = src + dst
export function blendAdd(sr: number, sg: number, sb: number, sa: number, dr: number, dg: number, db: number, da: number): RGBA4 {
  return [clamp01(sr + dr), clamp01(sg + dg), clamp01(sb + db), clamp01(sa + da)];
}

// out.rgb = src.rgb·dst.rgb + dst.rgb·(1−src.a); out.a = src.a + dst.a·(1−src.a)
export function blendMultiply(sr: number, sg: number, sb: number, sa: number, dr: number, dg: number, db: number, da: number): RGBA4 {
  const inv = 1 - sa;
  return [clamp01(sr * dr + dr * inv), clamp01(sg * dg + dg * inv), clamp01(sb * db + db * inv), clamp01(sa + da * inv)];
}

// out.rgb = src.rgb + dst.rgb·(1−src.rgb); out.a = src.a + dst.a·(1−src.a)
export function blendScreen(sr: number, sg: number, sb: number, sa: number, dr: number, dg: number, db: number, da: number): RGBA4 {
  return [clamp01(sr + dr * (1 - sr)), clamp01(sg + dg * (1 - sg)), clamp01(sb + db * (1 - sb)), clamp01(sa + da * (1 - sa))];
}

// out = dst·(1−src.a) — RGB AND alpha (pixi GL erase).
export function blendErase(_sr: number, _sg: number, _sb: number, sa: number, dr: number, dg: number, db: number, da: number): RGBA4 {
  const inv = 1 - sa;
  return [clamp01(dr * inv), clamp01(dg * inv), clamp01(db * inv), clamp01(da * inv)];
}

export type BlendFn = (
  sr: number,
  sg: number,
  sb: number,
  sa: number,
  dr: number,
  dg: number,
  db: number,
  da: number,
) => RGBA4;

const BLEND_FNS: Record<BlendMode, BlendFn> = {
  normal: blendNormal,
  add: blendAdd,
  multiply: blendMultiply,
  screen: blendScreen,
  erase: blendErase,
};

export function blendFn(mode: BlendMode): BlendFn {
  return BLEND_FNS[mode];
}
