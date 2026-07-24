// handles.ts — an in-process document store + the three session-handle tools
// (open_effect / patch_effect / get_effect) that let an agent iterate on a doc
// WITHOUT resending its full text every call (MCP_M2.5_PLAN §1, dogfood friction
// #1). The store is a module-level Map, canonical `serializeParticle()` text keyed
// by handle "fx-1", "fx-2", … . It lives for the SERVER PROCESS only — one stdio
// process == one client session (fact 4) — and is documented as dying with the
// process; there is deliberately NO file-backed persistence.
//
// resolveDocArg() is the shared seam the existing tools (validate/simulate/render)
// use to accept EITHER an inline `doc` OR a `handle`. Server CPU re-parses the
// stored doc on every handle call; that is cheap — agent tokens were the cost.
import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { parseDocOrError, structuredResult } from "./validate.js";
import { applyPatch, PatchError, type PatchOp } from "../patch.js";

const MAX_HANDLES = 64;
const MAX_OPS = 64;

// handle -> canonical serializeParticle() text. Module-level: dies with the process.
const store = new Map<string, string>();
let counter = 0;

/** Currently-live handle ids, for actionable error messages. */
function liveHandles(): string[] {
  return [...store.keys()];
}

/** A validate-shaped isError naming the bad handle and listing the live ones. */
function unknownHandleError(handle: string): CallToolResult {
  const live = liveHandles();
  return structuredResult(
    {
      ok: false,
      schemaVersion: null,
      migratedFrom: null,
      warnings: [],
      errors: [
        {
          path: "handle",
          message:
            `Unknown handle "${handle}". Live handles: ${live.length ? live.join(", ") : "(none)"}. ` +
            `Handles live only for this server session (they do not survive a reconnect); create one with open_effect.`,
        },
      ],
      normalizedDoc: null,
    },
    true,
  );
}

/**
 * Resolve a tool's document argument to raw text. Callers pass exactly one of
 * `doc` (inline JSON) or `handle` (from open_effect). Returns the text on success
 * or a ready-to-return isError (both-provided, neither-provided, or unknown handle).
 */
export function resolveDocArg(args: {
  doc?: string;
  handle?: string;
}): { ok: true; docText: string } | { ok: false; result: CallToolResult } {
  const hasDoc = args.doc !== undefined;
  const hasHandle = args.handle !== undefined;
  if (hasDoc && hasHandle) {
    return {
      ok: false,
      result: structuredResult(
        {
          ok: false,
          schemaVersion: null,
          migratedFrom: null,
          warnings: [],
          errors: [{ path: "", message: `Provide either "doc" or "handle", not both.` }],
          normalizedDoc: null,
        },
        true,
      ),
    };
  }
  if (!hasDoc && !hasHandle) {
    return {
      ok: false,
      result: structuredResult(
        {
          ok: false,
          schemaVersion: null,
          migratedFrom: null,
          warnings: [],
          errors: [{ path: "", message: `Provide "doc" (the .prt JSON string) or "handle" (from open_effect).` }],
          normalizedDoc: null,
        },
        true,
      ),
    };
  }
  if (hasHandle) {
    const docText = store.get(args.handle!);
    if (docText === undefined) return { ok: false, result: unknownHandleError(args.handle!) };
    return { ok: true, docText };
  }
  return { ok: true, docText: args.doc! };
}

const issue = z.object({ path: z.string(), message: z.string() });

// ── open_effect ────────────────────────────────────────────────────────────
export const openEffectInputShape = {
  doc: z.string().describe("The .prt document as a JSON string. Validated and stored under a fresh handle."),
} as const;

export const openEffectOutputShape = {
  handle: z
    .string()
    .nullable()
    .describe('A session handle ("fx-1", …) to pass as `handle` to patch/validate/simulate/render; null on failure.'),
  ok: z.boolean(),
  schemaVersion: z.number().nullable(),
  migratedFrom: z.number().nullable().describe("The doc's ORIGINAL schemaVersion if it was migrated up, else null."),
  warnings: z.array(issue),
  errors: z.array(issue),
} as const;

