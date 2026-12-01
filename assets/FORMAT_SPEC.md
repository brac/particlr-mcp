# particlr — FORMAT_SPEC.md (.prt schema; current schemaVersion 15)

Schema-first is law (see CLAUDE.md "What not to do"): no editor control or runtime behavior exists unless this document defines it. A machine-readable JSON Schema (`packages/runtime/src/format/particle.schema.json`) is generated from the TypeScript types and shipped with the runtime.

## Versioning & migration rules

- `schemaVersion` is a positive integer. **v15** is current (adds the optional
  code-layer fields `bakeFps` and `baked`, pre-rendered frames that let every
  runtime play a code layer; see "Baked frames (schemaVersion 15)" in the "Code
  layers" section). **v14** added the `kind`
  discriminant on every layer, the `"code"` layer kind, and the optional document
  `palette` (see the "Code layers" section). **v13** added `trail.colorMode`
  — `"replace" | "multiply"` — and `trail.style` — `"ribbon" | "stamps"` — see the
  "Per-particle trails" section, E46/E47). **v12** added `smoothing` — a
  Catmull-Rom curvature knob — to the `polyline` spawn shape (see the "schemaVersion
  12 features" section). **v11** added two host-param
  binding fields on `WindConfig` — `windStrengthParam` and `windDirectionParam` (see
  the "schemaVersion 11 features" section). **v10** added the `polyline`
  spawn shape, per-layer `wind` and `byEmitterSpeed` modules, a layer-level
  `killZones` array, and `collision.killOnCollide` / `collision.minKillSpeed` (see
  the "schemaVersion 10 features" section). **v9** added `trail.mode`
  — `"perParticle" | "connect"` — and three sub-emitter inherit flags (see the
  "schemaVersion 9 features" section). **v8** added the `color` param kind —
  `params` entries become a `kind`-discriminated scalar|color union — plus a new
  layer-level `tintParam` binding (see the "schemaVersion 8 features" section).
  **v7** added the `erase` blend mode (a pure enum extension, no new
  fields). **v6** added A9 exposed runtime parameters — a doc-root `params` array
  plus seven per-knob binding reference fields (see the "schemaVersion 6 features"
  section). **v5** added the
  "cheap-win companions" surface — A4 limit-velocity, A5 random-between-two-curves
  track mode, A6 hue-jitter start-color mode, A7 flipbook random-start-frame +
  frame-over-life (see the "schemaVersion 5 features" section). **v4** added the
  Tier-2 feature surface — emit-from-texture masks, a point attractor / vortex
  plus a host attractor hook, and dissolve / alpha erosion (see the
  "schemaVersion 4 features" section). **v3** added the Tier-1 feature surface —
  noise, velocity-over-lifetime, velocity-aligned rendering, by-speed remaps,
  start-color variety, random flip, collision, emission arcs / donut / burst
  cycles, sub-emitters, and per-particle trails (see the "schemaVersion 3
  features" section). v1–v4 documents migrate forward on import and behave
  bit-identically to the older runtime.
- **v9 → v10 migration** injects inert defaults so a migrated document produces a
  byte-identical PRNG stream, pool state, stateHash, frames, and render as v9:
  every layer gains `wind: null`, `byEmitterSpeed: null`, `killZones: null`, and a
  **non-null** `collision` gains `killOnCollide: false, minKillSpeed: 0`
  (spread-defaults-first, so a present value is never clobbered). The `polyline`
  shape is a new `Shape.kind`, so no existing structure changes. Every default is
  inert (nothing enters the new null/false-gated branches), so the migration is
  bit-identical.
- **v11 → v12 migration** injects `smoothing: 0` into every **polyline** shape (a
  SHAPE restamp — the `migrateShape2to3` precedent; spread-defaults-first, so a
  hand-authored / forward-written `smoothing` is never clobbered). Non-polyline
  shapes are untouched. `0` is honored EXACTLY by the sampler's `=== 0` short-circuit
  (build from the authored points, the pre-CURVES code path), so a migrated v11
  document produces a byte-identical PRNG stream, pool state, stateHash, frames, and
  render as v11 — zero golden churn. E11 now begins refusing `schemaVersion 15`.
- **v12 → v13 migration** injects `colorMode: "replace"` and `style: "ribbon"` into
  every **non-null** `trail` (spread-defaults-first, the v8 → v9 `trail.mode`
  precedent, so a forward-written value is never clobbered). A `null` trail is
  untouched. Both defaults are the pre-v13 behaviour, and the runtime treats an
  absent value the same way, so a migrated v12 document produces a byte-identical
  PRNG stream, pool state, stateHash, frames, and render as v12 — zero golden churn.
  E11 now begins refusing `schemaVersion 15`.
- **v13 → v14 migration** adds `kind: "emitter"` to every layer (spread-defaults-first,
  so a forward-written value is never clobbered) and changes nothing else; the
  optional `palette` is left absent. A migrated v13 document is byte-identical in
  PRNG stream, pool state, stateHash, frames, and render — zero golden churn. E11
  now begins refusing `schemaVersion 15`.
- **v10 → v11 migration** injects, into every **non-null** `wind`, the two binding
  fields `windStrengthParam: null` and `windDirectionParam: null` (both unbound;
  spread-defaults-first, so a hand-authored binding is never clobbered). A null wind
  is left untouched. Both identity values are no-ops — an unbound (or default-value)
  binding multiplies strength by `1` and offsets direction by `+0`, both IEEE-exact
  — so a migrated v10 document produces a byte-identical PRNG stream, pool state,
  stateHash, frames, and render as v10.
- **v5 → v6 migration** injects inert defaults so a migrated document produces a
  byte-identical PRNG stream, pool state, frames, and render as v5: `params: []`
  at the doc root, and `null` for all seven binding reference fields
  (`emission.rateOverTimeParam`, `emission.rateOverDistanceParam`,
  `initial.speedParam`, `initial.lifeParam`, `initial.sizeParam`,
  `overLifetime.velocity.gravityParam`, and the new layer-level `opacityParam`). A
  migrated doc has no params and no bindings ⇒ every application site takes its
  untouched v5 path.
- **v4 → v5 migration** injects one inert per-layer default so a migrated
  document produces a byte-identical PRNG stream, pool state, and frames as v4:
  `limitVelocity: null` (A4). For a flipbook layer (`texture.frames !== null`) it
  also injects the two new `Flipbook` fields `randomStartFrame: false,
  frameOverLife: null` (A7) via a nested walk. A5 (a new `ScalarTrack` *mode*) and
  A6 (a new `StartColor` *mode*) are new enum values on existing nullable fields —
  no migration needed. Every default is inert.
- **v3 → v4 migration** injects three inert per-layer defaults so a migrated
  document produces a byte-identical PRNG stream, pool state, and frames as v3:
  `attractor: null`, `dissolve: null`, `attractorInfluence: 0`. (The texture
  shape is a new `Shape.kind`, so no existing structure changes.)
- **v2 → v3 migration** injects inert defaults so a migrated document produces a
  byte-identical PRNG stream, pool state, and frames as v2: every feature module
  (`noise`, `bySpeed`, `startColor`, `randomFlip`, `render`, `collision`,
  `subEmitters`, `trail`) defaults to `null`; `overLifetime.velocity` gains
  `x/y/orbital/radial: null`; circle shapes gain `innerRadius: 0, arc: 360,
  arcMode: "random", arcSpeed: 1`; cone shapes gain `arcMode: "random",
  arcSpeed: 1`; each burst gains `cycles: 1, interval: 0, probability: 1`.
- Migrations are **forward-only** pure functions `(docVn) => docVn+1`, chained on import. The runtime and editor always migrate to current before touching a document.
- Unknown fields are **preserved on round-trip** (parse → keep → re-emit) but ignored by the runtime. This lets future minor additions degrade gracefully and lets third parties annotate documents.
- Removing or re-meaning a field requires a version bump + migration. Renames are migrations, not aliases.

## Document shape (informal; TS types are normative)

```jsonc
{
  "schemaVersion": 14,
  "meta": { "name": "Explosion", "createdWith": "particlr@0.x", "notes": "" },
  "duration": 1.2,          // seconds; effect-level clock
  "looping": true,
  "seed": 1337,             // default seed; host may override per instance
  "params": [ /* 0..N host-exposed scalar params; see "schemaVersion 6 features" */ ],
  "palette": [ /* optional (v14): 2..32 "#rrggbb" entries for code layers; see "Code layers" */ ],
  "layers": [ /* 0..8 Layer (emitter or code, v14); ids unique within the document */ ]
}
```

### Layer

The shape below is an **emitter** layer. As of v14 a layer is `kind: "emitter" | "code"`;
the code kind is specified in "Code layers (schemaVersion 14)".

```jsonc
{
  "id": "l1",               // stable within document
  "name": "fireball",
  "kind": "emitter",        // v14: "emitter" | "code"
  "enabled": true,
  "blend": "add",           // "normal" | "add" | "multiply" | "screen"
  "texture": {              // see Texture handling
    "ref": "circle-soft",   // built-in id, or "user:<name>"
    "frames": null          // flipbook config; when set: { cols, rows, fps, mode, randomStartFrame (v5), frameOverLife (v5) } — each Pixi adapter slices the sheet cols×rows (row-major, top-left origin) and animates frames — see Texture handling
  },
  "emission": {
    "rateOverTime": <ScalarTrack>,   // particles/sec, evaluated over effect time; values must be <= 100000
    "rateOverDistance": <ScalarTrack> | null,  // v2: particles/pixel of emitter travel (world space only); same <= 100000 ceiling
    "bursts": [ { "time": 0, "count": 24, "spread": 0 } ],  // at most 32 bursts; count is an integer in [0, 10000], cycles an integer in [1, 10000]
    "delay": 0, "prewarm": false,
    "maxParticles": 512               // hard cap, pool size; integer in [1, 10000]
  },
  "shape": { "kind": "point" | "circle" | "cone" | "rect" | "edge" | "texture", ...kind-specific, "emitFrom": "volume" | "surface" },
                                      // v3: circle adds innerRadius, arc, arcMode, arcSpeed; cone adds arcMode, arcSpeed
                                      // v4: "texture" adds width, height, threshold, mask (see "Emit-from-texture")
  "space": "local",                   // v2: "local" | "world" — the frame particles simulate in
  "inheritVelocity": 0,               // v2: fraction of emitter velocity added at spawn (world space only); [-2, 2]
  "attractorInfluence": 0,            // v4: per-layer scale on the host attractor's force; [-2, 2], 0 = host hook inert
  "initial": {                        // sampled once at spawn
    "life": <ScalarInit>, "speed": <ScalarInit>, "size": <ScalarInit>,
    "rotation": <ScalarInit>, "angularVelocity": <ScalarInit>
  },
  "overLifetime": {                   // evaluated at particle t ∈ [0,1]
    "size": <ScalarTrack> | null,     // multiplier on initial
    "color": <GradientTrack>,         // single RGBA gradient (locked decision L7)
    "rotation": <ScalarTrack> | null,
    "velocity": {
      "gravity": {x,y}, "drag": <ScalarTrack> | null, "speedMultiplier": <ScalarTrack> | null,
      "x": <ScalarTrack> | null, "y": <ScalarTrack> | null,   // v3: additive px/s over life
      "orbital": <ScalarTrack> | null, "radial": <ScalarTrack> | null  // v3: deg/s, px/s outward
    }
  },
  "limitVelocity": <ScalarTrack> | null,      // v5: A4 speed clamp over ageNorm (constant/curve only); null = off
  // schemaVersion 3 feature modules — each null = off (the migration default):
  "noise": <NoiseConfig> | null,
  "bySpeed": <BySpeedConfig> | null,
  "startColor": <StartColor> | null,
  "randomFlip": <RandomFlip> | null,
  "render": <RenderConfig> | null,
  "dissolve": <DissolveConfig> | null,       // v4: alpha-erosion dissolve; null = off
  "collision": <CollisionConfig> | null,
  "attractor": <AttractorConfig> | null,     // v4: point attractor / vortex; null = off
  "subEmitters": <SubEmitterRef[]> | null,   // was reserved (L8) in v1/v2
  "trail": <TrailConfig> | null              // was reserved (L8) in v1/v2
}
```

Canonical key order for a Layer (serializer `cLayer`): `id, name, enabled,
blend, texture, emission, shape, space, inheritVelocity, attractorInfluence,
initial, overLifetime, limitVelocity, noise, bySpeed, startColor, randomFlip,
render, dissolve, collision, attractor, subEmitters, trail`.

### Value primitives

- **ScalarInit** — how a per-particle value is sampled at spawn: `{ "mode": "constant", "value": n }` or `{ "mode": "range", "min": n, "max": n }` (uniform via seeded PRNG).
- **ScalarTrack** — value over normalized time: constant, range (sampled per particle at spawn then held), `{ "mode": "curve", "keys": [{t, v, ease?}] }`, or `{ "mode": "randomBetweenCurves", "a": [CurveKey], "b": [CurveKey] }` (v5, A5 — per-particle blend `lerp(evalCurve(a,t), evalCurve(b,t), particleRand)`, valid only on the eight per-particle over-lifetime tracks; see A5 valid-set). Keys sorted by `t`; `t ∈ [0,1]`.
- **GradientTrack** — `{ "keys": [{t, r, g, b, a}] }`, linear interpolation, sorted by `t`.

**Key-count bounds.** Every key array — a `curve` track's `keys`, each of
`randomBetweenCurves`'s `a`/`b`, and a GradientTrack's `keys` — holds **1..64**
keys. The lower bound is E4/`empty-curve` (`empty-gradient` for a gradient); the
upper is **64** (`too-many-curve-keys` / `too-many-gradient-keys`), matching the
polyline point cap. `evalCurve`/`evalGradient` locate the active segment by a
**linear scan** run per particle per track per frame, so key count multiplies
per-frame cost directly: a 200,000-key curve on a 2,000-particle pool measured
234 ms/frame against 0.2 ms for a two-key curve. The scan stays linear on purpose
— the cap is the fix, and a binary search would risk the determinism contract for
no authorable gain.

Units: seconds, pixels, degrees, pixels/sec. Angles measured clockwise from +x (Pixi convention).

## Texture handling

v1 ships a built-in set (soft circle, hard circle, square, spark streak, smoke puff — procedurally generated at runtime init so the runtime has zero asset files) plus user-imported PNGs. **User textures are embedded** in the document as base64 image data URLs (`data:image/<subtype>;base64,…` — the only shape the validator accepts, E44) under a `"user:<name>"` ref — a .prt file is always self-contained; there is no asset path resolution in v1, and the runtime decodes the payload without `fetch()` so a document can never cause network access. Flipbook: uniform grid `{cols, rows, fps, mode: "loop"|"once"|"random", randomStartFrame (v5), frameOverLife (v5)}` — `cols`/`rows` are each in `[1,64]`. Each Pixi adapter slices the sheet into `cols×rows` frame textures (row-major, top-left origin: frame index `i` → column `i % cols`, row `⌊i / cols⌋`) and advances the frame per particle by age: `mode: "loop"` cycles, `"once"` clamps at the last frame, `"random"` picks a stable frame per particle. Frame selection is computed in core (`computeRenderState` → `buffers.frame`) so every renderer animates identically. A single-cell grid (`cols*rows == 1`) is a no-op. **v5 (A7)** adds `randomStartFrame: boolean` (a per-particle random frame offset for `loop`/`once`, reusing draw 13 `frameRand`; ignored by `mode:"random"`) and `frameOverLife: <ScalarTrack> | null` (a deterministic frame index over `ageNorm`; constant/curve only). Frame precedence (E30): `frameOverLife` (deterministic, overrides mode) > `mode:"random"` > `loop`/`once` + `randomStartFrame`.

## Simulation space & emitter motion (schemaVersion 2)

Each layer declares the frame its particles simulate in:

- **`space: "local"`** (default; v1 behavior) — particle positions are relative
  to the effect origin. The renderer places the whole layer at the emitter, so
  moving the emitter moves every live particle rigidly. Use for effects welded
  to their source (a muzzle flash, an aura, a spark between electrodes).
- **`space: "world"`** — particles spawn at the emitter's *current* position and
  thereafter simulate independently in the parent frame. A moving emitter leaves
  them behind — that is the trail. Use for flamethrowers, rocket smoke, comet
  tails, dust off a moving car.

**Host contract.** The host places `view.container` at the effect's world origin
**once**, then drives motion with `effect.setEmitterPosition(x, y)` (the emitter
position at the end of the next `step`) and `effect.teleportEmitter(x, y)` (a
jump with no velocity and no spawn interpolation — for respawns/wraps). Emitter
velocity is derived as Δposition ÷ (clamped) dt. *If any layer is world-space,
move the emitter, not the container* — moving the container drags world-space
particles too, defeating the trail.

**Inherited velocity.** `inheritVelocity` (a plain constant in `[-2, 2]`, not a
ScalarInit — it costs zero PRNG draws, preserving the normative 13-draw spawn
order) adds `inheritVelocity × emitterVelocity` to each particle's spawn
velocity in world space. `1` = carry full momentum, `0` = drop dead behind,
small negative = retro-thrust. Ignored (but preserved) for local layers.

**Sub-step spawn interpolation.** Within a step, spawns are distributed along the
emitter's motion segment by their fractional time — bursts by sub-event time,
continuous emission at the midpoint fractions `(k + 0.5) / n` — so a fast-moving
emitter lays a continuous ribbon instead of discrete clumps.

**Rate over distance.** `emission.rateOverDistance` (world space only) spawns
particles per pixel the emitter travels, keeping trail density uniform
regardless of speed. A stationary emitter emits nothing from this channel;
`teleportEmitter` contributes no distance.

## schemaVersion 3 features

All modules are per-layer and off when `null`. Units follow the document
convention (seconds, pixels, degrees, px/s; angles clockwise from +x).

### Emission arcs, donut & burst cycles

- **Circle** gains `innerRadius` (`0 ≤ innerRadius ≤ radius`; 0 = full disc, > 0
  = donut — volume radius `r = √(lerp(innerRadius², radius², u))`), `arc`
  (span in degrees, `(0, 360]`, measured from 0° = +x clockwise), plus
  `arcMode`/`arcSpeed` below. **Cone** gains `arcMode`/`arcSpeed`, sweeping
  within its `spread` about `direction`.
- **`arcMode`** — `"random"` (v2 behavior: uniform within the span);
  `"loop"` (angle = `frac(spawnTime · arcSpeed)` across the span, wrapping);
  `"pingPong"` (triangle wave); `"burstSpread"` (evenly fan a burst's `count`
  across the span — discrete bursts only; continuous emission falls back to
  `random`, see E21). `arcSpeed` is sweeps per second (`≥ 0`).
- **Burst cycles** — a burst repeats `cycles` times (integer in `[1, 10000]`)
  spaced `interval` seconds apart (`interval > 0` required when `cycles > 1`),
  each cycle firing with `probability` in `[0, 1]`. `emission.bursts` itself holds
  at most **32** entries. Both ceilings bound the per-step burst walk: the
  validator rejects a larger value, and the core additionally clamps the cycle
  loop so an UNVALIDATED document (hosts may build an Effect without validating)
  cannot spin the sim for seconds per frame. A validated document is always under
  both, so the clamp is a no-op there and output is byte-identical.

### Velocity over lifetime (directional & orbital)

`overLifetime.velocity` gains four additive tracks evaluated at the particle's
age `t ∈ [0,1]`, applied into the position update (not accumulated into stored
`velX/velY`, mirroring Unity): `x`/`y` (px/s directional), `orbital` (deg/s
clockwise about the layer origin), `radial` (px/s outward from the origin).
Origin is `(0,0)` local, or the step-end emitter position for world layers.

### Noise / turbulence

`noise: { strength: <ScalarTrack>, frequency, scrollSpeed, octaves }` — a
divergence-free-ish curl field (hash-lattice value noise, quintic smoothstep,
`octaves` 1..3, `frequency > 0`) applied as a **bounded position perturbation**
(`strength` in px/s, curve/constant only — no per-particle range mode), not an
acceleration, so there is no energy buildup. `scrollSpeed` scrolls the field
over the effect clock; a per-particle phase de-synchronizes point emitters.

### Rendering: velocity alignment & stretch

`render: { align: "none" | "velocity", speedScale, minStretch, maxStretch }` —
`speed = √(velX² + velY²)` (stored velocity); `stretch = clamp(1 + speedScale ·
speed, minStretch, maxStretch)` scales the sprite along its local x axis
(`minStretch ≤ maxStretch`). With `align: "velocity"` that axis is the motion
axis; with `align: "none"` the stretch applies along the sprite's own rotation
axis (a sprite has one rotation, so a motion-axis stretch decoupled from it is
not expressible). `align: "velocity"` sets sprite rotation to
`atan2(velY, velX)`, overriding rotation from other modules (validator warns),
and falls back to `pool.rotation` when `speed < 1e-3`.

### By-speed remaps

`bySpeed: { range: {min,max}, size, color, rotation }` — normalize speed as
`t = clamp01((speed − min)/(max − min))` (same speed as `render`), then apply
each non-null channel at `t`: `size` (`ScalarTrack` multiplier), `color`
(`GradientTrack` multiplier), `rotation` (deg/s added into the angular term,
sim-side). Curve/constant tracks only (no per-particle range mode). When
`min === max` the window has zero width, so `t` is a hard step — `1` for
`speed ≥ max`, `0` below — instead of a divide-by-zero.

### Start-color variety & random flip

- `startColor` is a **per-particle constant tint multiplier** over the
  over-lifetime gradient (L7 amendment: `overLifetime.color` stays the
  gradient). `{ mode: "gradients", a, b }` lerps between two gradients by a
  per-particle uniform; `{ mode: "palette", colors }` picks one of 1..16 RGBA
  colors per particle.
- `randomFlip: { x, y }` — probabilities in `[0,1]` of mirroring each axis
  (negative sprite scale, not a UV flip).

### Collision

`collision: { shape, bounce, dampen, lifetimeLoss }` in the layer's sim frame.
`shape` is `{ kind: "floor", y }` or `{ kind: "rect", x, y, width, height }`
(keep-inside). On contact: reflect the normal velocity scaled by `bounce`,
scale the tangential velocity by `(1 − dampen)`, and add `lifetimeLoss · life`
to the particle's age. `bounce`/`dampen`/`lifetimeLoss` all in `[0,1]`. In
local space the planes ride the emitter (E20).

### Sub-emitters

`subEmitters: [{ trigger, layerId, count, probability, inheritVelocity }]` — on
each `birth`/`death`/`collision` event, spawn `count` (1..100) particles on the
sibling layer `layerId`, gated by `probability` in `[0,1]`, carrying
`inheritVelocity · parentVelocity` (`[-2,2]`). **Depth 1 only**: `layerId` must
name a different layer whose own `subEmitters` is `null`. Children draw from an
independent per-event PRNG stream (formula below), never the child layer's
continuous stream. The layer cap is **8** to fit parent + children.

### Per-particle trails

`trail: { mode, style, maxPoints, minVertexDistance, width, color, colorMode }` — a polyline ribbon of
the last `maxPoints` (2..32) particle positions, sampled when the particle has
moved `minVertexDistance` (`> 0`). `width` is a `ScalarTrack` over trail `t`
(0 = head; curve/constant only); `color` is a `GradientTrack` over trail length
(`null` = the particle's current color). Per-vertex RGBA is: with `color`
non-null, the gradient's own rgb and its alpha scaled by the particle's current
alpha; with `color` null, the particle's current render RGBA. Trails ignore
flipbook frames (E18) and die with their particle.

As of **schemaVersion 13**, `colorMode` (`"replace"` default, or `"multiply"`)
sets how a non-null `color` combines with the particle colour: `"replace"` is the
rule above; `"multiply"` gives per-vertex rgb = gradient rgb × the particle's
current render rgb (which already includes start colour, inheritance, by-speed,
`tintParam` and `opacityParam`), with alpha unchanged from `"replace"`. A white
gradient with alpha 1 → 0 therefore gives a trail that keeps the particle's tinted
colour and fades. With `color` null, `colorMode` has no effect. `style`
(`"ribbon"` default, or `"stamps"`) selects ribbon geometry or one copy of the
particle texture per stored trail point. Each stamp is a square at the
particle's current size (the head sprite's size), centred on its point, with the
full texture mapped onto it; it takes the head sprite's rotation (the particle's
rotation, or the velocity angle when a `render` or `randomFlip` module is set).
Stamps are drawn oldest to newest, so newer stamps paint over older ones, and the
point nearest the head is kept. Each stamp's colour is the trail gradient at that
point's trail fraction (0 at the newest point, 1 at the oldest), with `colorMode`
applied exactly as for a ribbon point. `width` is ignored for stamps. In `mode: "connect"` there is no point history, so `style: "stamps"` is
documented-ignored with a non-blocking warning (E47). Both fields are tolerated
when absent (treated as the default) and are an error when present with any other
value (E46, E47).

Known limits of stamps (v13): a stamp is always square, `size` by `size`. The
head sprite's aspect (a non-square texture or flipbook frame), its speed stretch
(the `render` module) and its random flips are not applied to stamps; only its
rotation is. A trail with a single stored point draws one stamp (a ribbon needs
two points and draws nothing).

## schemaVersion 4 features

All per-layer; the two module fields (`attractor`, `dissolve`) are off when
`null`, and `attractorInfluence` is inert at `0`. Until a field's milestone
lands, it is accepted but the validator emits `"<field> is not yet implemented
by this build"` (code `unimplemented`).

### Emit-from-texture (shape kind `"texture"`)

A `texture` shape spawns particles from an embedded alpha mask:
`{ kind: "texture", width, height, threshold, mask, emitFrom }`. `width`/`height`
are the rendered size in px (`> 0`), the mask **centered on the layer origin**;
`threshold ∈ [0,1]`. `mask` is `MaskData { width, height, data }` — `width`/
`height` are integers in `[1, 128]` and `data` is the base64 of `width·height`
raw alpha bytes (0–255), **row-major, top-left origin**. The stored string is
never re-encoded, so a texture shape round-trips byte-stably.

**Sampling (normative, 0.3a).** Decode `mask.data`. Per-pixel weight
`w = a/255` when `a/255 ≥ threshold`, else `0` — the threshold gates and alpha
weights density, so anti-aliased edges emit proportionally fewer particles.
Build an integer prefix-sum CDF (`Uint32Array` of raw byte sums; max
`128·128·255 < 2³²` — exact integer math). Sample: `target = uIdx · total`; the
flat index is the first CDF entry `> target` (binary search); `col = idx % mw`,
`row = ⌊idx / mw⌋`, then:

```
px = ((col + jx) / mw − 0.5) · shape.width
py = ((row + jy) / mh − 0.5) · shape.height
dirDeg = uDir · 360        // random direction, like point (outward mode deferred)
```

`jx`/`jy` jitter the spawn within the pixel. The default 1×1 opaque mask
(`data: "/w=="`) is exactly a uniform `width × height` rect. `emitFrom:
"surface"` has no effect on a texture shape (treated as volume; E26). A missing
/ corrupt / empty mask degrades the layer to point-shape spawning (E23).

### Point attractor / vortex + host hook

`attractor: { x, y, strength, tangential, radius, falloff, killRadius }` in the
layer's **sim frame** (E24). `strength` (radial) and `tangential` (orbiting) are
px/s² over the particle's ageNorm; both are constant/curve tracks only (no
per-particle range mode — zero PRNG draws, same ruling as `noise.strength`).
`radius > 0`; `falloff` ∈ `none | linear | smooth`; `killRadius ∈ [0, radius]`
(`0` = off).

