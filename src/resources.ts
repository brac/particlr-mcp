// Static resources — the HUMAN-attachment channel (a user attaches these to a
// chat), same bytes as the get_reference tool twin (an autonomous agent may
// never see resources, so both exist; MCP_PLAN M0-round research update).
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readFormatSpec, readParticleSchema, readAuthoringGuide } from "./assets.js";

export function registerResources(server: McpServer): void {
  server.registerResource(
    "authoring-guide",
    "particlr://docs/authoring-guide",
    {
      title: "AUTHORING_GUIDE",
      description: "How to author a .prt effect that looks good: units, blend/layer/curve/trail recipes, common mistakes (markdown).",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "text/markdown", text: readAuthoringGuide() }],
    }),
  );

  server.registerResource(
    "format-spec",
    "particlr://docs/format-spec",
    {
      title: "FORMAT_SPEC",
      description: "The .prt document format specification (markdown).",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "text/markdown", text: readFormatSpec() }],
    }),
  );

  server.registerResource(
    "particle-schema",
    "particlr://schema/particle",
    {
      title: "particle.schema.json",
      description: "JSON Schema for a .prt document (the runtime's committed schema).",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: readParticleSchema() }],
    }),
  );
}
