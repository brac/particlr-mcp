// createServer — the McpServer factory (unit-testable without a transport).
// Registers nine tools (the six read-only feedback tools + the three M2.5 session-
// handle tools open/patch/get_effect) and the three resources. The read-only tools
// (readOnlyHint: true, openWorldHint: false) compute over their inputs and the
// shipped corpus; the handle tools mutate in-process session state only.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { handleValidate, validateInputShape, validateOutputShape } from "./tools/validate.js";
import { handleSimulate, simulateInputShape, simulateOutputShape } from "./tools/simulate.js";
import {
  handleOpenEffect,
  handlePatchEffect,
  handleGetEffect,
  openEffectInputShape,
  openEffectOutputShape,
  patchEffectInputShape,
  patchEffectOutputShape,
  getEffectInputShape,
  getEffectOutputShape,
} from "./tools/handles.js";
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
// open_effect / patch_effect mutate in-process session state (the handle store)
// only — not read-only, but non-destructive and touching no external world.
const SESSION_WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

// Pinned to package.json version by test/version.test.ts — bump both together.
export const MCP_VERSION = "0.4.0";

export function createServer(): McpServer {
  const server = new McpServer({ name: "particlr-mcp", version: MCP_VERSION });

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
        "Same seed + dt sequence => identical output. Code layers hold no particles and are skipped. " +
        "Validates first; an invalid doc returns validate-shaped errors.",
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
        "is NOT rasterized (a dissolve doc still renders its sprites). Code layers draw from their editor-baked frames " +
        "(`baked`); you cannot bake (layer code never runs here), so a code layer without `baked` is skipped with a " +
        "warning. Deterministic: frames snap to the same 1/60 trajectory as " +
        "simulate_effect. Returns image block(s) + a renderHash, the snapped times, the viewport, and the grid. " +
        "An invalid doc returns validate-shaped errors.",
      inputSchema: renderInputShape,
      outputSchema: renderOutputShape,
      annotations: READ_ONLY,
    },
    async (args) => handleRender(args),
  );

  server.registerTool(
    "open_effect",
    {
      title: "Open Effect",
      description:
        "Validate a .prt document and store it under a session handle so you can iterate without resending the text. " +
        "Returns the handle + validate fields (ok, schemaVersion, warnings, errors); pass the handle to " +
        "patch_effect / validate_effect / simulate_effect / render_effect. " +
        "Handles live only for this session (server process); they do not survive a reconnect. Capped at 64 per session.",
      inputSchema: openEffectInputShape,
      outputSchema: openEffectOutputShape,
      annotations: SESSION_WRITE,
    },
    async (args) => handleOpenEffect(args),
  );

  server.registerTool(
    "patch_effect",
    {
      title: "Patch Effect",
      description:
        "Apply a small list of RFC 6902 ops (replace/add/remove) to a stored effect, then re-validate. " +
        "Iterate by sending only the diff, not the whole document. Any failure — bad path/index or a post-patch " +
        "validation error — rolls back: the stored doc is left unchanged and the failing op index is named. " +
        "Handles live only for this session (server process); they do not survive a reconnect.",
      inputSchema: patchEffectInputShape,
      outputSchema: patchEffectOutputShape,
      annotations: SESSION_WRITE,
    },
    async (args) => handlePatchEffect(args),
  );

  server.registerTool(
    "get_effect",
    {
      title: "Get Effect",
      description:
        "Fetch the canonical stored .prt text for a handle — use this for final delivery/export after iterating. " +
        "Handles live only for this session (server process); they do not survive a reconnect.",
      inputSchema: getEffectInputShape,
      outputSchema: getEffectOutputShape,
      annotations: READ_ONLY,
    },
    async (args) => handleGetEffect(args),
  );

  registerResources(server);
  return server;
}
