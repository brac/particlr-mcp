import { describe, it, expect } from "vitest";
import { MAX_DT } from "@particlr/runtime";
import { handleSimulate } from "../src/tools/simulate.js";
import { readPresetText } from "../src/assets.js";

const loopingDoc = readPresetText("explosion"); // looping: true
const oneShotDoc = readPresetText("dust-puff"); // looping: false, duration 0.7

type SimOut = {
  layers: { name: string; capacity: number; peakLive: number; peakUtilization: number; overBudget: boolean; samples: { t: number; count: number }[] }[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number } | null;
  completed: boolean;
  completionTime: number | null;
  statehash: string;
  echo: { seed: number; dt: number; steps: number };
  warnings: string[];
};

const sim = (args: Parameters<typeof handleSimulate>[0]): SimOut => handleSimulate(args).structuredContent as unknown as SimOut;

describe("simulate_effect", () => {
  it("is deterministic: same seed twice ⇒ identical structuredContent", () => {
    const a = sim({ doc: loopingDoc, seed: 42, duration: 2 });
    const b = sim({ doc: loopingDoc, seed: 42, duration: 2 });
    expect(a).toEqual(b);
    expect(a.statehash).toMatch(/^[0-9a-f]{8}$/);
  });

  it("different seed ⇒ different statehash", () => {
    const a = sim({ doc: loopingDoc, seed: 1, duration: 2 });
    const b = sim({ doc: loopingDoc, seed: 2, duration: 2 });
    expect(a.statehash).not.toBe(b.statehash);
  });

  it("a one-shot preset reports completed:true with a plausible completionTime", () => {
    const out = sim({ doc: oneShotDoc, duration: 6 });
    expect(out.completed).toBe(true);
    expect(out.completionTime).not.toBeNull();
    expect(out.completionTime!).toBeGreaterThan(0);
    expect(out.completionTime!).toBeLessThan(6);
  });

  it("a looping preset reports completed:false and null completionTime", () => {
    const out = sim({ doc: loopingDoc, duration: 3 });
    expect(out.completed).toBe(false);
    expect(out.completionTime).toBeNull();
  });

  it("peak live never exceeds capacity for any layer", () => {
    const out = sim({ doc: loopingDoc, duration: 3 });
    expect(out.layers.length).toBeGreaterThan(0);
    for (const l of out.layers) {
      expect(l.peakLive).toBeLessThanOrEqual(l.capacity);
      expect(l.peakUtilization).toBeLessThanOrEqual(1);
    }
  });

  it("clamps dt to MAX_DT and caps duration at 60, echoed back", () => {
    const out = sim({ doc: loopingDoc, dt: 5, duration: 600 });
    expect(out.echo.dt).toBe(MAX_DT);
    // duration capped at 60, steps = round(60 / MAX_DT).
    expect(out.echo.steps).toBe(Math.round(60 / MAX_DT));
  });

  it("returns validate-shaped errors for an invalid doc", () => {
    const res = handleSimulate({ doc: "{not json" });
    expect(res.isError).toBe(true);
    const out = res.structuredContent as Record<string, unknown>;
    expect(out.ok).toBe(false);
    expect((out.errors as unknown[]).length).toBeGreaterThan(0);
  });
});
