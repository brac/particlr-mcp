// get_reference — reference material as a MODEL-invocable tool (FLAG-2 twin of
// the resources). Autonomous agents often never see attached resources, so the
// same bytes ship as a tool too. The topic enum grows "authoring-guide" in M2.
import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { readFormatSpec, readParticleSchema, readAuthoringGuide } from "../assets.js";

const TOPICS = ["format-spec", "schema", "authoring-guide"] as const;

export const getReferenceInputShape = {
  topic: z
    .enum(TOPICS)
    .describe(
      '"format-spec" = the .prt format spec (markdown); "schema" = the JSON Schema for a .prt document; ' +
        '"authoring-guide" = how to author a .prt that LOOKS good (units, blend/layer/curve/trail recipes, common mistakes).',
    ),
} as const;

export const getReferenceOutputShape = {
  topic: z.enum(TOPICS),
  format: z.enum(["markdown", "json"]),
  text: z.string(),
} as const;

export function handleGetReference({ topic }: { topic: (typeof TOPICS)[number] }): CallToolResult {
  const text =
    topic === "format-spec" ? readFormatSpec() : topic === "authoring-guide" ? readAuthoringGuide() : readParticleSchema();
  const format = topic === "schema" ? "json" : "markdown";
  // Return the doc text as the primary content block (agents read this directly)
  // plus structuredContent for programmatic access.
  return {
    content: [{ type: "text", text }],
    structuredContent: { topic, format, text },
  };
}
