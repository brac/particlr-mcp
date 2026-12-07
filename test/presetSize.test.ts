// Per-preset size line (code preset pack, spec open question 4). An agent reads
// a preset whole through get_preset, so no single bundled preset may exceed
// 100 KB of raw file bytes. The line is on the raw text, not gzip: get_preset
// returns the text itself, and scripts/sync-assets.mjs prints each baked
// preset's raw size (Buffer.byteLength / 1024) for the same check. The synced
// copies in assets/presets carry the baked code-layer frames, so they are the
// larger of the two and the ones that matter most; the root presets/ sources are
// checked too while in the monorepo. Levers when a preset goes over:
// presets/_pack/AUTHORING.md.
import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

/** The most raw bytes one bundled .prt may hold (100 KB, 1 KB = 1024 bytes). */
const MAX_PRESET_BYTES = 100 * 1024;

const testDir = dirname(fileURLToPath(import.meta.url));
const pkgDir = resolve(testDir, "..");
const syncedDir = resolve(pkgDir, "assets/presets");
// Only the monorepo has a parent tree; in the split mirror this path does not exist.
const rootDir = resolve(pkgDir, "../../presets");

function sizes(dir: string): { name: string; bytes: number }[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".prt"))
    .sort()
    .map((name) => ({ name, bytes: statSync(resolve(dir, name)).size }));
}

function check(label: string, dir: string): void {
  const all = sizes(dir);
  expect(all.length, `${label}: no .prt files found in ${dir}`).toBeGreaterThan(0);
  const largest = all.reduce((a, b) => (b.bytes > a.bytes ? b : a));
  console.log(
    `${label}: ${all.length} presets, largest ${largest.name} at ${(largest.bytes / 1024).toFixed(1)} KB ` +
      `(limit ${(MAX_PRESET_BYTES / 1024).toFixed(0)} KB)`,
  );
  const over = all.filter((p) => p.bytes > MAX_PRESET_BYTES);
  expect(
    over.map((p) => `${p.name} ${(p.bytes / 1024).toFixed(1)} KB`),
    `${label}: presets over the ${MAX_PRESET_BYTES} byte line; see presets/_pack/AUTHORING.md for the levers`,
  ).toEqual([]);
}

describe("per-preset size line", () => {
  it("every synced preset in assets/presets is within the line", () => {
    check("assets/presets", syncedDir);
  });

  it.skipIf(!existsSync(rootDir))("every root preset in presets/ is within the line (monorepo only)", () => {
    check("presets", rootDir);
  });
});
