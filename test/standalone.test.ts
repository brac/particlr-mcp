// Standalone guard. packages/mcp is mirrored to its own public repo with
// `git subtree split --prefix=packages/mcp`, so it must build and test with
// nothing above the package directory. Presets and FORMAT_SPEC.md are synced
// into packages/mcp/assets/ by scripts/sync-assets.mjs; these tests keep the
// synced copies honest while in the monorepo, and keep code from reaching
// back up out of the package in either setting.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const testDir = dirname(fileURLToPath(import.meta.url));
const pkgDir = resolve(testDir, "..");
// Only the monorepo has a parent tree; in the split repo these paths do not exist.
const repoRoot = resolve(pkgDir, "../..");
const inMonorepo = existsSync(resolve(repoRoot, "presets"));
const syncHint = "run: node packages/mcp/scripts/sync-assets.mjs";

function prtNames(dir: string): string[] {
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".prt"))
        .sort()
    : [];
}

describe.skipIf(!inMonorepo)("synced assets (monorepo only)", () => {
  it("synced presets match the root byte for byte", () => {
    const rootDir = resolve(repoRoot, "presets");
    const pkgPresets = resolve(pkgDir, "assets", "presets");
    const rootNames = prtNames(rootDir);
    const pkgNames = prtNames(pkgPresets);
    expect(pkgNames, `preset list differs from presets/; ${syncHint}`).toEqual(rootNames);
    for (const name of rootNames) {
      const same = readFileSync(resolve(rootDir, name)).equals(readFileSync(resolve(pkgPresets, name)));
      expect(same, `assets/presets/${name} differs from presets/${name}; ${syncHint}`).toBe(true);
    }
  });

  it("synced FORMAT_SPEC.md matches docs/FORMAT_SPEC.md", () => {
    const pkgSpec = resolve(pkgDir, "assets", "FORMAT_SPEC.md");
    expect(existsSync(pkgSpec), `assets/FORMAT_SPEC.md is missing; ${syncHint}`).toBe(true);
    const same = readFileSync(resolve(repoRoot, "docs", "FORMAT_SPEC.md")).equals(readFileSync(pkgSpec));
    expect(same, `assets/FORMAT_SPEC.md differs from docs/FORMAT_SPEC.md; ${syncHint}`).toBe(true);
  });

  it("tsconfig.base.json compilerOptions equal the runtime's copy", () => {
    const read = (p: string) => JSON.parse(readFileSync(p, "utf8")) as { compilerOptions: unknown };
    const ours = read(resolve(pkgDir, "tsconfig.base.json"));
    const runtime = read(resolve(repoRoot, "packages", "runtime", "tsconfig.base.json"));
    expect(ours.compilerOptions).toEqual(runtime.compilerOptions);
  });
});

describe("package boundary", () => {
  it("nothing under src, scripts or test reaches above the package", () => {
    const skip = new Set(["standalone.test.ts", "sync-assets.mjs"]);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const p = join(dir, entry);
        if (statSync(p).isDirectory()) walk(p);
        else if ((entry.endsWith(".ts") || entry.endsWith(".mjs")) && !skip.has(entry)) files.push(p);
      }
    };
    for (const d of ["src", "scripts", "test"]) walk(resolve(pkgDir, d));
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.filter((f) => {
      const text = readFileSync(f, "utf8");
      return text.includes('"..", "..", ".."') || text.includes("../../..");
    });
    expect(offenders.map((f) => f.slice(pkgDir.length + 1))).toEqual([]);
  });
});
