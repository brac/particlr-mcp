import { describe, it, expect } from "vitest";
import { parseParticle } from "@particlr/runtime";
import { handleListPresets, handleGetPreset } from "../src/tools/presets.js";
import { listPresetNames, readPresetText } from "../src/assets.js";

describe("list_presets / get_preset", () => {
  it("lists all 88 shipped presets", () => {
    const out = handleListPresets().structuredContent as { presets: { name: string; layerCount: number; schemaVersion: number }[] };
    expect(out.presets.length).toBe(88);
  });

  it("every preset parses ok (they double as fixtures)", () => {
    for (const name of listPresetNames()) {
      const parsed = parseParticle(readPresetText(name));
      expect(parsed.ok, `${name} should parse`).toBe(true);
      expect(parsed.doc!.schemaVersion).toBe(15);
      expect(parsed.doc!.layers.length).toBeGreaterThan(0);
    }
  });

  it("get_preset returns the raw doc text plus a summary", () => {
    const out = handleGetPreset({ name: "explosion" }).structuredContent as {
      name: string;
      doc: string;
      summary: { layerCount: number; schemaVersion: number; duration: number; looping: boolean };
    };
    expect(out.name).toBe("explosion");
    expect(out.doc).toContain("schemaVersion");
    expect(out.summary.schemaVersion).toBe(15);
    expect(out.summary.layerCount).toBeGreaterThan(0);
  });

  it("get_preset on an unknown name is an error listing valid names", () => {
    const res = handleGetPreset({ name: "no-such-preset" });
    expect(res.isError).toBe(true);
    const out = res.structuredContent as { error: string };
    expect(out.error).toMatch(/Unknown preset/);
    expect(out.error).toContain("explosion"); // lists valid names
  });
});