**Force (normative, 0.3b).** Applied to **stored velocity** (physical, like
gravity — composes with drag/collision/bySpeed), inserted after the gravity add,
**before drag**:

```
dx = ax − p.x; dy = ay − p.y; d = √(dx²+dy²)
if d ≥ radius or d < 1e-6 → no force
s = 1 − d/radius;  w = none→1 | linear→s | smooth→s·s·(3−2s)
û = (dx/d, dy/d)                                  // toward the point
vx += (ux·a_r + uy·a_t)·dt;  vy += (uy·a_r − ux·a_t)·dt
  where a_r = strength(ageNorm)·w,  a_t = tangential(ageNorm)·w
```

Sign is locked: positive `tangential` orbits **clockwise on screen** (a particle
to the right of the point gains +vy), matching `orbital`. `killRadius > 0 &&
d < killRadius` ⇒ `ageLoss += lifetime`: the particle dies this step via the
existing kill mechanism, so death-trigger sub-emitters fire (a black hole can
spawn a consumption flash). The normative update order becomes: gravity →
**attractor (doc, then host)** → drag → speedMultiplier → position → collision →
velocity-over-lifetime/noise → trail → rotation → age/kill.

**Host hook & `attractorInfluence`.** The host drives a transient attractor with
`effect.setAttractor(x, y, strength, radius)` / `effect.clearAttractor()`.
Coordinates are parent-frame (same frame as `setEmitterPosition`), converted per
layer per E24. The host force uses fixed `smooth` falloff, radial only, no kill,
scaled per layer by `attractorInfluence` (a plain constant in `[-2, 2]`; `0` = no
effect — the migration default, so every existing document is unaffected), and
is applied immediately after the in-document attractor.

