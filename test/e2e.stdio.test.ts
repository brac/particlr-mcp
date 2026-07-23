// THE SEAM GATE. Spawns the BUILT bin (a separate process) via the SDK's own
// Client + StdioClientTransport and exercises the entrypoint seam end to end:
// tool listing, every tool (happy + one error path), both resources, and
// cross-process determinism (kill the server, spawn a fresh one, identical
// statehash). The built bin resolves @particlr/runtime to its dist across the
// process boundary — vitest's source alias does NOT cross it — so both packages
// must be built first (beforeAll does that).
import { describe, it, expect, beforeAll } from "vitest";
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, "..", "..", ".."); // packages/mcp/test -> repo root
const binPath = resolve(testDir, "..", "dist", "index.js");
const explosionText = readFileSync(resolve(repoRoot, "presets", "explosion.prt"), "utf8");

async function connect(): Promise<Client> {
  const transport = new StdioClientTransport({ command: process.execPath, args: [binPath] });
  const client = new Client({ name: "e2e-client", version: "0.0.0" });
  await client.connect(transport);
  return client;
}

beforeAll(() => {
  // Build @particlr/runtime only if its dist is missing (tsc is fast, but the
  // runtime build is heavier); always rebuild the mcp bin so the e2e runs the
  // current source.
  if (!existsSync(resolve(repoRoot, "packages", "runtime", "dist", "index.js"))) {
    execSync("npm run build -w @particlr/runtime", { cwd: repoRoot, stdio: "inherit" });
  }
  execSync("npm run build -w @particlr/mcp", { cwd: repoRoot, stdio: "inherit" });
}, 180_000);

describe("stdio e2e (built bin over the SDK client)", () => {
  it("lists exactly the five M0 tools", async () => {
    const client = await connect();
    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name).sort();
      expect(names).toEqual(["get_preset", "get_reference", "list_presets", "simulate_effect", "validate_effect"]);
    } finally {
      await client.close();
    }
  });

  it("calls every tool (happy + error path) and reads both resources", async () => {
    const client = await connect();
    try {
      // validate — happy + error
      const vOk = await client.callTool({ name: "validate_effect", arguments: { doc: explosionText } });
      expect((vOk.structuredContent as { ok: boolean }).ok).toBe(true);
      const vErr = await client.callTool({ name: "validate_effect", arguments: { doc: "{not json" } });
      expect(vErr.isError).toBe(true);

      // simulate — happy + error
      const sOk = await client.callTool({ name: "simulate_effect", arguments: { doc: explosionText, seed: 7, duration: 1 } });
      expect((sOk.structuredContent as { statehash: string }).statehash).toMatch(/^[0-9a-f]{8}$/);
      const sErr = await client.callTool({ name: "simulate_effect", arguments: { doc: "{}" } });
      expect(sErr.isError).toBe(true);

      // list_presets — happy
      const lp = await client.callTool({ name: "list_presets", arguments: {} });
      expect((lp.structuredContent as { presets: unknown[] }).presets.length).toBe(57);

      // get_preset — happy + error
      const gp = await client.callTool({ name: "get_preset", arguments: { name: "explosion" } });
      expect((gp.structuredContent as { name: string }).name).toBe("explosion");
      const gpErr = await client.callTool({ name: "get_preset", arguments: { name: "nope" } });
      expect(gpErr.isError).toBe(true);

      // get_reference — happy (format-spec + schema); invalid topic is rejected
      const grSpec = await client.callTool({ name: "get_reference", arguments: { topic: "format-spec" } });
      expect((grSpec.structuredContent as { text: string }).text).toContain("FORMAT_SPEC");
      const grSchema = await client.callTool({ name: "get_reference", arguments: { topic: "schema" } });
      expect((grSchema.structuredContent as { text: string }).text).toContain("schemaVersion");
      // An out-of-enum topic is rejected by the SDK's input validation as an
      // error result (not a thrown promise).
      const grErr = await client.callTool({ name: "get_reference", arguments: { topic: "bogus" } });
      expect(grErr.isError).toBe(true);

      // resources — both
      const { resources } = await client.listResources();
      const uris = resources.map((r) => r.uri).sort();
      expect(uris).toEqual(["particlr://docs/format-spec", "particlr://schema/particle"]);
      const specRes = await client.readResource({ uri: "particlr://docs/format-spec" });
      expect((specRes.contents[0] as { text: string }).text).toContain("FORMAT_SPEC");
      const schemaRes = await client.readResource({ uri: "particlr://schema/particle" });
      expect((schemaRes.contents[0] as { text: string }).text).toContain("schemaVersion");
    } finally {
      await client.close();
    }
  });

  it("is deterministic across a fresh process: same simulate call ⇒ identical statehash", async () => {
    const args = { name: "simulate_effect", arguments: { doc: explosionText, seed: 99, duration: 2 } };

    const c1 = await connect();
    let hash1: string;
    try {
      const r1 = await c1.callTool(args);
      hash1 = (r1.structuredContent as { statehash: string }).statehash;
    } finally {
      await c1.close(); // kills the first server process
    }

    const c2 = await connect();
    let hash2: string;
    try {
      const r2 = await c2.callTool(args);
      hash2 = (r2.structuredContent as { statehash: string }).statehash;
    } finally {
      await c2.close();
    }

    expect(hash1).toMatch(/^[0-9a-f]{8}$/);
    expect(hash2).toBe(hash1);
  });
});
