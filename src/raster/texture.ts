// Texture preparation for the CPU rasterizer (MCP_M1_PLAN fact 1 & 5):
//   - builtin refs  → @particlr/runtime/textures generateBuiltinTexture
//   - "user:<name>" → doc.textures[<name>] data URL → our zero-dep PNG decoder
// then PREMULTIPLIED ONCE into a Float32 buffer in byte/255 space (NO gamma
// conversion — pixi uploads RGBA8Unorm and premultiplies on upload; fact 1).
// Flipbook cell-rect math lives here too (exact cell rects, no inset — fact 1).
//
// Mirrors the pixi adapter's texture policy (packages/runtime/src/pixi/
// renderer.ts): a missing/unknown ref falls back to the built-in soft circle
// with a warning (E10). It DIVERGES on unsupported embedded formats: the browser
// path can decode any image via createImageBitmap, but Node cannot, so a non-PNG
// embedded texture is a hard, actionable error (fact 5), not a silent fallback.
import { decodeBase64, BUILTIN_TEXTURE_IDS, type BuiltinTextureId, type Flipbook, type ParticleDoc } from "@particlr/runtime";
// Static subpath import: the built bin resolves it through the runtime's exports
// map (import condition → dist); vitest resolves it through the root config's
// "@particlr/runtime/textures" alias (added at M1 review, mirroring the
// pixi/pixi7 entries). Pure-math RGBA generators, zero pixi.
import { generateBuiltinTexture } from "@particlr/runtime/textures";
import { decodePng } from "../png/decode.js";
import { RenderError } from "./errors.js";

// Same shape the validator/adapter accept (base64 image data URL); capture group
// 1 is the MIME subtype. Kept local — @particlr/runtime exports decodeBase64 but
// not IMAGE_DATA_URL_RE.
const IMAGE_DATA_URL_RE = /^data:image\/([a-z0-9.+-]+);base64,/i;

/** Cap on the raw base64 payload of an embedded texture (R-7), checked BEFORE
 * decoding so a hostile doc can't spend the heap on the base64 → bytes step.
 * 8 Mchars ≈ 6 MB of PNG — two orders of magnitude past the largest bundled
 * preset (blast-anim, 29 KB total) and ample for a 4096² sheet. */
const MAX_TEXTURE_BASE64 = 8 * 1024 * 1024;

export interface PreparedTexture {
  width: number;
  height: number;
  /** PREMULTIPLIED RGBA in [0,1], row-major, length width*height*4. */
  pmx: Float32Array;
}

export interface ResolvedTexture {
  tex: PreparedTexture;
  /** Non-fatal issue (E10-style fallback) surfaced to the caller, else undefined. */
  warning?: string;
}

/** Premultiply straight RGBA8 into a Float32 buffer in byte/255 space (fact 1). */
function premultiply(pixels: Uint8Array, width: number, height: number): PreparedTexture {
  const n = width * height;
  const pmx = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const a = pixels[i * 4 + 3]! / 255;
    pmx[i * 4] = (pixels[i * 4]! / 255) * a;
    pmx[i * 4 + 1] = (pixels[i * 4 + 1]! / 255) * a;
    pmx[i * 4 + 2] = (pixels[i * 4 + 2]! / 255) * a;
    pmx[i * 4 + 3] = a;
  }
  return { width, height, pmx };
}

const builtinCache = new Map<BuiltinTextureId, PreparedTexture>();

function builtin(id: BuiltinTextureId): PreparedTexture {
  let t = builtinCache.get(id);
  if (t === undefined) {
    const d = generateBuiltinTexture(id);
    t = premultiply(d.pixels, d.width, d.height);
    builtinCache.set(id, t);
  }
  return t;
}

const isBuiltin = (ref: string): ref is BuiltinTextureId =>
  (BUILTIN_TEXTURE_IDS as readonly string[]).includes(ref);

/**
 * Resolve a layer's texture ref to a premultiplied CPU texture. Built-ins and
 * embedded PNGs decode here; a missing/unknown ref falls back to the soft circle
 * with a warning; a non-PNG or corrupt embedded texture throws RenderError.
 */
