// Fixture docs for the raster golden matrix. Built by cloning the explosion
// preset's flash layer into a clean, stable SINGLE sprite (flat size, flat white
// color, no motion) so each fixture isolates ONE variable — texture, blend,
// flipbook, stretch/velocity, flip, or an embedded PNG. Multi-layer coverage
// reuses two real presets. Nothing here is hand-authored JSON: the base is a
// parsed, valid doc, mutated through typed fields.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { parseParticle, type ParticleDoc, type Layer, type BlendMode, type BuiltinTextureId } from "@particlr/runtime";
import { encodePng } from "../../src/png/encode.js";
import type { RenderOptions } from "../../src/raster/render.js";

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, "..", "..", "..", ".."); // packages/mcp/test/fixtures -> repo root

export function presetDoc(name: string): ParticleDoc {
  const text = readFileSync(resolve(repoRoot, "presets", `${name}.prt`), "utf8");
  const res = parseParticle(JSON.parse(text));
  if (!res.ok || res.doc === null) throw new Error(`fixture preset ${name} failed to parse`);
  return res.doc;
}

/** A clean single-sprite doc: one point-emitted particle at the origin, flat
 * size 80, flat opaque white, 2 s life, non-looping. Callers mutate the returned
 * layer via `mutate`. */
export function singleSprite(mutate: (layer: Layer, doc: ParticleDoc) => void): ParticleDoc {
  const doc = presetDoc("explosion");
  const layer = structuredClone(doc.layers[0]!); // "flash" — a point/burst-1 layer
  layer.blend = "normal";
  layer.texture = { ref: "circle-soft", frames: null };
  layer.emission.bursts = [{ time: 0, count: 1, spread: 0, cycles: 1, interval: 0, probability: 1 }];
  layer.emission.rateOverTime = { mode: "constant", value: 0 };
  layer.emission.maxParticles = 16;
  layer.shape = { kind: "point", emitFrom: "volume" };
  layer.initial.life = { mode: "constant", value: 2 };
  layer.initial.speed = { mode: "constant", value: 0 };
  layer.initial.size = { mode: "constant", value: 80 };
  layer.initial.rotation = { mode: "constant", value: 0 };
  layer.initial.angularVelocity = { mode: "constant", value: 0 };
  layer.overLifetime.size = { mode: "constant", value: 1 };
  layer.overLifetime.color = {
    keys: [
      { t: 0, r: 1, g: 1, b: 1, a: 1 },
      { t: 1, r: 1, g: 1, b: 1, a: 1 },
    ],
  };
  layer.overLifetime.velocity.gravity = { x: 0, y: 0 };
  layer.overLifetime.velocity.drag = null;
  layer.render = null;
  layer.randomFlip = null;
  const out: ParticleDoc = { ...structuredClone(doc), duration: 2, looping: false, layers: [layer] };
  delete out.textures;
  mutate(out.layers[0]!, out);
  return out;
}

/** A small asymmetric 8×8 RGBA PNG (an "L" in opaque red on transparent) as a
 * base64 data URL — the embedded-texture fixture, exercising the in-render PNG
 * decode path. */
export function asymmetricPngDataUrl(): string {
  const w = 8;
  const h = 8;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const on = x < 3 || y >= h - 3; // left bar + bottom bar = an "L"
      px[i] = on ? 255 : 0;
      px[i + 1] = 0;
      px[i + 2] = 0;
      px[i + 3] = on ? 255 : 0;
    }
  }
  const b64 = Buffer.from(encodePng(px, w, h)).toString("base64");
  return `data:image/png;base64,${b64}`;
}

export interface Fixture {
  name: string;
  doc: ParticleDoc;
  opts: RenderOptions;
}

const BUILTINS: BuiltinTextureId[] = ["circle-soft", "circle-hard", "square", "spark", "smoke"];
const BLENDS: BlendMode[] = ["normal", "add", "multiply", "screen", "erase"];

/** The full 128×128 golden matrix. */
export function buildFixtures(): Fixture[] {
  const fx: Fixture[] = [];
  const base: RenderOptions = { width: 128, height: 128, layout: "separate", times: [0.1] };

  // Every builtin texture (normal blend, checker bg).
  for (const ref of BUILTINS) {
    fx.push({
      name: `tex-${ref}`,
      doc: singleSprite((l) => {
        l.texture = { ref, frames: null };
      }),
      opts: { ...base },
    });
  }

  // Every blend mode. The sprite is COLORED (not white) over a mid-gray solid so
  // src.rgb ≠ src.a and all five modes diverge — a white sprite collapses
  // normal≡screen (src.rgb==src.a makes their formulas equal).
  for (const blend of BLENDS) {
    fx.push({
      name: `blend-${blend}`,
      doc: singleSprite((l) => {
        l.blend = blend;
        l.overLifetime.color = {
          keys: [
            { t: 0, r: 1, g: 0.4, b: 0.1, a: 1 },
            { t: 1, r: 1, g: 0.4, b: 0.1, a: 1 },
          ],
        };
      }),
      opts: { ...base, background: "#606060" },
    });
  }

  // Flipbook: square sheet sliced 2×2, rendered at a time that lands on cell 1.
  fx.push({
    name: "flipbook-2x2",
    doc: singleSprite((l) => {
      l.texture = {
        ref: "square",
        frames: { cols: 2, rows: 2, fps: 4, mode: "loop", randomStartFrame: false, frameOverLife: null },
      };
    }),
    opts: { ...base, times: [0.4] },
  });

  // Stretch + velocity alignment: a fan of moving particles with the render module.
  fx.push({
    name: "stretch-velocity",
    doc: singleSprite((l) => {
      l.texture = { ref: "spark", frames: null };
      l.shape = { kind: "circle", radius: 3, innerRadius: 0, arc: 360, arcMode: "random", arcSpeed: 1, emitFrom: "volume" };
      l.emission.bursts = [{ time: 0, count: 8, spread: 0, cycles: 1, interval: 0, probability: 1 }];
      l.initial.speed = { mode: "constant", value: 120 };
      l.render = { align: "velocity", speedScale: 0.02, minStretch: 1, maxStretch: 4 };
    }),
    opts: { ...base, times: [0.15] },
  });

  // Flip: randomFlip on X for a fan of sparks (exercises the extended flip body).
  fx.push({
    name: "flip-x",
    doc: singleSprite((l) => {
      l.texture = { ref: "spark", frames: null };
      l.shape = { kind: "circle", radius: 3, innerRadius: 0, arc: 360, arcMode: "random", arcSpeed: 1, emitFrom: "volume" };
      l.emission.bursts = [{ time: 0, count: 6, spread: 0, cycles: 1, interval: 0, probability: 1 }];
      l.initial.speed = { mode: "constant", value: 90 };
      l.randomFlip = { x: 1, y: 0 };
    }),
    opts: { ...base, times: [0.12] },
  });

  // Embedded PNG texture (in-render decode path).
  fx.push({
    name: "embedded-png",
    doc: singleSprite((l, d) => {
      d.textures = { emb: asymmetricPngDataUrl() };
      l.texture = { ref: "user:emb", frames: null };
    }),
    opts: { ...base },
  });

  // Multi-layer presets at two times each.
  for (const name of ["explosion", "fire"]) {
    for (const t of [0.2, 0.6]) {
      fx.push({
        name: `preset-${name}-t${t}`,
        doc: presetDoc(name),
        opts: { width: 128, height: 128, layout: "separate", times: [t] },
      });
    }
  }

  return fx;
}
