import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { MCP_VERSION } from "../src/server.js";

// The publish coupling: package.json version, the server's advertised version,
// and the MCP registry metadata (server.json name + versions, package.json
// mcpName) must all move together. This test is why a lone bump fails loudly.
const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(resolve(pkgDir, "package.json"), "utf8"));
const serverJson = JSON.parse(readFileSync(resolve(pkgDir, "server.json"), "utf8"));

describe("version + registry metadata coupling", () => {
  it("MCP_VERSION matches package.json version", () => {
    expect(MCP_VERSION).toBe(pkg.version);
  });

  it("server.json versions match package.json", () => {
    expect(serverJson.version).toBe(pkg.version);
    expect(serverJson.packages).toHaveLength(1);
    expect(serverJson.packages[0].version).toBe(pkg.version);
    expect(serverJson.packages[0].identifier).toBe(pkg.name);
  });

  it("package.json and server.json point at the public source mirror", () => {
    expect(pkg.repository).toEqual({ type: "git", url: "git+https://github.com/brac/particlr-mcp.git" });
    expect(pkg.bugs).toEqual({ url: "https://github.com/brac/particlr-mcp/issues" });
    expect(serverJson.repository).toEqual({ url: "https://github.com/brac/particlr-mcp", source: "github" });
  });

  it("server.json name matches package.json mcpName (registry ownership validation)", () => {
    expect(pkg.mcpName).toBeDefined();
    expect(serverJson.name).toBe(pkg.mcpName);
  });
});
