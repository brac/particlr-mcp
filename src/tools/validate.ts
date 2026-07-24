// validate_effect — run the REAL parse -> migrate -> validate pipeline over a
// .prt JSON string and report ok + normalized doc, or structured actionable
// errors. Also exposes parseDocOrError() so simulate_effect validates first with
// identical error shapes.
import { z } from "zod";
import { parseParticle, serializeParticle, type ParticleDoc } from "@particlr/runtime";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { resolveDocArg } from "./handles.js";

// Raw ZodRawShape (NOT z.object) — the SDK 1.29 idiom (MCP_M0_PLAN fact 2).
// `doc` OR `handle` (M2.5): pass a handle from open_effect to validate the stored
// doc without resending its text.
export const validateInputShape = {
  doc: z.string().optional().describe("The .prt document as a JSON string."),
  handle: z
    .string()
    .optional()
    .describe("A handle from open_effect — use instead of doc to avoid resending the document."),
} as const;

const issue = z.object({
  path: z.string().describe("JSON path to the offending field (empty for the document root)."),
  message: z.string().describe("What is wrong and, where possible, what to change."),
});

export const validateOutputShape = {
  ok: z.boolean(),
  schemaVersion: z.number().nullable().describe("The doc's schemaVersion after migration; null when parsing failed."),
  migratedFrom: z
    .number()
    .nullable()
    .describe("The doc's ORIGINAL schemaVersion if it was migrated up, else null."),
  warnings: z.array(issue),
  errors: z.array(issue),
  normalizedDoc: z
    .string()
    .nullable()
    .describe("Canonical serializeParticle() output on success (agents iterate on this); null on failure."),
} as const;

type ValidateOutput = {
  ok: boolean;
  schemaVersion: number | null;
  migratedFrom: number | null;
  warnings: { path: string; message: string }[];
  errors: { path: string; message: string }[];
  normalizedDoc: string | null;
};

/** Build a CallToolResult from a structured payload: structuredContent PLUS a
 * text block mirroring it (spec SHOULD), isError toggled for agent-actionable
 * failures. */
export function structuredResult(payload: ValidateOutput | Record<string, unknown>, isError = false): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload as Record<string, unknown>,
    ...(isError ? { isError: true } : {}),
  };
}

/**
 * Parse + validate a .prt string. On success returns the parsed doc plus the
 * fields validate_effect reports; on failure returns a ready-to-return
 * CallToolResult carrying the validate-shaped error (so simulate_effect can
 * bail with the exact same shape).
 */
export function parseDocOrError(
  docText: string,
): { ok: true; doc: ParticleDoc; output: ValidateOutput } | { ok: false; result: CallToolResult } {
  let raw: unknown;
  try {
    raw = JSON.parse(docText);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      result: structuredResult(
        {
          ok: false,
          schemaVersion: null,
          migratedFrom: null,
          warnings: [],
          errors: [{ path: "", message: `Document is not valid JSON: ${msg}. Fix the JSON syntax and retry.` }],
          normalizedDoc: null,
        },
        true,
      ),
    };
  }

  const originalVersion =
    typeof (raw as { schemaVersion?: unknown } | null)?.schemaVersion === "number"
      ? (raw as { schemaVersion: number }).schemaVersion
      : null;

  const parsed = parseParticle(raw as object);
  if (!parsed.ok || parsed.doc === null) {
    return {
      ok: false,
      result: structuredResult(
        {
          ok: false,
          schemaVersion: null,
          migratedFrom: null,
          warnings: parsed.warnings.map((w) => ({ path: w.path, message: w.message })),
          errors: parsed.errors.map((e) => ({ path: e.path, message: e.message })),
          normalizedDoc: null,
        },
        true,
      ),
    };
  }

  const doc = parsed.doc;
  const migratedFrom = originalVersion !== null && originalVersion !== doc.schemaVersion ? originalVersion : null;
  const output: ValidateOutput = {
    ok: true,
    schemaVersion: doc.schemaVersion,
    migratedFrom,
    warnings: parsed.warnings.map((w) => ({ path: w.path, message: w.message })),
    errors: [],
    normalizedDoc: serializeParticle(doc),
  };
  return { ok: true, doc, output };
}

export function handleValidate(args: { doc?: string; handle?: string }): CallToolResult {
  const resolved = resolveDocArg(args);
  if (!resolved.ok) return resolved.result;
  const parsed = parseDocOrError(resolved.docText);
  if (!parsed.ok) return parsed.result;
  return structuredResult(parsed.output);
}
