#!/usr/bin/env node
// particlr-mcp bin entry: create the server, connect it over stdio.
//
// stdout is the MCP protocol channel — NOTHING may write to it except the
// transport. All diagnostics go to stderr.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

async function main(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("particlr-mcp: stdio server ready");
}

main().catch((err) => {
  console.error("particlr-mcp: fatal:", err);
  process.exit(1);
});
