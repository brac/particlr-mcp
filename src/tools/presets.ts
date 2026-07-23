// list_presets / get_preset — the 57 shipped .prt presets as the agent's
// few-shot corpus. list gives a cheap index; get returns the full document text
// plus a parsed summary. Both parse through the real pipeline, so a preset that
// failed to parse would surface here (they double as fixtures).
import { z } from "zod";
import { parseParticle } from "@particlr/runtime";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { listPresetNames, readPresetText } from "../assets.js";
import { structuredResult } from "./validate.js";

export const listPresetsInputShape = {} as const;

const presetEntry = z.object({
  name: z.string().describe("Filename stem, e.g. \"explosion\"."),
  layerCount: z.number().int(),
  schemaVersion: z.number().int(),
});

export const listPresetsOutputShape = {
  presets: z.array(presetEntry),
} as const;

export function handleListPresets(): CallToolResult {
  const names = listPresetNames();
  const presets = names.map((name) => {
    const parsed = parseParticle(readPresetText(name));
    // Presets are generated fixtures and always parse; guard defensively.
    const doc = parsed.ok ? parsed.doc : null;
    return {
      name,
      layerCount: doc ? doc.layers.length : 0,
      schemaVersion: doc ? doc.schemaVersion : 0,
    };
  });
  return structuredResult({ presets });
}

export const getPresetInputShape = {
  name: z.string().describe("The preset filename stem (see list_presets), e.g. \"explosion\"."),
} as const;

export const getPresetOutputShape = {
  name: z.string(),
  doc: z.string().describe("The preset's raw .prt JSON text."),
  summary: z.object({
    layerCount: z.number().int(),
    schemaVersion: z.number().int(),
    duration: z.number(),
    looping: z.boolean(),
    meta: z.object({ name: z.string(), notes: z.string() }).nullable(),
  }),
} as const;

export function handleGetPreset({ name }: { name: string }): CallToolResult {
  const valid = listPresetNames();
  if (!valid.includes(name)) {
    return structuredResult(
      {
        error: `Unknown preset "${name}". Valid names: ${valid.join(", ")}.`,
      },
      true,
    );
  }
  const doc = readPresetText(name);
  const parsed = parseParticle(doc);
  if (!parsed.ok || parsed.doc === null) {
    // A shipped preset failing to parse is a fixture defect, not agent-actionable.
    return structuredResult(
      { error: `Preset "${name}" failed to parse: ${parsed.errors.map((e) => e.message).join("; ")}` },
      true,
    );
  }
  const d = parsed.doc;
  return structuredResult({
    name,
    doc,
    summary: {
      layerCount: d.layers.length,
      schemaVersion: d.schemaVersion,
      duration: d.duration,
      looping: d.looping,
      meta: d.meta ? { name: d.meta.name, notes: d.meta.notes } : null,
    },
  });
}