/** Validate a .prt and, on success, store its canonical form under a new handle.
 * Returns validate-shaped fields + the handle (no normalizedDoc echo — that is
 * get_effect's job; the point is shrinking the per-iteration payload). */
export function handleOpenEffect({ doc }: { doc: string }): CallToolResult {
  if (store.size >= MAX_HANDLES) {
    return structuredResult(
      {
        handle: null,
        ok: false,
        schemaVersion: null,
        migratedFrom: null,
        warnings: [],
        errors: [
          {
            path: "",
            message:
              `Handle limit (${MAX_HANDLES}) reached. Handles are per-session and not freed; ` +
              `reconnect to reset the session, or keep iterating on an existing handle.`,
          },
        ],
      },
      true,
    );
  }
  const parsed = parseDocOrError(doc);
  if (!parsed.ok) return parsed.result; // validate-shaped isError; nothing stored
  const handle = `fx-${++counter}`;
  store.set(handle, parsed.output.normalizedDoc!); // canonical serializeParticle() text
  const { ok, schemaVersion, migratedFrom, warnings, errors } = parsed.output;
  return structuredResult({ handle, ok, schemaVersion, migratedFrom, warnings, errors });
}

// ── patch_effect ───────────────────────────────────────────────────────────
const patchOp = z.object({
  op: z.enum(["replace", "add", "remove"]).describe("RFC 6902 op."),
  path: z
    .string()
    .describe('JSON Pointer, e.g. "/layers/0/emission/maxParticles" or "/layers/-" to append to an array.'),
  value: z.unknown().optional().describe("Required for replace/add; omit for remove."),
});

export const patchEffectInputShape = {
  handle: z.string().describe("A handle from open_effect."),
  ops: z
    .array(patchOp)
    .max(MAX_OPS)
    .describe(
      `Restricted RFC 6902 ops (replace/add/remove) applied IN ORDER (max ${MAX_OPS}). ` +
        `Any failure — bad path, bad index, or a post-patch validation error — rolls back: the stored doc is unchanged.`,
    ),
} as const;

// Same shape as open_effect (fact §1). Errors skip output validation, so the
// patch-apply / validation error variants are free to use the validate shape.
export const patchEffectOutputShape = openEffectOutputShape;

/** Apply ops to a fresh copy of the stored doc, re-validate, and only then commit
 * the new canonical text. On ANY failure the stored doc is untouched (rollback). */
export function handlePatchEffect({ handle, ops }: { handle: string; ops: PatchOp[] }): CallToolResult {
  const current = store.get(handle);
  if (current === undefined) return unknownHandleError(handle);

  let patched: unknown;
  try {
    patched = applyPatch(JSON.parse(current), ops);
  } catch (e) {
    if (e instanceof PatchError) {
      return structuredResult(
        {
          handle,
          ok: false,
          schemaVersion: null,
          migratedFrom: null,
          warnings: [],
          errors: [{ path: `ops/${e.opIndex}`, message: e.message }],
        },
        true,
      );
    }
    throw e;
  }

  const parsed = parseDocOrError(JSON.stringify(patched));
  if (!parsed.ok) return parsed.result; // validate-shaped isError; stored doc unchanged
  store.set(handle, parsed.output.normalizedDoc!); // commit the new canonical form
  const { ok, schemaVersion, migratedFrom, warnings, errors } = parsed.output;
  return structuredResult({ handle, ok, schemaVersion, migratedFrom, warnings, errors });
}

// ── get_effect ─────────────────────────────────────────────────────────────
export const getEffectInputShape = {
  handle: z.string().describe("A handle from open_effect."),
} as const;

export const getEffectOutputShape = {
  handle: z.string(),
  doc: z.string().describe("The canonical stored .prt text — for final delivery/export."),
} as const;

/** Return the canonical stored doc for a handle (unknown handle -> isError). */
export function handleGetEffect({ handle }: { handle: string }): CallToolResult {
  const doc = store.get(handle);
  if (doc === undefined) return unknownHandleError(handle);
  return structuredResult({ handle, doc });
}
