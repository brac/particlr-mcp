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
import { codeFingerprint, isCodeLayer, type ParticleDoc } from "@particlr/runtime";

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
  // Emitter-only presets are copied byte for byte. A preset with code layers is
  // baked by the sync (code preset pack M4): it must equal the root once `baked`
  // is removed from each code layer (a parsed comparison), and every enabled
  // code layer must carry `baked` whose fingerprint matches its source, so a
  // stale bake (source edited, sync not re-run) fails here. Deflate bytes never
  // enter a comparison.
  it("synced presets match the root (byte for byte, or baked from it)", () => {
    const rootDir = resolve(repoRoot, "presets");
    const pkgPresets = resolve(pkgDir, "assets", "presets");
    const rootNames = prtNames(rootDir);
    const pkgNames = prtNames(pkgPresets);
    expect(pkgNames, `preset list differs from presets/; ${syncHint}`).toEqual(rootNames);
    for (const name of rootNames) {
      const rootBytes = readFileSync(resolve(rootDir, name));
      const pkgBytes = readFileSync(resolve(pkgPresets, name));
      const root = JSON.parse(rootBytes.toString("utf8")) as ParticleDoc;
      if (!root.layers.some(isCodeLayer)) {
        expect(rootBytes.equals(pkgBytes), `assets/presets/${name} differs from presets/${name}; ${syncHint}`).toBe(true);
        continue;
      }
      const synced = JSON.parse(pkgBytes.toString("utf8")) as ParticleDoc;
      const stripped = {
        ...synced,
        layers: synced.layers.map((l) => {
          if (!isCodeLayer(l)) return l;
          const { baked: _baked, ...bare } = l;
          return bare;
        }),
      };
      const rootBare = {
        ...root,
        layers: root.layers.map((l) => {
          if (!isCodeLayer(l)) return l;
          const { baked: _baked, ...bare } = l;
          return bare;
        }),
      };
      expect(stripped, `assets/presets/${name} (baked removed) differs from presets/${name}; ${syncHint}`).toEqual(rootBare);
      for (const l of synced.layers) {
        if (!isCodeLayer(l) || !l.enabled) continue;
        expect(l.baked, `assets/presets/${name} / ${l.name}: code layer has no baked frames; ${syncHint}`).toBeDefined();
        expect(
          l.baked!.fingerprint,
          `assets/presets/${name} / ${l.name}: baked frames are stale (fingerprint differs from the source); ${syncHint}`,
        ).toBe(codeFingerprint(l.source));
      }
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
