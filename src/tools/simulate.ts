// simulate_effect — step a REAL Effect deterministically in Node and report
// stats an agent can act on: per-layer live counts over time, peak vs capacity
// (over-budget warnings), spatial bounds, completion, and a statehash + the
// exact {seed, dt, steps} used so the run is reproducible. Zero rendering — the
// cheap loop an agent runs many times. No Date / Math.random anywhere.
import { z } from "zod";
import { Effect, MAX_DT, codeLayerSkippedWarning } from "@particlr/runtime";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { parseDocOrError, structuredResult } from "./validate.js";
import { resolveDocArg } from "./handles.js";
import { hashEffect } from "../hash.js";

const DEFAULT_DURATION = 3;
const MAX_DURATION = 60;
const DEFAULT_DT = 1 / 60;
const DEFAULT_SAMPLE_INTERVAL = 0.1;
const EPS = 1e-9;
/** dt/sampleInterval floor (R-6): without it `dt: 1e-9` is ~3e9 synchronous
 * steps and a denormal `sampleInterval` pushes sample objects until OOM, both on
 * the single thread that serves every session. 1 ms is 16× finer than the
 * default 1/60s step — past the point the sim's own MAX_DT clamp is meaningful. */
const MIN_DT = 1 / 1000;
const MIN_SAMPLE_INTERVAL = 1 / 1000;
/** Emitted samples per layer (R-6). 4096 covers a full 60s run sampled every
 * frame at 60Hz (3601 samples); beyond it the interval widens (with a warning)
 * so the series still spans the run instead of the response growing unbounded. */
const MAX_SAMPLES = 4096;

export const simulateInputShape = {
  doc: z.string().optional().describe("The .prt document as a JSON string."),
  handle: z
    .string()
    .optional()
    .describe("A handle from open_effect — use instead of doc to avoid resending the document."),
  seed: z.number().int().optional().describe("Override the doc's authored seed. Default: the doc's seed."),
  duration: z
    .number()
    .positive()
    .optional()
    .describe(`Seconds to simulate. Default ${DEFAULT_DURATION}; capped at ${MAX_DURATION}.`),
  dt: z
    .number()
    .positive()
    .min(MIN_DT)
    .optional()
    .describe(`Fixed timestep. Default 1/60; clamped to [${MIN_DT}, ${MAX_DT}] (the runtime MAX_DT).`),
  sampleInterval: z
    .number()
    .positive()
    .min(MIN_SAMPLE_INTERVAL)
    .optional()
    .describe(
      `Seconds between count samples. Default ${DEFAULT_SAMPLE_INTERVAL}; floor ${MIN_SAMPLE_INTERVAL}, widened if it would emit more than ${MAX_SAMPLES} samples.`,
    ),
} as const;

const sample = z.object({ t: z.number(), count: z.number().int() });
const layerStat = z.object({
  name: z.string(),
  capacity: z.number().int(),
  peakLive: z.number().int(),
  peakUtilization: z.number().describe("peakLive / capacity, in [0,1]."),
  overBudget: z.boolean().describe("True when peakLive reached capacity — the pool clipped emission."),
  samples: z.array(sample),
});

export const simulateOutputShape = {
  layers: z.array(layerStat),
  bounds: z
    .object({ minX: z.number(), maxX: z.number(), minY: z.number(), maxY: z.number() })
    .nullable()
    .describe("Axis-aligned bounds over every live particle across the run; null if none ever spawned."),
  completed: z.boolean().describe("True if the effect reached isDone (one-shots); false for looping/unfinished."),
  completionTime: z.number().nullable().describe("Seconds at which isDone first held; null if never."),
  statehash: z.string().describe("hex8 FNV-1a over the final public sim state — reproducible per {seed, dt, steps}."),
  echo: z
    .object({ seed: z.number().int(), dt: z.number(), steps: z.number().int() })
    .describe("The exact inputs used after defaulting/clamping — replay these for an identical statehash."),
  warnings: z.array(z.string()),
} as const;

// R-6: clamp BOTH ends. A non-finite or sub-millisecond dt would otherwise mean
// up to ~3e9 synchronous steps on the thread that serves every open session.
const clampDt = (dt: number): number =>
  !Number.isFinite(dt) || dt < MIN_DT ? MIN_DT : dt > MAX_DT ? MAX_DT : dt;