### Dissolve / alpha erosion

`dissolve: { frequency, scroll, edgeWidth, edgeColor }` — a renderer-only,
per-layer alpha erosion; the particle's final render alpha **is** the dissolve
progress (whatever modules multiply into per-particle alpha drive the erosion).
`frequency ∈ (0, 64]` is the pattern repeat across the sprite; `scroll` is UV/s
over the effect clock; `edgeWidth ∈ [0,1]` is the soft erosion band; `edgeColor`
(null = off) is an RGBA hot-edge tint. Fragment math (normative, 0.3c), with
`a` = per-particle alpha and `n` a noise sample:

```
n   = noiseTex(vUV · uFrequency + uTime · uScroll).r      // repeat addressing
t   = (1 − a) · (1 + uEdgeWidth) − uEdgeWidth             // endpoint-exact: a=1 ⇒ visible, a=0 ⇒ gone
d   = smoothstep(t, t + uEdgeWidth, n)
rgb = texRGB · tintRGB + uEdgeColor.rgb · uEdgeColor.a · d·(1−d)·4   // parabolic hot-edge; null ⇒ no-op
alpha = texA · d
```

The noise tile is an internal procedural texture (not document-referenceable).
`uTime` is `effect.time`, so dissolve is deterministic under scrub and golden
replay. Dissolve does **not** erode a trail ribbon (E25). Keeps one draw call
per layer (no RTT, no extra pass).

## schemaVersion 5 features

The "cheap-win companions" batch (A4/A5/A6/A7). Every feature reuses an
already-drawn per-particle uniform, so the batch adds **zero new PRNG draws and
zero new pool columns** — the draw table (below) is unchanged and still ends at
draw 24.

### A4 limit-velocity

`limitVelocity: <ScalarTrack> | null` (constant/curve only — a range-forbidding
track, zero draws); null = off. When non-null the sim caps stored velocity to
`cap = max(0, evalScalarTrack(limitVelocity, ageNorm, 0))` **immediately after
the drag block, before the speedMultiplier / position write** — a physical,
persistent cap like drag: `speed = √(vx²+vy²); if speed > cap && speed > 1e-6:
vx,vy *= cap/speed`. `cap = 0` clamps to zero speed (particles settle in place —
valid, E27). Applied to the same `vx/vy` that `p.velX/velY` commit from, so it
persists across steps.

### A5 random-between-two-curves

`ScalarTrack` mode `{ mode: "randomBetweenCurves", a: [CurveKey], b: [CurveKey] }`
— `value(t) = lerp(evalCurve(a, t), evalCurve(b, t), particleRand)`, where
`particleRand` is the track's OWN already-reserved per-particle uniform (the same
slot `range` consumes), so it adds no draw. Each particle gets a stable blend
factor for life. `a`/`b` are validated exactly like `curve` keys.

