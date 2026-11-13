// Runtime asset locator (MCP_M0_PLAN fact 5). Resolution is import.meta.url-
// relative (NEVER cwd-relative) with a two-step scheme keyed on where THIS
// module runs from:
//
//   - Built bin  (dist/assets.js, dirname basename === "dist"): assets were
//     copied next to the compiled JS by copy-assets.mjs. dist/assets is
//     AUTHORITATIVE — there is deliberately NO repo-tree fallback, so a missing
//     dist/assets surfaces immediately (the mandatory negative proof: delete
//     dist/assets -> the built bin's preset/reference calls MUST fail; a repo
//     fallback here would silently mask the deletion and is therefore wrong).
//   - Source run (src/assets.ts, dirname basename === "src"): vitest runs the
//     TypeScript unbuilt, so read straight from the package's committed
//     assets/ (presets/, FORMAT_SPEC.md), synced from the monorepo root by
//     scripts/sync-assets.mjs. Nothing reads above the package, so the package
//     also runs when mirrored to its own repo.
//
// particle.schema.json is not copied — it ships in @particlr/runtime and is
// resolved through node's own resolver (createRequire), which requires the
// runtime to be built (its exports map points "./particle.schema.json" at dist).
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { basename, dirname, resolve } from "node:path";

const moduleDir = dirname(fileURLToPath(import.meta.url));
const inDist = basename(moduleDir) === "dist";

// packages/mcp/src -> packages/mcp. Only used for the source-run branch.
const pkgDir = resolve(moduleDir, "..");

/** Directory holding the .prt preset corpus. */
export const PRESETS_DIR = inDist
  ? resolve(moduleDir, "assets", "presets")
  : resolve(pkgDir, "assets", "presets");

/** Absolute path to FORMAT_SPEC.md. */
export const FORMAT_SPEC_PATH = inDist
  ? resolve(moduleDir, "assets", "FORMAT_SPEC.md")
  : resolve(pkgDir, "assets", "FORMAT_SPEC.md");

// AUTHORING_GUIDE.md is authored IN this package (src/assets/) — unlike
// FORMAT_SPEC.md which lives in repo docs/. It sits at `<moduleDir>/assets/` in
// BOTH modes: src/assets/ when run unbuilt (vitest) and dist/assets/ once
// copy-assets.mjs mirrors it — so one path covers both.
export const AUTHORING_GUIDE_PATH = resolve(moduleDir, "assets", "AUTHORING_GUIDE.md");

/** List preset filename stems (sorted), e.g. "explosion". Throws if the assets
 * directory is absent — the negative-proof surface for the dist case. */
export function listPresetNames(): string[] {
  return readdirSync(PRESETS_DIR)
    .filter((f) => f.endsWith(".prt"))
    .map((f) => f.slice(0, -".prt".length))
    .sort();
}

/** Read a preset's raw text by stem. Throws (ENOENT) for an unknown name — the
 * caller turns that into an actionable isError listing valid names. */
export function readPresetText(name: string): string {
  return readFileSync(resolve(PRESETS_DIR, `${name}.prt`), "utf8");
}

/** Read FORMAT_SPEC.md. Throws if the assets dir is absent (dist negative proof). */
export function readFormatSpec(): string {
  return readFileSync(FORMAT_SPEC_PATH, "utf8");
}

/** Read AUTHORING_GUIDE.md (this package's own reference doc). Throws if the
 * assets dir is absent (the same dist negative-proof surface as the presets). */
export function readAuthoringGuide(): string {
  return readFileSync(AUTHORING_GUIDE_PATH, "utf8");
}

// Resolve particle.schema.json through the runtime package's exports map. Node's
// resolver (not vitest's source alias) is used deliberately: the schema is a
// runtime-owned asset, identical bytes whether we run from src or dist.
const require = createRequire(import.meta.url);

/** Read the runtime's particle.schema.json as text. Requires @particlr/runtime
 * to be built (its exports map points the subpath at dist). */
export function readParticleSchema(): string {
  const schemaPath = require.resolve("@particlr/runtime/particle.schema.json");
  return readFileSync(schemaPath, "utf8");
}
