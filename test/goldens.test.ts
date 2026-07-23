// THE BYTE GATE (MCP_M1_PLAN fact 4 / stop conditions). Goldens compare the RAW
// RGBA framebuffer via pixel hashes — NEVER PNG bytes (deflate drifts across Node
// majors; the framebuffer depends only on float math, byte-identical Win/Linux
// at a pinned Node major). A fixed seed ⇒ a hash equal to the committed golden;
// regenerating the matrix twice in-process ⇒ identical hashes.
//
// REGEN: set REGEN_GOLDENS=1 to (re)write raster-hashes.json and the two .rgba
// diagnostics. Regen is a DELIBERATE act, reviewed like any golden change — a
// silent hash drift here is a compositing-math regression, which is exactly what
// the mandatory negative proof (perturb a blend factor → matrix goes red)
// demonstrates the gate catches.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { renderEffect } from "../src/raster/render.js";
import { fnv1aBytes } from "../src/raster/fnv.js";
import { buildFixtures, singleSprite } from "./fixtures/rasterFixtures.js";

const testDir = dirname(fileURLToPath(import.meta.url));
const goldenDir = resolve(testDir, "goldens");
const hashesPath = resolve(goldenDir, "raster-hashes.json");
const regen = process.env.REGEN_GOLDENS === "1";

/** Render a fixture to its single frame's straight-RGBA8 and hash it. */
function fixtureHash(doc: Parameters<typeof renderEffect>[0], opts: Parameters<typeof renderEffect>[1]): string {
  const r = renderEffect(doc, opts);
  return fnv1aBytes(r.frames[0]!.rgba);
}

describe("raster goldens (RGBA pixel-hash byte gate)", () => {
  const fixtures = buildFixtures();

  if (regen) {
    it("regenerates the golden matrix (REGEN_GOLDENS=1)", () => {
      mkdirSync(goldenDir, { recursive: true });
      const hashes: Record<string, string> = {};
      for (const f of fixtures) hashes[f.name] = fixtureHash(f.doc, f.opts);
      writeFileSync(hashesPath, JSON.stringify(hashes, null, 2) + "\n");

      // Two 64×64 raw .rgba files, committed whole for diagnosability.
      const diagCircle = renderEffect(singleSprite(() => {}), { width: 64, height: 64, layout: "separate", times: [0.1] });
      writeFileSync(resolve(goldenDir, "diag-circle-soft-64.rgba"), diagCircle.frames[0]!.rgba);
      const diagAdd = renderEffect(
        singleSprite((l) => {
          l.blend = "add";
        }),
        { width: 64, height: 64, layout: "separate", times: [0.1], background: "#606060" },
      );
      writeFileSync(resolve(goldenDir, "diag-blend-add-64.rgba"), diagAdd.frames[0]!.rgba);
      expect(Object.keys(hashes).length).toBe(fixtures.length);
    });
    return;
  }

  it("has a committed golden file", () => {
    expect(existsSync(hashesPath), "raster-hashes.json missing — run with REGEN_GOLDENS=1").toBe(true);
  });

  const committed: Record<string, string> = existsSync(hashesPath)
    ? (JSON.parse(readFileSync(hashesPath, "utf8")) as Record<string, string>)
    : {};

  for (const f of fixtures) {
    it(`matches golden: ${f.name}`, () => {
      const got = fixtureHash(f.doc, f.opts);
      expect(got, `golden mismatch for ${f.name}`).toBe(committed[f.name]);
    });
  }

  it("is stable across a second in-process regeneration", () => {
    for (const f of fixtures) {
      const a = fixtureHash(f.doc, f.opts);
      const b = fixtureHash(f.doc, f.opts);
      expect(b).toBe(a);
    }
  });

  it("matches the committed 64×64 .rgba diagnostics byte-for-byte", () => {
    const circlePath = resolve(goldenDir, "diag-circle-soft-64.rgba");
    const addPath = resolve(goldenDir, "diag-blend-add-64.rgba");
    expect(existsSync(circlePath) && existsSync(addPath)).toBe(true);
    const circle = renderEffect(singleSprite(() => {}), { width: 64, height: 64, layout: "separate", times: [0.1] });
    expect(Buffer.from(circle.frames[0]!.rgba).equals(readFileSync(circlePath))).toBe(true);
    const add = renderEffect(
      singleSprite((l) => {
        l.blend = "add";
      }),
      { width: 64, height: 64, layout: "separate", times: [0.1], background: "#606060" },
    );
    expect(Buffer.from(add.frames[0]!.rgba).equals(readFileSync(addPath))).toBe(true);
  });
});