export function handleSimulate(args: {
  doc?: string;
  handle?: string;
  seed?: number;
  duration?: number;
  dt?: number;
  sampleInterval?: number;
}): CallToolResult {
  const resolved = resolveDocArg(args);
  if (!resolved.ok) return resolved.result;
  const parsed = parseDocOrError(resolved.docText);
  if (!parsed.ok) return parsed.result; // invalid doc -> validate-shaped error
  const doc = parsed.doc;

  const warnings: string[] = [];
  const seed = (args.seed ?? doc.seed) >>> 0;
  const duration = Math.min(args.duration ?? DEFAULT_DURATION, MAX_DURATION);
  const dt = clampDt(args.dt ?? DEFAULT_DT);
  // R-6: floor the sample interval, then widen it if the run would emit more
  // than MAX_SAMPLES per layer — the series keeps spanning the whole run instead
  // of the response growing without bound. `echo` reports the dt actually used.
  const requestedInterval = args.sampleInterval ?? DEFAULT_SAMPLE_INTERVAL;
  let sampleInterval = Number.isFinite(requestedInterval)
    ? Math.max(requestedInterval, MIN_SAMPLE_INTERVAL)
    : DEFAULT_SAMPLE_INTERVAL;
  const widestNeeded = duration / MAX_SAMPLES;
  if (sampleInterval < widestNeeded) {
    warnings.push(
      `sampleInterval ${sampleInterval}s over ${duration}s would emit more than ${MAX_SAMPLES} samples per layer; ` +
        `widened to ${widestNeeded}s. Shorten duration or raise sampleInterval for finer control.`,
    );
    sampleInterval = widestNeeded;
  }
  const steps = Math.max(1, Math.round(duration / dt));

  const fx = new Effect(doc, { seed });
  const nLayers = fx.layers.length;
  const capacity = fx.layers.map((ls) => (ls.kind === "code" ? 0 : ls.pool.capacity));
  const peakLive = new Array<number>(nLayers).fill(0);
  const samples: { t: number; count: number }[][] = fx.layers.map(() => []);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let sawParticle = false;

  const observe = (): void => {
    fx.layers.forEach((ls, i) => {
      if (ls.kind === "code") return; // code layers (v14) hold no particles
      const c = ls.count;
      if (c > peakLive[i]!) peakLive[i] = c;
      const { x, y } = ls.pool;
      for (let p = 0; p < c; p++) {
        const px = x[p] as number;
        const py = y[p] as number;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        sawParticle = true;
      }
    });
  };

  let completed = false;
  let completionTime: number | null = null;
  fx.onDone = () => {
    completed = true;
    completionTime = fx.time;
  };

  // Sample at t=0 (post-prewarm initial state), then after each step boundary.
  const recordSamples = (elapsed: number, nextSample: { v: number }): void => {
    while (nextSample.v <= elapsed + EPS && nextSample.v <= duration + EPS) {
      const t = Number(nextSample.v.toFixed(6));
      fx.layers.forEach((ls, i) => samples[i]!.push({ t, count: ls.kind === "code" ? 0 : ls.count }));
      nextSample.v += sampleInterval;
    }
  };

  const nextSample = { v: 0 };
  observe();
  recordSamples(0, nextSample);

  let elapsed = 0;
  for (let s = 0; s < steps; s++) {
    fx.step(dt);
    elapsed += dt;
    observe();
    recordSamples(elapsed, nextSample);
  }

  const layers = fx.layers.map((ls, i) => {
    const cap = capacity[i]!;
    const peak = peakLive[i]!;
    // A code layer holds no particles, so simulate always skips it; only an
    // enabled one with no baked frames is worth a warning (render_effect cannot
    // draw it either). A baked one renders, so it stays silent here.
    if (ls.kind === "code" && ls.layer.enabled && !ls.layer.baked) warnings.push(codeLayerSkippedWarning(ls.layer.name));
    const overBudget = ls.kind !== "code" && peak >= cap;
    if (overBudget) {
      warnings.push(
        `Layer "${ls.layer.name}" hit its capacity of ${cap} (maxParticles) — emission was clipped. Raise maxParticles or lower the emission rate.`,
      );
    }
    return {
      name: ls.layer.name,
      capacity: cap,
      peakLive: peak,
      peakUtilization: cap > 0 ? peak / cap : 0,
      overBudget,
      samples: samples[i]!,
    };
  });

  const payload = {
    layers,
    bounds: sawParticle ? { minX, maxX, minY, maxY } : null,
    completed,
    completionTime,
    statehash: hashEffect(fx),
    echo: { seed, dt, steps },
    warnings,
  };
  return structuredResult(payload);
}
