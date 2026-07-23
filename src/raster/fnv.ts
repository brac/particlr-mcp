// FNV-1a 32-bit over a byte buffer → hex8. The same hash the M0 statehash uses,
// applied here to (a) the straight-RGBA8 framebuffer for the golden pixel gate
// and the .rgba diagnostics, and (b) the UTF-8 of the render-input descriptor
// for `renderHash`. Byte-exact and portable — no float formatting.
const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export function fnv1aBytes(bytes: Uint8Array): string {
  let h = FNV_OFFSET;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]!;
    h = Math.imul(h, FNV_PRIME);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function fnv1aString(s: string): string {
  return fnv1aBytes(new TextEncoder().encode(s));
}
