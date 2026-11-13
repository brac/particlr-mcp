// Every bundled preset must render through the CPU path. A preset that embeds a
// texture the decoder cannot read (e.g. gray+alpha) would otherwise only fail
// when an agent calls render_effect on it.
import { describe, it, expect } from "vitest";
import { parseParticle } from "@particlr/runtime";
import { listPresetNames, readPresetText } from "../src/assets.js";
import { renderEffect } from "../src/raster/render.js";

describe("bundled presets render on the CPU path", () => {
  for (const name of listPresetNames()) {
    it(name, () => {
      const parsed = parseParticle(JSON.parse(readPresetText(name)));
      expect(parsed.doc, `${name} must parse`).toBeTruthy();
      const r = renderEffect(parsed.doc!, { frames: 1, width: 64, height: 64 });
      expect(r.images.length).toBeGreaterThan(0);
    });
  }
});
