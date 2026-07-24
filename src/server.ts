// createServer — the McpServer factory (unit-testable without a transport).
// Registers the five M0 tools and the two resources. All M0 tools are read-only
// (readOnlyHint: true, openWorldHint: false) — they compute over their inputs
// and the shipped corpus, touching no external world.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { handleValidate, validateInputShape, validateOutputShape } from "./tools/validate.js";
import { handleSimulate, simulateInputShape, simulateOutputShape } from "./tools/simulate.js";
import {
  handleListPresets,
  handleGetPreset,
  listPresetsInputShape,
  listPresetsOutputShape,
  getPresetInputShape,
  getPresetOutputShape,
} from "./tools/presets.js";
import { handleGetReference, getReferenceInputShape, getReferenceOutputShape } from "./tools/reference.js";
import { handleRender, renderInputShape, renderOutputShape } from "./tools/render.js";
import { registerResources } from "./resources.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export function createServer(): McpServer {
  const server = new McpServer({ name: "particlr-mcp", version: "0.0.0" });

  server.registerTool(
    "validate_effect",
    {
      title: "Validate Effect",
      description:
        "Validate a .prt document (JSON string) against the real parse -> migrate -> validate pipeline. " +
        "Returns ok + the canonical normalized doc + schemaVersion (and the pre-migration version), " +
        "or structured, path-anchored errors worded for you to fix.",
      inputSchema: validateInputShape,
      outputSchema: validateOutputShape,
      annotations: READ_ONLY,
    },
    async (args) => handleValidate(args),
  );

  server.registerTool(
    "simulate_effect",
    {
      title: "Simulate Effect",
      description:
        "Deterministically step a .prt effect in Node (no rendering) and report per-layer live counts over time, " +
        "peak vs capacity, spatial bounds, completion, and a statehash plus the exact {seed, dt, steps} to reproduce it. " +
        "Same seed + dt sequence => identical output. Validates first; an invalid doc returns validate-shaped errors.",
      inputSchema: simulateInputShape,
      outputSchema: simulateOutputShape,
      annotations: READ_ONLY,
    },
    async (args) => handleSimulate(args),
  );

  server.registerTool(
    "list_presets",
    {
      title: "List Presets",
      description: "List the shipped .prt presets (name, layer count, schemaVersion) — the few-shot authoring corpus.",
      inputSchema: listPresetsInputShape,
      outputSchema: listPresetsOutputShape,
      annotations: READ_ONLY,
    },
    async () => handleListPresets(),
  );

  server.registerTool(
    "get_preset",
    {
      title: "Get Preset",
      description:
        "Fetch one shipped preset by name (stem): its raw .prt text plus a parsed summary. " +
        "Unknown name returns an error listing the valid names.",
      inputSchema: getPresetInputShape,
      outputSchema: getPresetOutputShape,
      annotations: READ_ONLY,
    },
    async (args) => handleGetPreset(args),
  );

  server.registerTool(
    "get_reference",
    {
      title: "Get Reference",
      description:
        'Fetch reference material inline: topic "format-spec" (the .prt format spec, markdown) or ' +
        '"schema" (the JSON Schema for a .prt document).',
      inputSchema: getReferenceInputShape,
      outputSchema: getReferenceOutputShape,
      annotations: READ_ONLY,
    },
    async (args) => handleGetReference(args),
  );

  server.registerTool(
    "render_effect",
    {
      title: "Render Effect",
      description:
        "CPU-rasterize a .prt effect to PNG image(s): by default one contact-sheet PNG of 16 frames evenly spaced over " +
        "[0, completion||duration], auto-framed. All builtin + embedded-PNG textures, all five blend modes, flipbook, " +
        "stretch/velocity-align/flip, per-particle + connect-ribbon TRAILS, and layer draw order are rendered; DISSOLVE " +
        "is NOT rasterized (a dissolve doc still renders its sprites). Deterministic: frames snap to the same 1/60 trajectory as " +
        "simulate_effect. Returns image block(s) + a renderHash, the snapped times, the viewport, and the grid. " +
        "An invalid doc returns validate-shaped errors.",
      inputSchema: renderInputShape,
      outputSchema: renderOutputShape,
      annotations: READ_ONLY,
    },
    async (args) => handleRender(args),
  );

  registerResources(server);
  return server;
}
