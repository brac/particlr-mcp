// Sync the monorepo's preset corpus and format spec into this package:
//   - <repo>/presets/*.prt      -> packages/mcp/assets/presets/*.prt
//   - <repo>/docs/FORMAT_SPEC.md -> packages/mcp/assets/FORMAT_SPEC.md
//
// packages/mcp is mirrored to a standalone public repo (git subtree split), where
// the repo root does not exist, so the package carries committed copies of both.
// Run this after changing presets/ or docs/FORMAT_SPEC.md; test/standalone.test.ts
// fails on drift. Presets removed at the root are removed here too.
//
// Outside the monorepo (no root presets/) there is nothing to sync from: print
// one line and exit 0. This script is the only code in the package allowed to
// reach above the package directory.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(pkgDir, "../..");
const presetsSrc = resolve(repoRoot, "presets");
const specSrc = resolve(repoRoot, "docs", "FORMAT_SPEC.md");

if (!existsSync(presetsSrc)) {
  console.error("sync-assets: no monorepo presets/ found; assets/ is used as committed.");
  process.exit(0);
}

const assetsDir = resolve(pkgDir, "assets");
const presetsDest = resolve(assetsDir, "presets");
mkdirSync(presetsDest, { recursive: true });

const prts = readdirSync(presetsSrc).filter((f) => f.endsWith(".prt"));
const keep = new Set(prts);
let removed = 0;
for (const f of readdirSync(presetsDest)) {
  if (f.endsWith(".prt") && !keep.has(f)) {
    rmSync(resolve(presetsDest, f));
    removed++;
  }
}
for (const f of prts) copyFileSync(resolve(presetsSrc, f), resolve(presetsDest, f));
copyFileSync(specSrc, resolve(assetsDir, "FORMAT_SPEC.md"));

console.error(
  `sync-assets: ${prts.length} presets + FORMAT_SPEC.md -> packages/mcp/assets/` +
    (removed > 0 ? ` (removed ${removed} stale)` : ""),
);
