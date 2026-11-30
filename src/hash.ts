// FNV-1a 32-bit hash over an Effect's PUBLIC simulation state only — the exact
// columns a renderer reads, nothing private. Ported verbatim from the vantage
// adapter arc (vantage/test/particlr/hash.ts), where it was proven deterministic
// cross-process. Deterministic across processes: float bytes go through a shared
// little-endian DataView (never toString, a locale/format determinism trap).
// Same seed + same dt sequence => identical hex8.
import type { Effect } from "@particlr/runtime";

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

// The public per-particle pool columns (all readonly Float32Array on the pool).
const COLUMNS = [
  "x",
  "y",
  "velX",
  "velY",
  "age",
  "lifetime",
  "sizeInit",
  "rotation",
  "angVel",
] as const;

// One shared 8-byte view; large enough for a float64 (time) or a float32/int32.
const scratch = new DataView(new ArrayBuffer(8));

function foldBytes(h: number, byteLen: number): number {
  for (let b = 0; b < byteLen; b++) {
    h ^= scratch.getUint8(b);
    h = Math.imul(h, FNV_PRIME);
  }
  return h >>> 0;
}

function foldF64(h: number, v: number): number {
  scratch.setFloat64(0, v, true);
  return foldBytes(h, 8);
}

function foldF32(h: number, v: number): number {
  scratch.setFloat32(0, v, true);
  return foldBytes(h, 4);
}

function foldI32(h: number, v: number): number {
  scratch.setInt32(0, v, true);
  return foldBytes(h, 4);
}

/** Hex8 FNV-1a over `effect.time` + each layer's live prefix of the pool columns. */
export function hashEffect(effect: Effect): string {
  let h = FNV_OFFSET;
  h = foldF64(h, effect.time);
  for (const layer of effect.layers) {
    if (layer.kind === "code") continue; // code layers (v14) hold no particles
    const count = layer.count;
    h = foldI32(h, count);
    const pool = layer.pool;
    for (const col of COLUMNS) {
      const arr = pool[col];
      for (let i = 0; i < count; i++) {
        h = foldF32(h, arr[i] as number);
      }
    }
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
