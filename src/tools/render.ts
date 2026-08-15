// render_effect — CPU-rasterize a .prt effect to PNG frame(s) or one contact
// sheet (MCP_M1_PLAN fact 7). Validates first (an invalid doc returns the exact
// validate-shaped isError); on success returns image content block(s) plus
// structuredContent carrying the render-input hash, the step-snapped times, the
// viewport used, and the grid layout. Trails ARE rasterized (M2); dissolve is not
// — a dissolve-bearing doc still renders its sprites.
import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { parseDocOrError } from "./validate.js";
import { resolveDocArg } from "./handles.js";
import {
  renderEffect,
  DEFAULT_SIZE,
  MAX_EDGE,
  DEFAULT_FRAMES,
  MAX_FRAMES,
  MAX_FPS,
  MAX_DURATION,
} from "../raster/render.js";
import { encodePng } from "../png/encode.js";
import { RenderError } from "../raster/errors.js";

export const renderInputShape = {
  doc: z.string().optional().describe("The .prt document as a JSON string."),
  handle: z
    .string()
    .optional()
    .describe("A handle from open_effect — use instead of doc to avoid resending the document."),
  seed: z.number().int().optional().describe("Override the doc's authored seed. Default: the doc's seed."),
  times: z
    .array(z.number().nonnegative().max(MAX_DURATION))
    .max(MAX_FRAMES)
    .optional()
    .describe(
      `Explicit render times in seconds (snapped to 1/60 boundaries). Max ${MAX_FRAMES} entries, each <= ${MAX_DURATION}s. Overrides frames/fps.`,
    ),
  frames: z
    .number()
    .int()
    .positive()
    .max(MAX_FRAMES)
    .optional()
    .describe(`Number of evenly-spaced frames over [0, completion||duration]. Default ${DEFAULT_FRAMES}; max ${MAX_FRAMES}.`),
  fps: z
    .number()
    .positive()
    .max(MAX_FPS)
    .optional()
    .describe(`Frames at 0, 1/fps, 2/fps … up to the range end (max ${MAX_FPS}). Overrides \`frames\`.`),
  overrunSeconds: z
    .number()
    .positive()
    .max(10)
    .optional()
    .describe(
      "Render past the loop seam: extends the frames/fps time range to duration + overrunSeconds. " +
        "Looping docs only; ignored (with a warning) otherwise. Explicit `times` already accept any time.",
    ),
  width: z.number().int().positive().optional().describe(`Frame width in px. Default ${DEFAULT_SIZE}; cap ${MAX_EDGE} longest edge.`),
  height: z.number().int().positive().optional().describe(`Frame height in px. Default ${DEFAULT_SIZE}; cap ${MAX_EDGE} longest edge.`),
  background: z
    .string()
    .optional()
    .describe('Background: "checker" (default), "transparent", or a hex color (#rgb / #rrggbb / #rrggbbaa).'),
  viewport: z
    .object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() })
    .optional()
    .describe("Explicit world-space viewport. Auto-framed from a bounds scan (+12% margin) when omitted."),
  supersample: z
    .union([z.literal(2), z.literal(4)])
    .optional()
    .describe("Anti-alias by rendering at 2x/4x then downsampling. Default off (crisp, byte-golden)."),
  layout: z
    .enum(["sheet", "separate"])
    .optional()
    .describe('"sheet" (default): one contact-sheet PNG. "separate": one PNG per frame (same caps).'),
} as const;

export const renderOutputShape = {
  layout: z.enum(["sheet", "separate"]),
  imageCount: z.number().int(),
  frameWidth: z.number().int(),
  frameHeight: z.number().int(),
  snappedTimes: z.array(z.number()).describe("The actual step-snapped render times (seconds)."),
  viewport: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
  grid: z.object({ cols: z.number().int(), rows: z.number().int() }).nullable().describe("Contact-sheet grid; null in separate mode."),
  renderHash: z
    .string()
    .describe("hex8 over normalizedDoc + seed + snapped times + size + viewport + bg — distinct from the sim statehash."),
  completionTime: z.number().nullable(),
  warnings: z.array(z.string()),
} as const;

function errorResult(message: string): CallToolResult {
  const payload = { ok: false, errors: [{ path: "", message }] };
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    isError: true,
  };
}

export function handleRender(args: {
  doc?: string;
  handle?: string;
  seed?: number;
  times?: number[];
  frames?: number;
  fps?: number;
  overrunSeconds?: number;
  width?: number;
  height?: number;
  background?: string;
  viewport?: { x: number; y: number; width: number; height: number };
  supersample?: 2 | 4;
  layout?: "sheet" | "separate";
}): CallToolResult {
  const resolved = resolveDocArg(args);
  if (!resolved.ok) return resolved.result;
  const parsed = parseDocOrError(resolved.docText);
  if (!parsed.ok) return parsed.result; // invalid doc -> validate-shaped isError

  let result;
  try {
    result = renderEffect(parsed.doc, {
      seed: args.seed,
      times: args.times,
      frames: args.frames,
      fps: args.fps,
      overrunSeconds: args.overrunSeconds,
      width: args.width,
      height: args.height,
      background: args.background,
      viewport: args.viewport,
      supersample: args.supersample,
      layout: args.layout,
    });
  } catch (e) {
    if (e instanceof RenderError) return errorResult(e.message);
    throw e;
  }

  const imageBlocks = result.images.map((img) => ({
    type: "image" as const,
    data: Buffer.from(encodePng(img.rgba, img.width, img.height)).toString("base64"),
    mimeType: "image/png",
  }));

  const structured = {
    layout: result.layout,
    imageCount: result.images.length,
    frameWidth: result.frameWidth,
    frameHeight: result.frameHeight,
    snappedTimes: result.snappedTimes,
    viewport: result.viewport,
    grid: result.grid,
    renderHash: result.renderHash,
    completionTime: result.completionTime,
    warnings: result.warnings,
  };

  return {
    content: [...imageBlocks, { type: "text", text: JSON.stringify(structured, null, 2) }],
    structuredContent: structured,
  };
}
