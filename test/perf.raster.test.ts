// Perf gate (MCP_M1_PLAN item 9 / arc-plan bar): a 64-frame contact sheet of an
// explosion-class preset must render in ≤ 2000 ms on Ben's machine — agents
// iterate, and slow renders kill the loop. On failure: stop and report the
// number; never negotiate.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { parseParticle } from "@particlr/runtime";
import { renderEffect } from "../src/raster/render.js";

const testDir = dirname(fileURLToPath(import.meta.url));
const presetsDir = resolve(testDir, "..", "assets", "presets");

describe("raster perf", () => {
  it("renders a 64-frame contact sheet of explosion in <= 2000 ms", () => {
    const text = readFileSync(resolve(presetsDir, "explosion.prt"), "utf8");
    const doc = parseParticle(JSON.parse(text)).doc!;
    // Warm once (JIT + texture cache) so the measured run reflects steady state.
    renderEffect(doc, { frames: 64, layout: "sheet" });
    const t0 = performance.now();
    const r = renderEffect(doc, { frames: 64, layout: "sheet" });
    const ms = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.error(`[mcp-M1 perf] sheet64=${ms.toFixed(1)}ms`);
    expect(r.images.length).toBe(1);
    expect(r.snappedTimes.length).toBe(64);
    expect(ms).toBeLessThanOrEqual(2000);
  });

  it("renders a 16-frame comet (perParticle trail) contact sheet in <= 2000 ms", () => {
    // The trail pass adds a full triangle-fill workload per frame; a 16-frame sheet
    // of a 120-cap trailing head is the M2 perf bar (agents iterate on trails too).
    const text = readFileSync(resolve(testDir, "fixtures", "comet.prt"), "utf8");
    const doc = parseParticle(JSON.parse(text)).doc!;
    renderEffect(doc, { frames: 16, layout: "sheet" });
    const t0 = performance.now();
    const r = renderEffect(doc, { frames: 16, layout: "sheet" });
    const ms = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.error(`[mcp-M2 perf] comet-sheet16=${ms.toFixed(1)}ms`);
    expect(r.images.length).toBe(1);
    expect(r.snappedTimes.length).toBe(16);
    expect(ms).toBeLessThanOrEqual(2000);
  });
});
