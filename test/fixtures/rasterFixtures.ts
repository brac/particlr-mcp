// Fixture docs for the raster golden matrix. Built by cloning the explosion
// preset's flash layer into a clean, stable SINGLE sprite (flat size, flat white
// color, no motion) so each fixture isolates ONE variable — texture, blend,
// flipbook, stretch/velocity, flip, or an embedded PNG. Multi-layer coverage
// reuses two real presets. Nothing here is hand-authored JSON: the base is a
// parsed, valid doc, mutated through typed fields.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { parseParticle, isEmitterLayer, type ParticleDoc, type EmitterLayer, type BlendMode, type BuiltinTextureId } from "@particlr/runtime";
import { encodePng } from "../../src/png/encode.js";
import type { RenderOptions } from "../../src/raster/render.js";

const testDir = dirname(fileURLToPath(import.meta.url));
const presetsDir = resolve(testDir, "..", "..", "assets", "presets"); // packages/mcp/test/fixtures -> packages/mcp/assets/presets

export function presetDoc(name: string): ParticleDoc {
  const text = readFileSync(resolve(presetsDir, `${name}.prt`), "utf8");
  const res = parseParticle(JSON.parse(text));
  if (!res.ok || res.doc === null) throw new Error(`fixture preset ${name} failed to parse`);
  return res.doc;
}

/** A trail-bearing fixture doc (comet = perParticle, plasma-arc = connect),
 * copied byte-exact from the vantage repo's CC0 preset fixtures into
 * test/fixtures/. Read from the local dir (NOT presets/) — these are trail
 * goldens for M2, not shipped presets. */
export function trailFixtureDoc(name: "comet" | "plasma-arc"): ParticleDoc {
  const text = readFileSync(resolve(testDir, `${name}.prt`), "utf8");
  const res = parseParticle(JSON.parse(text));
  if (!res.ok || res.doc === null) throw new Error(`trail fixture ${name} failed to parse`);
  return res.doc;
}

/** A clean single-sprite doc: one point-emitted particle at the origin, flat
 * size 80, flat opaque white, 2 s life, non-looping. Callers mutate the returned
 * layer via `mutate`. */
export function singleSprite(mutate: (layer: EmitterLayer, doc: ParticleDoc) => void): ParticleDoc {
  const doc = presetDoc("explosion");
  const first = doc.layers[0]!;
  if (!isEmitterLayer(first)) throw new Error("fixture preset explosion: layer 0 is not an emitter layer");
  const layer = structuredClone(first); // "flash" — a point/burst-1 layer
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
  mutate(layer, out); // out.layers[0] IS `layer`
  return out;
}

/**
 * An EDGE-RULE-SENSITIVE trail fixture: one particle driven purely along +x
 * (via `overLifetime.velocity.x`, no PRNG direction, no gravity) so its
 * perParticle ribbon is a 1-px-tall HORIZONTAL strip at worldY = 0. Rendered
 * through an EXPLICIT 1:1 viewport (`{x:-32,y:-32,width:64,height:64}` at 64×64 ⇒
 * pxScale = 1), the strip's two long edges sit at worldY = ±0.5 → screenY =
 * 31.5 / 32.5 — exactly on pixel-row CENTERS. So every covered trail pixel lies on
 * a triangle edge, which is the ONE case where the half-open vs closed edge rule
 * diverges: additive double-blend under a (wrong) closed rule vs single-blend under
 * the correct top-left rule. This is the trail golden the mandatory negative proof
 * flips red. (Generic float geometry never aligns an edge to a pixel center, so
 * only this hand-aligned fixture is sensitive — by design: that alignment-immunity
 * is exactly why the rule prevents seams.) */
export function alignedTrailDoc(): ParticleDoc {
  return singleSprite((l) => {
    l.blend = "add";
    l.texture = { ref: "circle-hard", frames: null };
    l.initial.size = { mode: "constant", value: 1 }; // tiny sprite; the TRAIL dominates
    l.initial.life = { mode: "constant", value: 2 };
    l.overLifetime.size = { mode: "constant", value: 1 };
    // Move purely +x at 60 px/s (additive position track — deterministic, zero PRNG).
    l.overLifetime.velocity.x = { mode: "constant", value: 60 };
    l.trail = {
      mode: "perParticle",
      maxPoints: 32,
      minVertexDistance: 1,
      width: { mode: "constant", value: 1 }, // 1-px strip: every pixel is an edge pixel
      color: null, // wear the particle's own (white) color
    };
  });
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

  // Trail-bearing fixtures at two times each (M2). comet = perParticle ribbons
  // (add blend), plasma-arc = connect-mode ribbon. Both have well-developed trail
  // geometry at these times (probed non-empty). The trail pass composites UNDER
  // each layer's sprites in the layer's texture + blend.
  for (const name of ["comet", "plasma-arc"] as const) {
    for (const t of [0.5, 1.0]) {
      fx.push({
        name: `trail-${name}-t${t}`,
        doc: trailFixtureDoc(name),
        opts: { width: 128, height: 128, layout: "separate", times: [t] },
      });
    }
  }

  // Edge-rule-sensitive trail golden (the negative-proof anchor): a horizontal 1-px
  // ribbon through an explicit 0.5-offset 1:1 viewport, so the strip's SHARED
  // triangle edges land on pixel centers. This is the one fixture whose bytes move
  // if the half-open edge rule is flipped to closed (additive double-blend) — the
  // generic comet/plasma goldens are alignment-immune, which is exactly why the rule
  // prevents seams (see alignedTrailDoc). Perturbing the rule flips THIS golden red.
  fx.push({
    name: "trail-aligned-edge",
    doc: alignedTrailDoc(),
    opts: { width: 64, height: 64, layout: "separate", times: [0.5], viewport: { x: -32.5, y: -32.5, width: 64, height: 64 } },
  });

  return fx;
}