**A5 valid-set (normative).** `randomBetweenCurves` is valid ONLY on the eight
per-particle over-lifetime tracks that own a reserved uniform: `overLifetime.size`,
`overLifetime.rotation`, and `overLifetime.velocity.{drag, speedMultiplier, x, y,
orbital, radial}`. It is **forbidden** on `emission.rateOverTime` (emitter-level,
not per-particle) and on every constant/curve-only track (`noise.strength`,
`bySpeed.size`, `bySpeed.rotation`, `trail.width`, `attractor.strength`,
`attractor.tangential`, and A4's `limitVelocity`). The validator rejects those
(E28). This is what makes the reuse total.

### A6 hue jitter

`StartColor` mode `{ mode: "hueJitter", degrees }` (`degrees ∈ [0, 180]`),
mutually exclusive with `gradients`/`palette`. At spawn it draws the existing
startColor uniform `u` (draw 19) and stores a per-particle hue offset
`(u − 0.5)·2·degrees ∈ [−degrees, +degrees]` into the already-allocated tint
columns; at render it hue-rotates the over-lifetime gradient color by that offset
(E29). Preserves the "startColor is a per-particle modifier over
`overLifetime.color`" model.

### A7 flipbook upgrades

`Flipbook` gains `randomStartFrame: boolean` and `frameOverLife: <ScalarTrack> |
null` (constant/curve only). Frame precedence (E30): `frameOverLife !== null` ⇒
`frame = clamp(⌊evalScalarTrack(frameOverLife, ageNorm, 0)·total⌋, 0, total−1)`
(deterministic, overrides mode) > `mode:"random"` (stable `frameRand`;
`randomStartFrame` ignored) > `loop`/`once` with `randomStartFrame` (`base =
⌊age·fps⌋ + ⌊frameRand·total⌋`, then `once` clamps / `loop` mods — reuses draw 13
`frameRand`). Render-only; does not touch the statehash.

## schemaVersion 6 features

**A9 exposed runtime parameters.** Named scalar knobs a host tunes per instance
via `Effect.setParam(name, value)` — **one `.prt`, N weapons** — without editing
the document. Multiply-only, applied to a knob's *evaluated* value, adding **zero
PRNG draws and zero pool columns** (every site multiplies an already-drawn or
already-evaluated value).

### Params array

`params: <ParamDef>[]` at the document root (default `[]`), where
`ParamDef = { name: string, default: number, min: number, max: number }`. A game
drives each by name; `setParam` clamps `value` into `[min, max]`. The authoring
identity is the value **`1`** ("default 1 = as authored", A9_PLAN §0.1 D3): a knob
bound to a param at value `1` multiplies by IEEE-exact `1.0`, so declaring params
never changes rendering. The editor seeds a new param as
`{ default: 1, min: 0, max: 2 }`.

### Knob bindings

Each of **seven** bindable knobs carries an optional sibling reference field, a
`string | null` naming a `params` entry (`null`/absent = unbound = the untouched
v5 path):

| Field | Knob | Application site | Live / future-spawn |
|---|---|---|---|
| `emission.rateOverTimeParam` | continuous emission rate | scale the evaluated rate before it banks spawn credit | emission timing |
| `emission.rateOverDistanceParam` | rate-over-distance (world trails) | scale the evaluated distance-rate | emission timing |
| `initial.speedParam` | launch speed | scale the drawn init speed at spawn (after the draw) | **future spawns only** |
| `initial.lifeParam` | particle lifetime | scale the drawn init life at spawn (after the draw) | **future spawns only** |
| `initial.sizeParam` | particle size | render-path multiply on the spawn size (before the over-life curve; bySpeed stacks on top) | **live** |
| `overLifetime.velocity.gravityParam` | gravity vector | scale the hoisted `gx/gy` once per step | **live** |
| `opacityParam` (layer-level) | particle alpha | the LAST alpha multiply (after gradient × startColor × bySpeed) | **live** |

`opacityParam` sits at the **layer** level because alpha has no existing document
knob (the over-lifetime gradient owns it); its implicit base is `1`, and the
multiply is applied only when bound (bit-identical to v5 otherwise). The multiply
is on the *evaluated* value, never a track's stored keys/min/max — so it is
orthogonal to the knob's randomness mode. Host API, mid-flight semantics, and the
persistence/no-op equivalence laws: `packages/runtime/README.md` §Exposed
parameters and A9_PLAN §0.3.

## schemaVersion 8 features

**Color params + layer-level tint (COLOR_PARAM_PLAN).** `params` entries become a
`kind`-discriminated union — the A9 scalar shape gains an explicit
`kind: "scalar"`, and a new `kind: "color"` entry carries `default: RGBAColor`
(channels `[0,1]`; **no** `min`/`max` — colors are inherently clamped). A color
param is driven by the typed host setters `Effect.setColorParam(name, r, g, b, a)`
/ `getColorParam(name)` (the scalar `setParam`/`getParam` stay scalar-only; a
kind mismatch is the unknown-name no-op / `NaN` / `null`). Like A9, the tint adds
**zero PRNG draws and zero pool columns** — it is a render-only multiply.

### Param kinds

| `kind` | Shape | Host setter | Bindable knob |
|---|---|---|---|
| `"scalar"` | `{ name, default, min, max }` | `setParam(name, value)` | the seven v6 knobs |
| `"color"` | `{ name, default: RGBAColor }` | `setColorParam(name, r, g, b, a)` | `tintParam` |

### Tint knob (`layer.tintParam`)

A new layer-level binding (`string | null`, `null`/absent = unbound), sibling to
`opacityParam`, naming a `kind: "color"` param. Like opacity it has **no existing
document field** behind it and an **implicit base of white `{1,1,1,1}`**. When
bound it multiplies each particle's finished RGBA — the normative color-chain
order is **gradient × startColor × bySpeed × tint × opacity** (tint immediately
**before** `opacityParam`; the two multiplies commute mathematically but the order
is pinned). LIVE and frame-live for all particles, exactly like opacity. Unbound
takes the untouched pre-v8 render path (never a multiply-by-white); a tint at
white multiplies by IEEE-exact `1.0` ⇒ byte-identical render. Tint is render-only
and can **never** move a determinism digest.

### Validator (E33–E34)

- **E33** — param-entry kind: `kind` present and ∈ `{"scalar","color"}`; scalar
  entries keep the E31 numeric rules; a color entry's `default` must be an RGBA
  object with finite channels in `[0,1]` and must NOT carry `min`/`max`.
- **E34** — binding kind mismatch: the seven scalar `…Param` bindings must name a
  **scalar** param; `tintParam` must name a **color** param. (E32 dangling-name
  checks extend to `tintParam` unchanged.)

Host API, mid-flight semantics, and the equivalence laws:
`packages/runtime/README.md` §Exposed parameters and COLOR_PARAM_PLAN §0.1.

## schemaVersion 9 features

**Connect-ribbon trail mode (RIBBON_INHERIT_PLAN B2).** `trail` gains
`mode: "perParticle" | "connect"` (migration injects `"perParticle"`, so every v8
document keeps its exact behavior).

- **`"perParticle"`** — the pre-v9 behavior: each particle carries its own polyline
  of recent positions (the "Per-particle trails" section above).
- **`"connect"`** — the layer emits ONE ribbon threaded through **all of its
  currently-live particles' CURRENT positions** (a Shuriken-style connected ribbon /
  Effekseer track — energy beams, lightning, chains). No position history is kept, so
  the ring buffer is **not** allocated and `maxPoints` / `minVertexDistance` are
  **documented-ignored** (they remain in the shape for round-trip simplicity; no
  error, no validator warning). Vertices are ordered **oldest → newest by a stable
  per-particle spawn ordinal**, so a swap-remove kill of a mid-ribbon particle can
  never reorder the survivors (the ordering is deterministic and independent of pool
  compaction). `width` is a `ScalarTrack` over ribbon `t` and `color` a
  `GradientTrack` over ribbon `t`, both with **`t = 0` at the NEWEST particle
  (head)** — the same head convention as per-particle trails; `color` null ⇒ each
  vertex takes its own particle's current render RGBA (with a non-null gradient the
  alpha is scaled by that vertex's particle alpha). **Fewer than 2 live particles ⇒
  no ribbon** (empty geometry, never a degenerate quad). The stable ordinal is the
  M8 sub-emitter ordinal column, allocated for a connect layer too; it is assigned
  from the per-layer spawn counter and draws **zero PRNG** (E36). The connect ribbon
  shares the per-particle trail's mesh/blend path — one ribbon per layer, un-eroded
  by dissolve (E25 lineage).

**Sub-emitter property inheritance (RIBBON_INHERIT_PLAN B4).** `SubEmitterRef`
gains `inheritColor`, `inheritSize`, `inheritRotation` (booleans, migration injects
`false` ×3) beside the existing `inheritVelocity`. On a trigger event the parent
particle's state is **captured at the event moment** and applied to each child at
spawn. The child's own PRNG stream is **never** touched — inheritance modifies the
DRAWN result, it never draws (I3/I4). What is captured (dimensional soundness — do
NOT copy Shuriken's px size blindly):

- **`inheritColor`** captures the parent's **sim-side RGBA**: the over-life gradient
  at ageNorm × the startColor tint, **including** any `hueJitter` hue rotation (the
  same `hueRotateRGB` render uses), **excluding** `bySpeed` and the host color/opacity
  params (render-only surfaces). At the child it multiplies a **dedicated per-particle
  inherit-RGBA column** on the finished color chain — the slot **after startColor,
  before bySpeed** (full order `gradient × startColor × inherit × bySpeed × tint ×
  opacity`). The column set is allocated ONLY on a layer that is the target of ≥1
  `inheritColor` ref (a cross-layer property the runtime resolves at construction;
  zero-cost otherwise) and is **dedicated** — not the startColor tint columns, whose
  meaning changes under `hueJitter`.
- **`inheritSize`** captures the **dimensionless over-life size FACTOR**
  `evalScalarTrack(overLifetime.size, ageNorm, rand0)` (1 when the track is null) —
  **not** the px size. The child's drawn size is **multiplied** by that factor (baked
  into `sizeInit`; no new column).
- **`inheritRotation`** captures the parent's current rotation in **degrees** and
  **adds** it to the child's drawn rotation (baked into `rotation`; no new column).

Capture is **per-parent-layer gated**: a parent whose refs all leave every flag
`false` records the flat pre-v9 event quintuple and does no capture work, so the
event scratch stays flat and a document that opts out is bit-identical to
schemaVersion 8 (E35). The inherit-RGBA columns are **render-only derived state** —
they carry no PRNG draw and are NOT folded by the state digest (the sim-visible
inherit effects live in `sizeInit`/`rotation`, which are); no existing document
allocates them, so no determinism snapshot moves either way.

## schemaVersion 10 features

The Tier-B remainder (TIERB_PLAN, from `COMPETITIVE_FEATURE_GAP.md` §3): polyline
spawn (B1), kill-on-collide / min-kill-speed / kill zones (B3), by-emitter-speed
(B5), and coherent wind (B6). **All four are draw-free** — polyline reuses the
already-drawn `uPos1`/`uDir`, B3 reuses the `ageLoss` kill accumulator, B5 reuses
the A9 spawn-multiply site, and wind is a pure function of the effect clock — so
the draw table (below) is **unchanged and still ends at draw 24**, and no existing
determinism digest or golden can move (every new path is null/false-gated and the
migration injects the inert default). All four are **FREE tier** (no premium gate).

### Polyline spawn shape (B1)

`{ kind: "polyline", points: Vec2[], closed: boolean, direction, emitFrom }` — a
generalization of `edge` to N segments. Particles are born **uniformly along the
total arc length** (a long segment gets proportionally more particles), indexing a
constructor-cached per-segment length-CDF with the already-drawn `uPos1` (**zero
new draws**). `points` is `2..64` finite `{x,y}` vertices. `closed: true` appends
the wrap segment `points[n−1] → points[0]` to the CDF (an N-point outline emits
around all N edges). `direction` is the initial-velocity basis:

- **`normal`** — the **counter-clockwise** normal of the spawned segment (rotate
  the tangent −90°), so a left→right segment emits **up** (`dirDeg −90`), making
  `edge` an exact one-segment special case.
