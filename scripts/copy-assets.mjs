// Copy the runtime-independent assets the built bin reads at runtime into
// dist/assets/ (mirror of the runtime's copy-schema.mjs convention, MCP_M0_PLAN
// fact 5):
//   - assets/presets/*.prt  -> dist/assets/presets/*.prt      (the preset corpus)
//   - assets/FORMAT_SPEC.md -> dist/assets/FORMAT_SPEC.md     (the reference doc)
//   - src/assets/AUTHORING_GUIDE.md -> dist/assets/AUTHORING_GUIDE.md (M2 guide,
//     authored IN this package rather than repo docs/)
//
// assets/ holds committed copies of the monorepo's presets/ and
// docs/FORMAT_SPEC.md, kept in sync by sync-assets.mjs, so the package builds
// standalone when mirrored to its own repo.
//
// `particle.schema.json` is NOT copied — it ships in @particlr/runtime and is
// resolved at runtime via createRequire (assets.ts). Paths are module-relative
// (never cwd-relative) so the copy is correct regardless of the caller's cwd.
import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const presetsSrc = resolve(__dirname, "../assets/presets");
const specSrc = resolve(__dirname, "../assets/FORMAT_SPEC.md");
const guideSrc = resolve(__dirname, "../src/assets/AUTHORING_GUIDE.md");

const assetsDir = resolve(__dirname, "../dist/assets");
const presetsDest = resolve(assetsDir, "presets");

// Start clean so a removed preset never lingers in dist.
rmSync(assetsDir, { recursive: true, force: true });
mkdirSync(presetsDest, { recursive: true });

const prts = readdirSync(presetsSrc).filter((f) => f.endsWith(".prt"));
for (const f of prts) copyFileSync(resolve(presetsSrc, f), resolve(presetsDest, f));

copyFileSync(specSrc, resolve(assetsDir, "FORMAT_SPEC.md"));
copyFileSync(guideSrc, resolve(assetsDir, "AUTHORING_GUIDE.md"));

console.error(`copy-assets: ${prts.length} presets + FORMAT_SPEC.md + AUTHORING_GUIDE.md -> dist/assets/`);
