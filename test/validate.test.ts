import { describe, it, expect } from "vitest";
import { parseParticle, serializeParticle } from "@particlr/runtime";
import { handleValidate } from "../src/tools/validate.js";
import { readPresetText } from "../src/assets.js";

// A real preset is our current-version fixture; the assets locator resolves to
// the repo presets/ tree when running unbuilt under vitest.
const currentDoc = readPresetText("dust-puff");

function structured(res: ReturnType<typeof handleValidate>): Record<string, unknown> {
  return res.structuredContent as Record<string, unknown>;
}

describe("validate_effect", () => {
  it("accepts a current-version doc: ok, schemaVersion 14, no migration", () => {
    const res = handleValidate({ doc: currentDoc });
    expect(res.isError).toBeUndefined();
    const out = structured(res);
    expect(out.ok).toBe(true);
    expect(out.schemaVersion).toBe(14);
    expect(out.migratedFrom).toBeNull();
    expect(out.errors).toEqual([]);
    expect(typeof out.normalizedDoc).toBe("string");
  });

  it("normalizedDoc round-trips: parse(serialize) is clean and serialization is idempotent", () => {
    const out = structured(handleValidate({ doc: currentDoc }));
    const normalized = out.normalizedDoc as string;
    const reparsed = parseParticle(normalized);
    expect(reparsed.ok).toBe(true);
    // Canonical output is a fixed point of serialize∘parse.
    expect(serializeParticle(reparsed.doc!)).toBe(normalized);
  });

  it("migrates an old-schemaVersion doc and reports migratedFrom", () => {
    // A complete doc tagged with an OLD version: the migration runner walks
    // v4 -> v12 (additive migrations preserve every present field), so this
    // exercises the multi-step migration path and migratedFrom reporting.
    const old = JSON.parse(currentDoc);
    old.schemaVersion = 4;
    const out = structured(handleValidate({ doc: JSON.stringify(old) }));
    expect(out.ok).toBe(true);
    expect(out.schemaVersion).toBe(14);
    expect(out.migratedFrom).toBe(4);
  });

  it("reports invalid JSON as an actionable error at the root", () => {
    const res = handleValidate({ doc: "{not json" });
    expect(res.isError).toBe(true);
    const out = structured(res);
    expect(out.ok).toBe(false);
    expect(out.normalizedDoc).toBeNull();
    const errors = out.errors as { path: string; message: string }[];
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]!.path).toBe("");
    expect(errors[0]!.message).toMatch(/not valid JSON/i);
  });

  it("reports a schema (type) violation with a path", () => {
    const bad = JSON.parse(currentDoc);
    bad.duration = "not a number"; // wrong type
    const res = handleValidate({ doc: JSON.stringify(bad) });
    expect(res.isError).toBe(true);
    const errors = structured(res).errors as { path: string; message: string }[];
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.path.includes("duration"))).toBe(true);
    for (const e of errors) {
      expect(typeof e.path).toBe("string");
      expect(e.message.length).toBeGreaterThan(0);
    }
  });

  it("reports a semantic violation (duration below the floor) with a path", () => {
    const bad = JSON.parse(currentDoc);
    bad.duration = 0.001; // below the 0.05s floor — a value-range (semantic) error
    const res = handleValidate({ doc: JSON.stringify(bad) });
    expect(res.isError).toBe(true);
    const out = structured(res);
    expect(out.ok).toBe(false);
    const errors = out.errors as { path: string; message: string }[];
    expect(errors.some((e) => e.path.includes("duration"))).toBe(true);
  });
});