- **`outward`** — away from the polygon **centroid** (mean of `points`), the
  natural choice for a `closed` outline (mirroring `circle`'s radial convention).
- **`random`** — `uDir·360` (exact `point`/`texture` behavior).

`emitFrom` is kept for Shape-union uniformity and has no effect (E37). A
**degenerate** polyline (all points coincident ⇒ zero total arc length) degrades
to point-shape spawning at the layer origin (position (0,0), random direction), a
non-blocking warning (code `bad-polyline`, E37) — the E23 bad-mask pattern.
Real arc-length sampling lands in M1; the M0 core stub returns the point fallback.
As of **schemaVersion 12** the polyline also carries `smoothing` (curvature; see the
"schemaVersion 12 features" section, E42).

### Kill on collide / min kill speed / kill zones (B3)

`CollisionConfig` gains `killOnCollide` (bool) and `minKillSpeed` (number ≥ 0), and
the layer gains `killZones: Rect[] | null`. All three reuse the existing `ageLoss`
kill mechanism (a plain `+= lifetime` accumulator resolved at the age/kill stage —
**zero PRNG draws**; an `ageLoss` of 0 is an exact IEEE no-op), the same mechanism
the attractor `killRadius` uses.

- **`killOnCollide`** (default `false`) — on any collision hit, add `lifetime` to
  `ageLoss` so the particle dies this step. This is `lifetimeLoss: 1` made explicit
  and orthogonal to bounce (it can fire with bounce/dampen at 0).
- **`minKillSpeed`** (default `0`) — the kill fires only when the particle's
  **pre-impact speed** `√(vx²+vy²)` (read *before* the reflect) is `≥ minKillSpeed`;
  below it the particle bounces/dampens normally. `0` = always kill. The "hard hits
  shatter, soft hits settle" knob.
- **`killZones`** (default `null`) — keep-**outside** death regions in the layer's
  sim frame: a particle whose integrated position lands inside any rect gets
  `ageLoss += lifetime`. Max **8** rects, each `width/height > 0`. Distinct from a
  keep-inside collision rect (which bounces at the boundary). Local-space zones ride
  the emitter (E20 lineage; the editor hints it exactly as collision planes do).

**Double-event (normative).** A particle killed by `killOnCollide` **still records
the collision event** (the stable-ordinal push) *and* then reaches `newAge ≥
lifetime` and records a **death event** the same step — so a shattering particle
can fire **both** a collision-trigger and a death-trigger sub-emitter on that step
(impact flash + debris). This is the exact behavior the attractor `killRadius`
already exhibits and is a feature; authors must expect the double-spawn (E38).

### By emitter speed (B5)

`byEmitterSpeed: { range:{min,max}, size, speed, life } | null` — scales a
particle's **initial** size/speed/life by how fast the **emitter** is moving,
evaluated **at spawn** ("a car kicks up bigger, longer-lived dust the faster it
drives"). Modeled on `bySpeed` but keyed on emitter speed. At spawn
`t = clamp01((emitterSpeed − min)/(max − min))` (a hard step when `min === max`,
the `bySpeed` ruling), and each non-null track multiplies its drawn init value.
Constant/curve tracks only (`checkScalarTrackNoRange`) — the value is per-spawn-
step, shared by every particle spawned that step, so a per-particle range mode has
no meaning and reserves no uniform (**zero draws**, the A9 spawn-multiply pattern).
Applied **before** the A9 param multiply, so a host `sizeParam`/`speedParam`/
`lifeParam` stays the final per-instance knob layered on top (order pinned for
legibility; multiplies commute). NOT host-param bindable.

**Host-motion authoring note (E39).** Emitter speed is `√(emVX²+emVY²)`, and
`emVX/emVY` are nonzero **only when the host drives `setEmitterPosition`** (the
emitter-motion contract: move the emitter, not the container). A host that moves
the container instead (the golden harness, many local-only integrations) leaves
emitter speed at 0, so `byEmitterSpeed` evaluates at 0 for every spawn — the
feature is **inert unless the host uses the motion API**. This is not
space-restricted (a *local* layer with a host-driven emitter has a nonzero emitter
velocity too). Documented here rather than warned (the host-motion signal is not
statically knowable).

### Wind (B6)

`wind: { direction, strength, gustFrequency, gustAmount } | null` — a coherent,
spatially-uniform gusting force. Unlike `noise` (a per-position `curl2` field,
deliberately de-coherent), **every live particle feels the same wind vector at any
instant** — leaves surge as one. The vector is a **pure function of the effect
clock** (the hoisted per-step `clock`, so **zero PRNG draws** and coherent by
construction):

```
gust = 1 + gustAmount · sin(2π · gustFrequency · clock)   // gustAmount ∈ [0,1]
w    = strength(ageNorm) · gust                            // strength constant/curve only
vx  += w · cos(direction) · dt                            // into STORED velocity, physical like gravity
vy  += w · sin(direction) · dt
```

`direction` is degrees clockwise from +x (Pixi convention); `strength` is px/s²
over `ageNorm` (`checkScalarTrackNoRange`, zero draws); `gustFrequency` is Hz
(`≥ 0`; `0` = steady wind); `gustAmount ∈ [0,1]` (`0` = no gust). Applied as
acceleration into stored velocity **after gravity, before the attractor block**, so
`drag` and `limitVelocity` both damp it (real wind accelerates toward a
drag-balanced terminal drift). The gust reads the effect `clock` (advances with
`timeScale`, frozen under scrub-resim), so wind is deterministic under scrub and
golden replay exactly as `noise.scrollSpeed` and `dissolve.uTime` are. Per-layer
(a user wanting one shared wind sets the same `wind` on each layer). Host-param
bindable as of **schemaVersion 11** via `windStrengthParam` / `windDirectionParam`
(see the "schemaVersion 11 features" section).

**Normative motion order (schemaVersion 10).** The per-step motion integration is:
**gravity → wind → attractor (doc, then host) → drag → limitVelocity →
speedMultiplier → position** → collision → velocity-over-lifetime/noise → trail →
rotation → age/kill. Wind slots between gravity and the attractor block so drag and
limitVelocity cap the wind+attractor sum, preventing runaway (E40).

## schemaVersion 11 features

**Host-param bindable wind (WIND_PARAMS_PLAN).** `WindConfig` gains two
`string | null` binding fields so a game can drive weather per instance
(`effect.setParam("wind", …)` as a storm rolls in), riding the **existing** A9 host-
parameter machinery — no new param kind, no new pool column, no new PRNG draw. Both
name a `kind: "scalar"` entry in `ParticleDoc.params`; `null`/absent = unbound = the
untouched pre-v11 code path. They serialize **inside `wind`, appended after
`gustAmount`** (canonical order `direction, strength, gustFrequency, gustAmount,
windStrengthParam, windDirectionParam`). Migration injects both as `null` into every
non-null wind (v10 → v11 above).

### Two identity conventions

This is the **first offset-semantics knob**, so the two conventions are documented
side by side. Each field's identity value is an exact IEEE no-op, so an unbound — or
identity-bound — document renders **byte-identically** (the golden invariant):

| Field | Binds | Semantics | Composition | Authoring identity |
|---|---|---|---|---|
| `windStrengthParam` | wind `strength` | **multiplier** (exactly like `sizeParam`/`speedParam`) | `strength(ageNorm) · param · gust` | **`1`** (×1 no-op) |
| `windDirectionParam` | wind `direction` | additive **degree OFFSET** | effective direction = `direction + param` | **`0`** (+0 no-op) |

A multiplier is meaningless for an angle, so direction uses an **offset**: the
authored base composes with the game's live swing and wraps naturally through the
`cos`/`sin` the sim already applies. The strength multiplier follows the seven A9
scalar knobs unchanged. Application reads the CURRENT pushed values at the per-step
wind hoist (no stale-before-first-step class), so `setParam` mid-run affects the next
step's wind — the runtime application lands with the schemaVersion-11 runtime
milestone; the format surface (this section) is inert on its own.

### Validator (E41)

- **E41** — wind param binding shape: each of `windStrengthParam` /
  `windDirectionParam` is either `null` (unbound) or a non-empty string. A non-null
  value that is not a non-empty string is an E41 error. The declared-name resolution
  **reuses the existing cross-check** — a name absent from `params` is the same **E32**
  dangling-binding error the seven A9 knobs get (not a new code), and naming a
  `kind: "color"` param is the same **E34** kind mismatch.

## schemaVersion 12 features

**Curved polylines via Catmull-Rom smoothing (CURVES_PLAN).** The `polyline` spawn
shape gains `smoothing: number ∈ [0, 1]` — a **TENSION** knob that bends the spawn
path through its authored points, no control handles or pen tool. The curve always
passes THROUGH every authored vertex; smoothing changes only the path *between* them.
It adds **zero PRNG draws** (it reshapes, once at sampler build, the config-derived
arc-length CDF the already-drawn `uPos1` indexes) — the draw table is unchanged and
still ends at draw 24. **FREE tier.**

- **Curve.** Centripetal Catmull-Rom (α = 0.5, non-uniform Barry–Goldman tangents,
  evaluated via a CR→cubic-Bézier de Casteljau flatten). Centripetal is cusp- and
  self-intersection-free. Open ends use **one-sided (natural) tangents** — the
  forward/backward chord — so no phantom point and no zero-knot division; closed
  polylines use **periodic wrap neighbors** (C¹ across the seam, a genuine
  improvement over the straight closed polyline's corner). Coincident points (Δt = 0
  knot spans) degrade to the one-sided chord / zero tangent — the flatten is finite
  for any input (never NaN).
- **Tension semantics.** `smoothing` (`τ`) scales the tangent **magnitude**: `0` =
  the straight polyline, `1` = the full centripetal curve. Because the tangents (not
  the endpoints) are scaled, every value interpolates the authored points.
- **Flattening.** Each span is flattened into a **fixed N = 16** sub-segments once at
  sampler build (chord error `~L/(8·N²)` < 0.2 px at a ≤300 px span), feeding the
  EXISTING midpoint/delta/fraction-CDF machinery verbatim; `normal` therefore becomes
  the **local curve normal** per sub-segment automatically, `outward` stays keyed on
  the authored-point centroid, `random` is unchanged. One flatten implementation
  (`flattenPolyline`, exported from runtime core) is shared by the sampler and the
  editor overlay — parity by construction.
- **`smoothing === 0` is BIT-EXACT (the load-bearing short-circuit).** A zero-tension
  Hermite is *smoothstep*-parameterized, not linear, so the flatten path is NOT
  float-exact to the pre-CURVES straight build (it would break the single-segment
  edge-equivalence law and the midpoint-centered-lerp trick). Therefore `smoothing`
  **exactly `0`** (no epsilon; `undefined` is treated the same) short-circuits to the
  unflattened authored-points CDF — the pre-CURVES code path runs unchanged, so every
  existing polyline document (arc-weld's three layers, all at the migration default
  `0`) is byte-identical: same PRNG stream, pool state, stateHash, and **golden
  frames**. Only `> 0` flattens.

### Validator (E42)

- **E42** — polyline smoothing: finite and in `[0, 1]`. A present out-of-range /
  non-finite value is an E42 error; an **absent** `smoothing` is tolerated (treated
  as `0`, like the tolerant `closed` check) so a legacy/hand-built polyline stays
  valid and bit-identical. The **degeneracy** test (E37) still keys on the
  STRAIGHT-point total length: a curve through near-coincident points is itself
  near-zero (both totals vanish only when all points coincide), so E37 remains a
  conservative, boundary-exact proxy for the flattened-chain length the sampler
  measures — validator/sampler agreement holds at the degenerate boundary.

### Validator (E43) — absent-nullable warning (2026-07-12, C2/C4 remediation)

- **E43** (`absent-nullable`, warning, never an error) — a nullable field that
  is ABSENT rather than explicit `null`. The normative convention is
  explicit-`null` for every "off" module/field; the runtime core's guards are
  strict `!== null` and trust it. `parseParticle` canonicalizes absent → `null`
  between migration and validation (`normalize.ts`, compile-time-exhaustive
  against the types), so parsed documents never carry the warning — only a
  direct `validateParticle` caller with a hand-built object sees E43, telling
  it explicit `null` is canonical. Absent and `null` are semantically
  identical everywhere BY CONSTRUCTION after this normalization; before it,
  an absent `overLifetime.velocity` sub-track drew an extra per-particle
  uniform and silently diverged the stream (audit 2026-07-12, C4).

### Validator (E44) — texture data-URL shape (2026-07-12, supply-chain remediation)

- **E44** (error) — every `textures` map value must be a base64 **image** data
  URL: `data:image/<subtype>;base64,<payload>` (case-insensitive MIME, any
  `image/*` subtype — the editor imports via `FileReader.readAsDataURL`, which
  always emits this shape). Anything else (a remote URL, a non-image MIME, a
  non-base64 data URL, a bare path) is a validator error at the offending
  `textures.<name>` path. Rationale: a .prt is self-contained by design, and
  each Pixi adapter decodes the payload directly (`decodeBase64` →
  `createImageBitmap`) with **no `fetch()` anywhere in the runtime** — so a
  non-conforming value could never load anyway (it would only hit the E10
  fallback at render); E44 rejects it at parse time with a clear message, and
  the no-fetch decode guarantees a crafted document cannot make the runtime
  touch the network (also keeps supply-chain scanners from flagging the
  package with a network capability).

### Numeric & color precision (authoring note)

Color channels are full-precision floats in `[0, 1]` in the format; any such
value round-trips byte-stable through export/import. The editor's color
pickers (`<input type="color">`) author at 8-bit precision (`n/255`), so a
hand-authored sub-8-bit channel value (e.g. `r: 0.5`) is preserved by every
edit EXCEPT a re-pick of that specific color control, which re-quantizes it.
This is an editor-widget limit, not a format one (audit 2026-07-12, C9).

## Code layers (schemaVersion 14)

A **code layer** draws pixel art from a short JavaScript function instead of
simulating particles. `Layer` is a `kind`-discriminated union: `"emitter"` (every
layer before v14) and `"code"`. The 8-layer cap counts both kinds.

```jsonc
{
  "id": "glyph",
  "name": "glyph",
  "kind": "code",
  "enabled": true,
  "blend": "add",            // the same blend enum as emitter layers
  "tintParam": null,         // optional; binds like an emitter layer's (E32/E34)
  "opacityParam": null,      // optional; binds like an emitter layer's (E32/E34)
  "offset": { "x": 0, "y": 0 },   // buffer centre relative to the emitter origin; default {0, 0}
  "source": "function draw(p, t, ctx) { p.clear(); p.disc(0, 0, 6, 5, 1); }",
  "width": 64,               // integer 1..256, default 64
  "height": 64,              // integer 1..256, default 64
  "scale": 4,                // integer 1..16, default 4: each cell renders as scale x scale pixels
  "bakeFps": 30,             // optional (v15); 1..60, default 30: the frame rate the editor bakes at
  "baked": { ... }           // optional (v15); pre-rendered frames, see "Baked frames"
}
```

Limits (single source: `CODE_LAYER_LIMITS` in `packages/runtime/src/format/codeLayer.ts`):
`source` is at most 65,536 characters; `width`/`height` integers in `[1, 256]`;
`scale` an integer in `[1, 16]`; document `palette` 2 to 32 entries.

**Absent-default rule.** On disk a code layer may omit `offset`, `width`, `height`
and `scale`; parse fills `offset: {0, 0}`, `width: 64`, `height: 64`, `scale: 4`
(the E43/E46 absent-default precedent), so a parsed document always carries them.
A present value outside its limit is still an error. Likewise an emitter layer may
omit `kind` on disk; it is read as `"emitter"` (the JSON schema does not list `kind`
as required for emitter layers; it is required on code layers).

**Emitter-only fields are rejected on a code layer** (error code
`code-layer-emitter-field`, path `layers[i].<field>`): `texture`, `emission`, `shape`,
`space`, `inheritVelocity`, `attractorInfluence`, `initial`, `overLifetime`,
`limitVelocity`, `noise`, `wind`, `bySpeed`, `byEmitterSpeed`, `startColor`,
`randomFlip`, `render`, `dissolve`, `collision`, `killZones`, `attractor`,
`subEmitters`, `trail`. A code layer is never a valid sub-emitter target. A `kind`
other than `"emitter"` or `"code"` is an error (code `bad-layer-kind`); an ABSENT
`kind` is tolerated as `"emitter"` (the migration and the serializer always write
it). `source` over the limit is code `code-source-too-long`.

### The function contract

`draw(p, t, ctx)` is plain JavaScript; the source must define a function named
`draw`. It is pure in `t`: the same source, seed, `t`, params and palette give the
same bytes.

- `t` is normalized effect time, `effect.time / duration`, in `[0, 1)`. For a
  non-looping effect, at `t >= 1` the function is not called and the buffer is
  cleared.
- `ctx` is `{ seconds, duration, seed, rand, params, palette, width, height, looping }`.
  `seed` is the derived per-layer seed, `rand` is a fresh seeded PRNG on every call,
  `params` are host param values, `palette` is the resolved ramp.
- Coordinates: `(0, 0)` is the buffer centre, x right, y down; floats land on whole
  cells. Looping is seamless when the motion has period 1 in `t`.
- `p` is the drawing API (pixels, shapes, soft glows, `shade`, noise and easing
  helpers); colours are palette indices or an RGBA number.

**Authoring environment (as shipped in the editor's code worker).**

- The runtime helpers `noise`, `ease`, `lerp`, `mix`, `fit`, `cycle` and `stream`
  are in scope as plain names; they are not methods on `p`. There is **no
  `palette(i)` helper**: read colours through `ctx.palette` or pass palette
  indices to the drawing calls.
- `ctx.params` carries **numeric host params only**; colour params do not reach a
  code layer.
- These names are unavailable and throw a clear error on any use (call, `new`
  or property read): `Math.random`, `Date`, `performance`, `crypto`, `Temporal`;
  `setTimeout`, `setInterval`, `queueMicrotask`; `fetch`, `XMLHttpRequest`,
  `WebSocket`, `WebSocketStream`, `WebTransport`, `EventSource`;
  `importScripts`, `indexedDB`; `Worker`, `SharedWorker`, `BroadcastChannel`.
  Use `ctx.rand` for randomness and `t` or `ctx.seconds` for time. This is a
  determinism rule, not a sandbox against a hostile author: escapes such as
  `Function("return this")()` and indirect eval are not blocked at the source
  level, and the worker's own lock-down of its global is what keeps them away
  from the network, timers and storage.
- The source is **re-evaluated on every frame**: top-level statements run again
  each render, so state set at the top level does not persist from one frame to
  the next.
- The 4 ms per-layer budget does not apply to the **first render after a compile**
  (JIT warm-up); the watchdog still does.

The sandbox, budgets and the full drawing API are specified in
`docs/superpowers/specs/2026-11-29-code-layer-design.md`, not here: the file format
carries only the source text.

### Document `palette`

`palette?: string[]` on the document root: 2 to 32 entries, each `#rrggbb`
(case-insensitive), ordered dark to bright. When absent, `resolvePalette(doc)`
returns the built-in 8-step `DEFAULT_PALETTE`:
`#140c1c #442434 #854c30 #d04648 #d27d2c #dad45e #deeed6 #ffffff`. Any other shape
(not an array, fewer than 2 or more than 32 entries, an entry that is not
`#rrggbb`) is an error at `palette`.

### Baked frames (schemaVersion 15)

A game runtime never runs a code layer's source by default. Instead the editor
renders the layer's frames at export and stores them in the layer as one PNG
sheet, so every adapter can play the layer like a flipbook. Live playback of the
source (a separately exported `.js` module) is a runtime feature, not a format one.

Two optional fields on a code layer (key order: after `scale`, `bakeFps` then
`baked`):

| Field | Type | Rule |
|---|---|---|
| `bakeFps` | number | optional; when present, finite and in `[1, 60]`; absent means 30 |
| `baked` | object | optional; below |

`baked` (keys in this order):

| Field | Type | Rule |
|---|---|---|
| `image` | string | a PNG data URL (`data:image/png;base64,...`); at most 8,388,608 characters; its bytes start with the PNG signature and an `IHDR` chunk whose width is `cols * width` and height is `rows * height` |
| `frames` | integer | at least 1, at most `maxFrames` (3,600) |
| `cols`, `rows` | integers | at least 1; `cols * rows >= frames`; `(rows - 1) * cols < frames` (no empty last row) |
| `fps` | number | finite, greater than 0, at most 60 (may be fractional after a cap) |
| `fingerprint` | string | 8 lowercase hex characters: `codeFingerprint(source)` at bake time |
| `params` | string[] | the param names the source read at bake time (`codeParamReads(source)`): sorted, unique, each a non-empty string; may hold `"*"` |

Limits (single source: `CODE_BAKE_LIMITS` in `packages/runtime/src/format/codeLayer.ts`):
`maxSheet: 2048`, `defaultFps: 30`, `minFps: 1`, `maxFps: 60`,
`maxImageChars: 8388608`, `maxFrames: 3600`. `maxFrames` is 60 seconds at
`maxFps` (the editor's longest effect duration at the highest bake rate), so an
editor bake never meets it; it keeps a hand-made sheet of tiny cells from asking
an adapter for millions of frame textures, and keeps every frame index inside the
Phaser adapter's 16-bit frame attribute.

**Sheet layout.** The sheet is `cols * width` by `rows * height` pixels, one pixel
per cell (the layer's `scale` applies at draw time). Frame `k` sits at column
`k % cols`, row `floor(k / cols)`, row-major from the top-left. Pixels are straight
(not premultiplied) alpha. `cols * width` and `rows * height` must each be at most
`maxSheet` (2048); the validator checks this against the layer's `width` and
`height` (the defaults when absent). The validator decodes only the first 24 bytes
of the image (the 8-byte PNG signature and the `IHDR` chunk's length, type, width
and height) and requires the signature, a 13-byte `IHDR`, and a width and height
equal to `cols * width` and `rows * height`; it never decodes the pixels.

**Frame timing.** Frame `k` shows normalized time `t = k / frames` and covers
`[k / frames, (k + 1) / frames)`. A looping effect shows frame
`floor(frac(t) * frames)`; a one-shot shows `min(frames - 1, floor(t * frames))`
while `t < 1` and nothing at `t >= 1` (as the editor preview draws nothing after a
one-shot ends). `bakedFrameIndex(t, frames, looping)` in the runtime core returns
that index, or `-1` for nothing. The product `t * frames` gets `CODE_BAKE_FRAME_EPSILON`
(`1e-9`, in `format/codeLayer.ts`) added before the floor, so an exact `k / frames`
lands on frame `k` despite float error (`(15 / 22) * 22` is just under 15 in
doubles); the index is then clamped to `[0, frames - 1]`.

**Bake inputs.** Frame `k` is `draw(p, k / frames, ctx)` with: the layer's derived
seed from the document `seed` (`deriveLayerSeed(seed, layerIndex)`, as an `Effect`
built without a seed override derives it), every scalar param at its `default`
(colour params never reach a code layer), the resolved document palette, and
`ctx.seconds = (k / frames) * duration`. `fps` records the rate the frames were
baked at; `frames` normally equals `max(1, round(duration * bakeFps))`, but the
validator does not enforce this (a capped bake stores fewer frames and a lower `fps`).

**Fingerprint.** `codeFingerprint(source)` is FNV-1a 32-bit over the source's UTF-16
code units (offset basis `0x811c9dc5`, prime `0x01000193`, each unit XORed in
whole), written as 8 lowercase hex characters. Vectors: `""` gives `811c9dc5`,
`"a"` gives `e40c292c`, `"foobar"` gives `bf9cf968`. It detects a stale bake; it is
not a security measure. A `baked` whose fingerprint does not match the current
source is **valid**: a runtime warns once that the frames are out of date and plays
them.

**Param scan.** `codeParamReads(source)` scans the source text for the word
`params`. Each occurrence followed by `.name` (or `?.name`) or by `["name"]` /
`['name']` reports `name`; any other occurrence (destructuring, a computed key,
passing `params` along, a mention in a comment) reports `"*"`, meaning "unknown,
possibly every param". The result is sorted and unique.

**Runtime warnings** (each emitted once per renderer and layer; texts built by
`format/codeLayer.ts`):

- no `baked` and no live code: `Code layer "NAME" has no baked frames: export it from the particlr editor to play it here.`
  (`codeLayerNoBakedWarning`; `codeLayerSkippedWarning` is the same function
  under its older name);
- stale fingerprint: `Code layer "NAME": baked frames are out of date with its code; re-export from the editor.`
  (`codeLayerStaleBakeWarning`);
- frozen param, once per layer and param, when a layer plays baked frames, its
  `baked.params` names a param (`"*"` expands to every scalar param) and that
  param's current value differs from its default:
  `Code layer "NAME" reads param "P", but plays baked frames, which use the param's default. Import its .js file (live mode) to make it react.`
  (`codeLayerFrozenParamWarning`);
- live code attached on an adapter without live support:
  `Code layer "NAME": live code plays on Pixi v8 only for now; playing baked frames.`
  (`codeLayerLiveUnsupportedWarning`).

**Error codes.** `bakeFps` out of range or not a number: `code-bake-fps`. Any
`baked` rule broken: `code-baked` (path `layers[i].baked.<field>`, or
`layers[i].baked` for a non-object or a grid or sheet-size rule).

### Migration and runtimes without code support

The v14 to v15 migration only sets `schemaVersion: 15`; no layer gains `bakeFps`
or `baked`. A migrated v14 document is identical apart from that literal
(inertness test: `codebaked-schema.test.ts`). E11 now begins refusing
`schemaVersion 16`.

The v13 to v14 migration adds `kind: "emitter"` to every layer (spread-defaults-first,
so a present value is never clobbered) and changes nothing else; `palette` stays
absent. A migrated v13 document simulates byte-identically (inertness test:
`codelayer-schema.test.ts`).

A runtime or adapter that cannot draw a code layer (no `baked` frames and no live
code) must **skip** it and emit a **warning**; it must not fail the document and
must keep the layer in any re-serialized output (unknown or unsupported content is
preserved, never dropped).

## Determinism contract

Given identical `(document, seed, sequence of (dt, emitter-position,
host-attractor state, timeScale, param-values) tuples)`, runtime output is
bit-identical — the host attractor's `setAttractor` parameters, `effect.timeScale`,
and the exposed-parameter values (scalar `setParam`, schemaVersion 6, and color
`setColorParam`, schemaVersion 8) are step inputs exactly like the emitter position
(schemaVersion 4 + 6 + 8). The runtime never reads wall-clock time,
`Math.random`, or any global. This is tested by the golden-frame CI test
(SLICE_ONE Phase 4).

**Scope: the bit-identical guarantee holds per JavaScript engine** (audit
2026-07-12, C6). ECMA-262 specifies `Math.sin/cos/atan2/hypot` as
implementation-approximated, not correctly rounded, and their results feed
discrete predicates (lifetime kill, collision faces, kill-zone containment) —
so a last-ULP libm difference between engines can kill a particle one step
apart in two engines, and swap-remove then reorders the pool from that frame
on. Cross-engine output is typically identical in practice, but only
same-engine identity is guaranteed; golden baselines are accordingly baked in
ONE pinned engine (the CI container). A cross-browser "the same seed looks
different in my game" report on a document using orbital velocity, wind, or
collision may be this scope, not a defect. This is the same principle
V2_DESIGN.md locks as R-G1 (per-backend determinism domains) — a JS engine is
a backend in this sense.

### Conditional draws 14..N (schemaVersion 3)

The v2 per-spawn draw order (`rand0..rand3`, `frameRand`; 13 draws) is unchanged.
schemaVersion-3 randomness uses **conditional draws appended after `frameRand`**,
each taken only when its owning module/field is non-null on the layer, in this
fixed order — so a document holding the migration defaults (all modules null)
produces a byte-identical stream to v2:

| # | condition | draws |
|---|---|---|
| 14 | `layer.noise !== null` | 1 (noise phase) |
| 15–18 | `velocity.x / y / orbital / radial !== null` | 1 each |
| 19 | `layer.startColor !== null` | 1 (spawn tint) |
| 20–21 | `layer.randomFlip !== null` | 2 (flip bitmask) |
| 22 | `layer.shape.kind === "texture"` | 1 (mask CDF index `uIdx`) |
| 23–24 | `layer.shape.kind === "texture"` | 2 (intra-pixel jitter `jx`, `jy`) |

`render`, `bySpeed`, `collision`, `trail`, and the parent side of `subEmitters`
draw nothing; arc modes and the donut reuse the existing shape uniforms.
Within a non-null module, constant mode still draws and discards (mode-
independent), as elsewhere.

**Texture-shape draws 22–24 (schemaVersion 4)** are taken at spawn immediately
after the flip draws (20–21) and consumed there — no pool column stores them
(like `uPos1`/`uPos2`/`uDir`). The count is constant regardless of mask size or
validity: a corrupt/empty mask (E23) still takes draws 22–24 and discards them,
so the stream is mask-content-independent. **Zero-draw additions
(randomness-free):** the `attractor` (strength/tangential are constant/curve
only), `attractorInfluence`, `dissolve` (its threshold rides the existing alpha
channel; renderer-only), and — schemaVersion 5 — `limitVelocity` (A4; a
constant/curve cap over `ageNorm`) and `frameOverLife` (A7; a deterministic frame
index over `ageNorm`, render-only). **Zero-draw *reuse* (schemaVersion 5):** the
A5 `randomBetweenCurves` mode consumes the track's own reserved over-lifetime
uniform (draws 15–19 per the A5 valid-set), A6 `hueJitter` reuses draw 19 (the
startColor spawn uniform), and A7 `randomStartFrame` reuses draw 13 (`frameRand`)
— the draw table above is unchanged and still ends at 24.

**Zero-draw additions (schemaVersion 10):** all four Tier-B features add **no
draw**. The `polyline` shape reuses `uPos1` (arc-length CDF index) and `uDir` (the
`random` direction basis) exactly as `rect`/`edge` reuse `uPos1` — no appended
draw, unlike `texture` (which appended 22–24). `killOnCollide` / `minKillSpeed` /
`killZones` reuse the `ageLoss` kill accumulator (a `+= lifetime` that draws
nothing; 0 is an exact IEEE no-op). `byEmitterSpeed` is a spawn-time multiply on
the drawn size/speed/life (the A9 spawn-multiply pattern, constant/curve tracks
only). `wind` is a pure function of the hoisted per-step effect `clock`. So the
draw table remains unchanged and still ends at 24, and every existing document (new
modules null / no polyline / `killOnCollide` false) holds a byte-identical stream.

**Burst probability draw** — one draw from the layer stream per due burst cycle
**iff that burst's `probability !== 1`**, taken immediately before that cycle's
spawns (bursts in array order, cycles ascending). Migrated docs have
`probability: 1` ⇒ zero draws.

**Sub-emitter child streams** — child spawns never touch the child layer's own
stream. Each parent event derives an independent stream:

```
eventSeed = (parentLayerSeed
           ^ imul(parentOrdinal + 1, 0x9E3779B9)
           ^ imul(eventCode,         0x85EBCA6B)   // birth=1, death=2, collision=3
           ^ imul(refIndex,          0xC2B2AE35)) >>> 0
rng = mulberry32(eventSeed)
```

`parentOrdinal` is a per-layer monotone spawn counter. `refIndex` is the ref's
**index in its parent layer's authored `subEmitters` array** — the array as it
appears in the document, *not* a position in any runtime-filtered list. Within the
event stream: one probability draw iff `entry.probability !== 1`, then per spawned
child the standard 13 + conditional draws against the **child** layer's config.

**Amendment — the `refIndex` term (audit finding S-7).** The formula through
runtime 0.5.2 mixed only `parentLayerSeed`, `parentOrdinal`, and `eventCode`, and
built a fresh `mulberry32` per (event, ref). Two refs on the **same** parent with
the **same** trigger therefore drew a bit-identical stream: identical spawn angle,
radius, life, speed, size, rotation, tint, and flip bits, and a probability gate
that fired all-or-nothing across both. The canonical "on death, spawn smoke **and**
sparks" laid both children along exactly the same rays — a systematic visible
artefact, not noise. `refIndex` decorrelates them. `imul` by an odd constant is
injective mod 2³², so distinct refs on one event get distinct seeds even when they
name the same target layer with the same trigger (which the validator permits).

This term changes rendered output and is therefore **normative from the runtime
release following 0.5.2**. `schemaVersion` stays **12**: no document field is added,
removed, or reinterpreted — only the runtime's seed derivation changed, so no
migration exists or is needed. Two properties bound the blast radius:

- **`refIndex === 0` is an exact no-op** (`imul(0, k) === 0`, and `x ^ 0 === x`), so
  every ref that is first in its parent's array — i.e. **every single-ref parent** —
  keeps its pre-amendment stream byte-for-byte. Only documents with a parent holding
  two or more refs change, and within those only the refs at index ≥ 1.
- **`refIndex` is the authored index, never the filtered one.** A ref whose target
  layer is `enabled: false` is dropped before processing (S-2), and an unresolvable
  or self ref is skipped; those refs still consume their authored index, so muting or
  removing a sibling leaves every remaining ref's stream byte-identical.

## Edge cases — locked behaviors

| # | Case | Locked behavior |
|---|---|---|
| E1 | `dt` > maxDt (tab unhide, debugger) | clamp to `maxDt` (1/20 s); never sub-step in v1 |
| E2 | `dt` ≤ 0 | no-op step |
| E3 | Curve with one key | constant at that key's value |
| E4 | Curve with zero keys | invalid — validator rejects at import; editor cannot produce it |
| E5 | Burst at `time: 0` with `prewarm: true` | prewarm simulates one full duration first, then the t=0 burst fires on the visible cycle — prewarm affects continuous emission only |
| E6 | `looping: false`, effect ends | emitters stop; existing particles live out full lifetimes; `effect.isDone` becomes true when count reaches 0 |
| E7 | Pool exhausted (`maxParticles` reached) | new spawns dropped silently; editor shows an amber "capped" indicator on the layer |
| E8 | Scrub while playing | scrub pauses, seeks by re-simulating from t=0 with the current seed (determinism makes this exact), resume continues from there |
| E9 | Export while playing | exports the authored document; live playback state never serializes |
| E10 | Missing/failed user texture on import | substitute built-in soft circle, surface a non-blocking warning listing affected layers; document data preserved untouched (round-trip still exact) |
| E11 | Document from a *newer* schemaVersion | refuse to open with a clear message; never best-effort parse forward |
| E12 | Duplicate gradient/curve keys at same `t` | last key wins at evaluation; editor prevents creating them |
| E13 | `duration: 0` | invalid; validator floor is 0.05 s |
| E14 | Layer count 0 | valid document, renders nothing; editor shows empty-state invitation. Max **8** layers (schemaVersion 3; was 4) to fit sub-emitter children |
| E15 | `teleportEmitter` (respawn / screen wrap) | jump applies with no emitter velocity and no spawn interpolation across the gap; no streak, no teleport-speed launch; resets the distance accumulator |
| E16 | `prewarm: true` on a world-space layer | prewarm runs at the initial emitter position with zero emitter velocity; prewarmed particles pile at that point (validator warns) |
| E17 | v1 document on import | migrates to v2 with `space: "local"`, `inheritVelocity: 0`, `rateOverDistance: null`; behavior bit-identical to the v1 runtime |
| E18 | `trail` + flipbook `frames` | frames are ignored for ribbon sampling (the trail samples the texture along/across its length); validator warns |
| E19 | Sub-emitters / trails during prewarm | suppressed during prewarm (like bursts) — they belong to the visible cycle |
| E20 | Collision plane in local space | planes are effect-local (they ride the emitter); the editor hints this |
| E21 | `arcMode: "burstSpread"` with continuous emission | no discrete burst to fan across; falls back to `random`; validator warns |
| E22 | Sub-emitter across differing `space` | parent-local → child-world adds `(emitterX, emitterY)`; parent-world → child-local subtracts it (step-end emitter position) |
| E23 | Texture shape with a missing / corrupt / empty mask | undecodable base64, decoded length ≠ `mask.width·mask.height`, or zero pixels passing `threshold` ⇒ the layer degrades to point-shape spawning (position (0,0), random direction), non-blocking warning (code `bad-mask`), document data preserved untouched; draws 22–24 still taken and discarded (stream stays mask-independent). E10 lineage |
| E24 | Attractor coordinates frame | in the layer's **sim frame** (local ⇒ the point rides the emitter; editor hints this — E20 precedent). Host `setAttractor(x, y, …)` coords are parent-frame, converted per layer: world layers use them as-is, local layers subtract the step-end emitter position |
| E25 | Dissolve + trail on one layer | the ribbon renders through the separate mesh shader and is **un-eroded**; validator warns. E18 lineage |
| E26 | `emitFrom: "surface"` on a texture shape | no effect (treated as volume; border-pixel emission deferred); validator warns. Field kept for Shape-union uniformity |
| E27 | `limitVelocity` clamp (A4, v5) | applied after the drag block, before the position write, on stored velocity (a persistent cap like drag); `cap = 0` freezes particles in place — valid, not an error |
| E28 | `randomBetweenCurves` (A5, v5) valid-set | valid ONLY on the eight per-particle over-lifetime tracks (size, rotation, velocity.{drag, speedMultiplier, x, y, orbital, radial}); the validator rejects it on `emission.rateOverTime` and every constant/curve-only track. `a`/`b` validated as curve keys |
| E29 | `hueJitter` (A6, v5) | a `startColor` mode, mutually exclusive with `gradients`/`palette`; hue-rotates the over-lifetime color per particle and reuses draw 19 (no extra draw). `degrees ∈ [0, 180]` |
| E30 | Flipbook frame precedence (A7, v5) | `frameOverLife` (deterministic, overrides mode) > `mode:"random"` > `loop`/`once` + `randomStartFrame`; render-only, does not touch the statehash |
| E31 | `params` array (A9, v6) | each entry `{ name, default, min, max }`: name a non-empty string, no duplicate names, `default`/`min`/`max` finite, `min <= max`, `default ∈ [min, max]` — else a validator error |
| E32 | dangling / malformed knob binding (A9, v6) | a `…Param` field is either `null` or a non-empty string naming a declared `params` entry; any other non-null value, or a name absent from `params`, is a validator error. The runtime tolerates a dangling binding by taking the unbound v5 path |
| E35 | sub-emitter inherit flags (B4, v9) | `inheritColor`/`inheritSize`/`inheritRotation` must be booleans when present (migration injects `false` ×3); validated by the validator. Inheritance is applied at child spawn AFTER every draw — **zero new PRNG draws** — so a flags-off ref is bit-identical to schemaVersion 8. `inheritSize` inherits the dimensionless over-life size FACTOR (not px); `inheritColor` captures the parent's sim RGBA (gradient × startColor incl. hueJitter, excl. bySpeed / host params) into a dedicated per-particle column that multiplies the child's color chain after startColor, before bySpeed. Capture is per-parent-layer gated; the inherit-RGBA columns are render-only and not folded by the state digest |
| E36 | `trail.mode: "connect"` (B2, v9) | ONE ribbon threaded through all live particles, ordered oldest→newest by the stable spawn ordinal (swap-remove-immune); no position history, so `maxPoints`/`minVertexDistance` are documented-ignored (no error). Fewer than 2 live particles ⇒ empty geometry. The ordinal column is allocated for a connect layer and assigned from the spawn counter — **zero PRNG draws**, so no existing determinism digest moves |
| E37 | `polyline` spawn shape (B1, v10) | `points` an array of `2..64` finite `{x,y}`; `closed` a boolean; `direction` ∈ `{normal, outward, random}`. Emits uniformly along the total arc length, reusing `uPos1` (arc-length CDF) and `uDir` (`random` basis) — **zero new draws**. `normal` = CCW segment normal (so `edge` is a one-segment special case), `outward` = away from the centroid, `random` = `uDir·360`. `closed` appends the wrap segment. `emitFrom` has no effect (Shape-union uniformity). A **degenerate** polyline (zero total length) is a non-blocking WARNING (code `bad-polyline`) that degrades to point-shape spawning at the origin — the E23 bad-mask pattern |
| E38 | kill-on-collide / min-kill-speed / kill zones (B3, v10) | `collision.killOnCollide` a boolean and `collision.minKillSpeed` finite `≥ 0`, both **REQUIRED** on a non-null `collision` — an absent one is a validator error (code `missing-collision-field`, the E45 pattern). Neither field has a `| null` arm, so `normalizeNullables` does not backfill them and the v9→v10 migration (which injects `false`/`0`) never runs on a document already at v10+; tolerating an absent `minKillSpeed` made the sim evaluate `preImpactSpeed >= undefined` — always false — so an explicitly enabled `killOnCollide` was a permanent silent no-op that also starved every death-trigger sub-emitter. `killZones` a `Rect[] | null` of ≤ 8 rects, each finite with `width/height > 0`. All reuse the `ageLoss` kill accumulator (**zero draws**). `killOnCollide` fires the kill only when pre-impact speed `≥ minKillSpeed`. **Double-event:** a `killOnCollide` shatter records BOTH a collision event AND a death event the same step (fires both trigger kinds — the attractor `killRadius` precedent), a documented feature. Local-space kill zones ride the emitter (E20 lineage; the editor hints it) |
| E39 | `byEmitterSpeed` (B5, v10) | `{range:{min,max}, size, speed, life}`; `min ≤ max`; each of `size`/`speed`/`life` null or a constant/curve track (`checkScalarTrackNoRange` — the value is per-spawn-step, so no per-particle range mode, **zero draws**). At spawn `t = clamp01((emitterSpeed − min)/(max − min))` (hard step at `min === max`) scales the drawn init value, applied BEFORE the A9 param multiply. **Inert unless the host drives the emitter via `setEmitterPosition`** (emitter speed is 0 when the host moves the container instead) — an authoring note, not a warning (not statically knowable). NOT host-param bindable |
| E40 | `wind` (B6, v10) | `{direction (finite), strength (constant/curve track — zero draws), gustFrequency (finite ≥ 0), gustAmount ([0,1])}`. Coherent, spatially uniform: `gust = 1 + gustAmount·sin(2π·gustFrequency·clock)`, `w = strength(ageNorm)·gust`, added as acceleration into stored velocity — a **pure function of the effect `clock`** (zero draws, deterministic under scrub/replay). **Normative motion order:** gravity → **wind** → attractor (doc, host) → drag → limitVelocity → speedMultiplier → position, so drag/limitVelocity damp the wind+attractor sum. Per-layer; host-param bindable as of schemaVersion 11 (E41) |
| E41 | wind param bindings (WINDP, v11) | `WindConfig.windStrengthParam` / `windDirectionParam` each `null` (unbound) or a non-empty string naming a `kind: "scalar"` param — a non-null non-string is an E41 shape error. `windStrengthParam` **multiplies** the evaluated strength (identity `1`); `windDirectionParam` is an additive **degree OFFSET** on `direction` (identity `0` — the first offset-semantics knob). The declared-name cross-check **reuses the existing** binding validation: an unknown name is the same **E32** dangling error the A9 knobs get, a color-param name the same **E34** kind mismatch (no new codes). Both identity values are exact IEEE no-ops ⇒ an unbound/identity-bound doc is byte-identical (zero golden churn, zero digest movement); runtime application lands with the v11 runtime milestone |
| E42 | polyline smoothing (CURVES, v12) | `Shape.polyline.smoothing` finite ∈ `[0, 1]` (a present out-of-range/non-finite value is an E42 error; an **absent** value is tolerated as `0`, the migration/authoring default). **TENSION** semantics: `τ` scales the centripetal Catmull-Rom tangent magnitude, so `0` = straight, `1` = full curve; the curve interpolates every authored point. **Zero PRNG draws** — it only reshapes the config-derived arc-length CDF. `smoothing` **exactly `0`** short-circuits (no epsilon) to the pre-CURVES unflattened build, so a `0` polyline is byte-identical (zero golden churn, zero digest movement); only `> 0` flattens each span into a fixed **N = 16** sub-segments (chord error < 0.2 px at ≤300 px). Open ends use one-sided natural tangents, closed uses periodic wrap neighbors; coincident points degrade without NaN. The **E37** degeneracy test still keys on the straight-point length — a conservative, boundary-exact proxy for the flattened length (both vanish iff all points coincide) |
| E44 | texture data-URL shape (supply-chain remediation, 2026-07-12) | every `textures` value must be `data:image/<subtype>;base64,<payload>` (any `image/*` subtype, case-insensitive) — else a validator error at `textures.<name>`. Each Pixi adapter decodes the payload directly (`decodeBase64` → `createImageBitmap`); **no `fetch()` exists in the runtime**, so a remote URL in a crafted doc is structurally unloadable (E10 fallback), not merely rejected |
| E45 | required non-nullable sub-fields (`missing-shape-field` / `missing-collision-field`, 2026-08-15, F-1/F-3 remediation) | a field the TS types declare **required** with no `| null` arm has nothing that backfills it: `normalizeNullables` only fills `| null` fields, and the migration that would have injected it does not run on a document already at the current `schemaVersion`. Validating such a field only *when present* let a partial (hand- or LLM-authored) object validate clean and then misbehave silently at sim time. **Absent is an ERROR.** Covers the v3 shape fields — `circle.innerRadius/arc/arcMode/arcSpeed`, `cone.arcMode/arcSpeed` (code `missing-shape-field`; absent ⇒ NaN sampling that blanked the layer with no diagnostic) — and the v10 collision fields `killOnCollide`/`minKillSpeed` (code `missing-collision-field`, see E38). Errors carry the JSON path of the missing field, so every gap in one object is reported at once |
| E46 | `trail.colorMode` (PIXEL_TRAILS, v13) | `"replace"` or `"multiply"`; absent is tolerated as `"replace"` (the migration/authoring default); any other present value is an error (code `bad-trail-color-mode`). `"multiply"` scales the gradient rgb by the particle's current render rgb (tint and opacity included); alpha is the same as `"replace"`. Render-only: **zero PRNG draws**, no pool column, no stateHash input. The `"replace"` path keeps the v12 arithmetic exactly, so every existing document is byte-identical (zero golden churn) |
| E47 | `trail.style` (PIXEL_TRAILS, v13) | `"ribbon"` or `"stamps"`; absent is tolerated as `"ribbon"`; any other present value is an error (code `bad-trail-style`). `"stamps"` with `mode: "connect"` is documented-ignored (connect keeps no point history, the E36 precedent): a non-blocking WARNING (code `stamps-connect-ignored`), and the connect ribbon is drawn. Stamps with a flipbook reuse the E18 warning; dissolve does not erode stamps (E25) |