export function prepareTexture(ref: string, doc: ParticleDoc): ResolvedTexture {
  if (isBuiltin(ref)) return { tex: builtin(ref) };

  if (ref.startsWith("user:")) {
    const name = ref.slice(5);
    const dataUrl = doc.textures?.[name];
    if (dataUrl === undefined) {
      return { tex: builtin("circle-soft"), warning: `Texture "${ref}" is missing; using the built-in soft circle.` };
    }
    const m = IMAGE_DATA_URL_RE.exec(dataUrl);
    if (m === null) {
      throw new RenderError(`Texture "${ref}" is not a base64 image data URL and cannot be decoded.`);
    }
    const subtype = m[1]!.toLowerCase();
    if (subtype !== "png") {
      throw new RenderError(
        `embedded ${subtype} textures aren't supported by the CPU renderer; use a builtin or PNG`,
      );
    }
    const payload = dataUrl.slice(m[0].length);
    if (payload.length > MAX_TEXTURE_BASE64) {
      throw new RenderError(
        `Texture "${ref}" carries ${payload.length} base64 chars; embedded textures are capped at ${MAX_TEXTURE_BASE64} ` +
          `(~${Math.round(MAX_TEXTURE_BASE64 / (1024 * 1024) * 0.75)}MB of PNG). Downscale the image.`,
      );
    }
    const bytes = decodeBase64(payload);
    if (bytes === null) throw new RenderError(`Texture "${ref}" has malformed base64 data.`);
    let decoded;
    try {
      decoded = decodePng(bytes);
    } catch (e) {
      throw new RenderError(`Texture "${ref}" failed to decode: ${e instanceof Error ? e.message : String(e)}`);
    }
    return { tex: premultiply(decoded.pixels, decoded.width, decoded.height) };
  }

  return { tex: builtin("circle-soft"), warning: `Unknown texture "${ref}"; using the built-in soft circle.` };
}

/**
 * Decode a code layer's baked sheet (schemaVersion 15, a PNG data URL) to a
 * premultiplied CPU texture, or null when it cannot be decoded (not a base64 PNG
 * data URL, over the payload cap, malformed base64, or a PNG the decoder
 * rejects). The caller warns and hides the layer, as the runtime adapters do.
 */
export function prepareBakedSheet(dataUrl: string): PreparedTexture | null {
  const m = IMAGE_DATA_URL_RE.exec(dataUrl);
  if (m === null || m[1]!.toLowerCase() !== "png") return null;
  const payload = dataUrl.slice(m[0].length);
  if (payload.length > MAX_TEXTURE_BASE64) return null;
  const bytes = decodeBase64(payload);
  if (bytes === null) return null;
  try {
    const decoded = decodePng(bytes);
    return premultiply(decoded.pixels, decoded.width, decoded.height);
  } catch {
    return null;
  }
}

export interface CellRect {
  cx: number;
  cy: number;
  cw: number;
  ch: number;
}

/**
 * The sheet sub-rectangle for a flipbook frame index, or the whole texture when
 * the layer is single-frame. Row-major, top-left origin (frame i → col i%cols,
 * row i/cols) — the SAME slicing core's flipbookFrame indexes and the pixi
 * adapter's sliceFlipbook uses (packages/runtime/src/pixi/renderer.ts P4.1).
 * Exact cell rects, no inset (fact 1).
 */
export function cellRect(tex: PreparedTexture, fb: Flipbook | null, frame: number): CellRect {
  if (fb !== null && fb.cols * fb.rows > 1) {
    const cw = tex.width / fb.cols;
    const ch = tex.height / fb.rows;
    const col = frame % fb.cols;
    const row = Math.floor(frame / fb.cols) % fb.rows;
    return { cx: col * cw, cy: row * ch, cw, ch };
  }
  return { cx: 0, cy: 0, cw: tex.width, ch: tex.height };
}

/** Inverse of the rendered cell width — `scaleX = size · invFrameWidth` makes a
 * particle `size` px on screen regardless of sheet layout (fact 1, pixi P4.1). */
export function invFrameWidth(tex: PreparedTexture, fb: Flipbook | null): number {
  if (fb !== null && fb.cols * fb.rows > 1) return fb.cols / tex.width;
  return 1 / tex.width;
}
