# Authoring a `.prt` that looks good

This guide is for an agent building a particle effect through this MCP server. It
is not a schema reference — that is `get_reference("format-spec")` (normative) and
`get_reference("schema")` (the JSON Schema). This is the layer of judgement on top:
the numbers, the layer recipes, and the idioms that separate valid JSON from an
effect that reads as fire, or a shield, or a pickup.

Every claim here is drawn from the shipped presets. When in doubt, pull the closest
one with `get_preset("<name>")` and mutate it — the corpus is the ground truth.

## The loop you are in

You have four feedback tools. Author against them, in this order, on every iteration:

1. **`validate_effect`** — parse → migrate → validate against the real pipeline.
   Fix every error before doing anything else; errors are path-anchored and worded
   to act on. Warnings (E43 absent-nullable, E18 trail+flipbook, E10 texture
   fallback) are usually worth fixing too.
2. **`simulate_effect`** — steps the effect deterministically, no rendering. This is
   the cheap loop: run it many times. It tells you peak-live vs capacity (are you
   over budget?), spatial bounds over life (is the effect the size you think?),
   completion time (does a one-shot actually end?), and a statehash. It does **not**
   tell you how anything looks.
3. **`render_effect`** — CPU-rasterizes to PNG frame(s) or a contact sheet. This is
   where you see it. Default is a 16-frame sheet auto-framed over the effect's life.
   Look at the sheet: does the shape read? does it fade out cleanly, or pop?
4. **Iterate.** Change one thing, re-render, compare. Determinism means the same
   seed gives the same frames, so a diff is a real diff.

What the renderer does **not** show you, and you must judge in the editor instead:
the emitter never moves in headless render, so **world-space trails that depend on
emitter motion** (a comet tail shed by a moving source, rocket smoke left behind a
ship) collapse to look like a local layer. Per-particle `trail` ribbons and each
particle's own velocity **do** render — those you can trust here.

**Code layers** (`kind: "code"`, drawn by JavaScript) render only through their
**baked frames** (`baked`, a sprite sheet the particlr editor writes when it exports
the effect): `render_effect` draws the frame for each time as a pixel-sharp quad,
in layer order, with the layer's blend, tint and opacity. **You cannot bake**: these
tools never run a layer's code. A code layer you add has no `baked` and does not
render (one warning); if you edit a layer's `source`, its existing frames are out of
date and `render_effect` still draws them, with a warning. Re-export from the editor
to bake. `simulate_effect` ignores code layers (they hold no particles).

## Iterating efficiently: handles and patches

Resending the whole document to every tool on every iteration is the single biggest
token cost of this loop. Use **session handles** instead:

1. **`open_effect { doc }`** once — it validates the doc and returns a `handle`
   (`"fx-1"`, …). The server keeps the canonical doc; you don't resend it.
2. **`patch_effect { handle, ops }`** to change it — send only the diff. `ops` is a
   short list of RFC 6902 operations (`replace` / `add` / `remove`) addressing fields
   by JSON Pointer. Examples:
   - Nudge one curve key's alpha:
     `{ "op": "replace", "path": "/layers/0/overLifetime/color/keys/2/a", "value": 0 }`
   - Raise a cap: `{ "op": "replace", "path": "/layers/1/emission/maxParticles", "value": 180 }`
   - Append a burst: `{ "op": "add", "path": "/layers/0/emission/bursts/-", "value": { "time": 0.5, "count": 8, "spread": 0, "cycles": 1, "interval": 0, "probability": 1 } }`
   - Drop a module: `{ "op": "remove", "path": "/layers/0/noise" }`
   Patches apply in order and are **all-or-nothing**: if any op has a bad path/index,
   or the patched doc fails validation (e.g. `duration: -1`), nothing is stored and
   the response names the failing op — the handle still holds the last good doc.
3. **`validate_effect` / `simulate_effect` / `render_effect` with `{ handle }`**
   instead of `{ doc }` — same output, no document resend. (`seed`, `frames`,
   `overrunSeconds`, etc. still work alongside a handle.)
4. **`get_effect { handle }`** at the end to pull the canonical text for delivery.

Handles live **only for the current session (the server process)** and do not
survive a reconnect — they are a working buffer, not storage. `get_effect` the final
`.prt` before you finish.

**Loop-seam check for looping effects.** A default contact sheet spans `[0, duration]`,
so it never shows the wrap itself — a pop or gap at the seam stays invisible. As a
final verification for any `looping: true` effect, render across the seam:
`render_effect { handle, overrunSeconds: 0.5 }` extends the frame range to
`duration + 0.5s` (looping docs only; ignored with a warning otherwise). Check that
the frames just before and just after `duration` blend continuously — no sudden empty
frame, no brightness jump.

## The mental model

A `.prt` is one document with `duration` (seconds), `looping`, `seed`, optional
host `params`, and **1–8 `layers`**. A layer is one emitter + one texture + one
blend mode. Each particle is born (sampled once from `initial`), lives for its
`life` seconds evaluated over normalized age `t ∈ [0,1]` (the `overLifetime`
tracks), and dies. Good effects are almost always **several cheap layers stacked**,
not one clever layer.

Units everywhere: **seconds, pixels, degrees (clockwise from +x), pixels/second.**
Colors are RGBA floats in `[0,1]`.

## Typical ranges by effect class

These are the working ranges the corpus lives in. Treat them as a starting box, not
a law — but if you find yourself far outside one, question it.

| Effect class | life (s) | speed (px/s) | size (px) | emission | blend |
|---|---|---|---|---|---|
| Flash / pop (one burst) | 0.08–0.15 | 0 | 46–100 | `bursts:[{count:1}]` | add |
| Fireball / explosion body | 0.4–0.7 | 60–160 | 18–34 | burst 24 | add |
| Fire (continuous) | 0.25–0.8 | 20–110 | 10–40 | rate 34–70/s | add |
| Smoke | 0.8–2.4 | 6–40 | 26–60 | rate 8–20/s | normal |
| Sparks / embers | 0.4–1.1 | 120–520 | 3–9 | burst 16–40 | add |
| Muzzle tongue | 0.1–0.18 | 300–520 | 14–22 | burst 7 | add |
| Aura / glow base | 1.2–2.2 | 0 | 60–120 | rate 3–6/s | add |
| Shimmer / rim motes | 0.4–0.8 | 0 | 4–14 | rate 6–60/s | add |
| Rising motes (magic/heal) | 0.6–1.8 | 25–120 | 2–10 | rate 14–90/s | add |
| Confetti / debris | 1.6–2.4 | 20–60 | 6–12 | burst 18 | normal |
| Rain / snow | 2–3 | 5–16 | 3–16 | rate 12–160/s | normal |
| Fountain / arc | 1–1.4 | 240–420 | 6–10 | burst 22 | add |

Gravity is a per-layer `overLifetime.velocity.gravity` `{x, y}` in px/s². Down is
**+y** (`(0, 420)` = sparks fall, `(0, 900)` = coins fountain and drop). Smoke and
fire use **negative y** to rise (`(0, -80)` to `(0, -120)`). Aura motes drift with
near-zero gravity.

`maxParticles` must comfortably exceed the peak live count, or spawns are dropped
silently (E7) and `simulate_effect` reports `peak == capacity`. Rule of thumb for a
continuous layer: `maxParticles ≥ rate × maxLife × 1.3`. For a burst layer: a little
over the burst `count`. The corpus runs 2–180.

## Emission shapes

The `shape.kind` decides where particles are born and (for some) their launch
direction. Pick by the silhouette you want:

- **`point`** — all from one spot; direction is random or driven by speed + gravity.
  The workhorse for flashes, glows, and fountains-from-a-nozzle (`explosion` flash,
  every `base-glow`).
- **`circle`** — a disc of `radius`. `innerRadius > 0` makes a **donut** (ring
  emission — shockwaves, portals). `arc` (degrees) + `arcMode` sweep a partial ring:
  `arcMode:"burstSpread"` fans a burst's `count` evenly around the arc (a clean
  radial ring), `"loop"`/`"pingPong"` sweep over time. `shield-shimmer` rim,
  `magic-burst` swirl, `portal` ring all emit from circles.
- **`cone`** — a directional spray within `spread` degrees about `direction`. Fire,
  rocket exhaust, muzzle tongues, coin fountains — anything that shoots one way.
- **`rect`** / **`edge`** — a filled box / a line. `edge` is the confetti and
  rain/snow emitter (a horizontal line across the top of the scene). `rect` fills an
  area (healing motes rising from a footprint).
- **`polyline`** — a multi-segment path (v10); `smoothing` (v12) bends it through its
  points. For effects that trace a shape (a rune, a wound outline).
- **`texture`** — spawns from an embedded alpha mask, weighted by alpha. For emitting
  in the shape of a logo or sprite.

`emitFrom: "volume"` fills the shape; `"surface"` emits from its border (a ring
instead of a disc, a shell instead of a box).

## Space: `local` vs `world`

Every layer picks the frame it simulates in:

- **`local`** (default) — particles are welded to the effect origin; move the emitter
  and the whole layer moves rigidly with it. Use for effects **attached to a source**:
  a muzzle flash, an aura around a character, a torch flame.
- **`world`** — particles spawn at the emitter's current position then simulate
  independently, so a moving emitter **leaves them behind** — that is the trail. Use
  for flamethrowers, rocket smoke, comet tails, dust off a moving car (`fireball` and
  `rocket-exhaust` put their smoke/embers in `world`).

Remember the headless caveat above: the render harness keeps the emitter still, so
`local` and `world` look identical here — the difference only shows once a host moves
the emitter. Author world-space motion trails by intent and confirm them in the
editor.

## Velocity stretch and by-speed (`render`, `bySpeed`)

Fast small particles look better as streaks than dots. The `render` module
stretches a sprite along its motion: `render: { align:"velocity", speedScale,
minStretch, maxStretch }` turns embers, sparks, and shards into speed-scaled
streaks (`fireball` embers, `rocket-exhaust`, `teleport-flash` implode,
`coin-fountain` glints, `portal` pull all use it). Pair it with the `spark`
texture. `bySpeed` remaps size/color/rotation by speed instead — `sparks` and
`shockwave-ring` use it to brighten fast particles. Both cost nothing at authoring
time and add a lot of life to motion.

`noise` (a curl-field perturbation) is the other cheap realism win — it makes flame
edges flicker and smoke wander (`fire`, `smoke`, `torch-flame`, `snow`). Keep
`strength` modest (a bounded position wobble, not acceleration) so nothing flies
apart.

## Blend modes: which, and why

- **`add`** — the default for anything that emits light: fire, sparks, glows,
  magic, energy, flashes. Colors accumulate toward white; overlaps get brighter.
  Almost every "glowy" layer in the corpus is `add`. Additive layers **disappear on
  a white background** — render them on the default checker or a dark solid, and
  expect them to look their best over dark game scenes.
- **`normal`** — for anything opaque or smoke-like: smoke, confetti, snow, rain,
  debris. Alpha-over compositing, no brightening. Smoke is **always** `normal` (add
  smoke turns to fog-glow).
- **`screen`** — a softer lighten than `add`; overlaps brighten but saturate less
  harshly. Reach for it when stacked `add` blows out to pure white.
- **`multiply`** — darkens what's behind (shadow puffs, soot, tint-down). Rare.
- **`erase`** — subtracts alpha from the layers beneath it in the same effect (dst ·
  (1 − src.a)), punching holes. A specialist tool for mask-and-reveal looks; do not
  reach for it by default.

A reliable instinct: **light → `add`, matter → `normal`.**

## Layer composition: the anatomy patterns

The corpus is built from a handful of repeated skeletons. Learn these; most briefs
are a re-skin of one.

**Explosion = flash + body + smoke** (`get_preset("explosion")`). Three layers:
a single-burst white **flash** (point, life 0.15, size 140, `add`, size curve
`[0:1, 1:0.2]`), a 24-particle **fireball** (circle, hot gradient
white→orange→dark-transparent, shrinking to 0), and a continuous **smoke** layer
(`normal`, rising, low alpha). `muzzle-flash`, `sparks`, `coin-fountain`, and
`magic-burst` all add a burst-`flash` layer the same way — a bright, sub-0.15s point
pop is the universal "impact" primer.

**Fire = core + flames + embers** (`get_preset("fire")`). A tight bright **core**,
a wider **cone of flames** with `noise` for flicker, and a few fast **embers** on
the `spark` texture rising out the top. All `add`, all negative-y gravity. `noise`
(a curl field) is what makes flame edges dance — `torch-flame` and `smoke` use it
the same way.

**Aura / status = rising motes + glints + base glow** (`get_preset("healing-aura")`,
`magic-burst`, `portal`, `shield-shimmer`). A big, very-low-alpha **base glow** at
the origin (point, size 70–120, peak alpha 0.15–0.3, gentle bell size curve
`[0:0.7, 0.5:1, 1:0.7]`) reads as ambient light; small bright **motes/glints** on
top give it life. This is the pattern for the two dogfood briefs.

**Trailing projectile = head + trail + dust** (`get_preset("comet")`). A moving head
with a per-particle `trail`, a soft `core-glow`, and fine `sparkle-dust`.

Order matters: **layers composite in document order, first behind last.** Put base
glows first, bright cores and flashes last so they sit on top.

## Curve & gradient idioms

The two tracks you tune most are `overLifetime.size` (a multiplier on the spawn
size) and `overLifetime.color` (the RGBA gradient over life). A few shapes recur:

- **Always fade alpha to 0 at `t: 1`.** Every gradient in the corpus ends on
  `a: 0`. A particle that reaches full life at non-zero alpha **pops out of
  existence** — you will see hard-edged squares/circles blink off in the last
  render frames. This is the single most common look bug.
- **Ramp-in for soft births.** Many `add` layers also start at `a: 0` and rise to a
  peak (`shield-shimmer` rim: `[0:a0, 0.2:a0.9, 0.8:a0.9, 1:a0]`, snow, healing
  motes). Particles fade in and out — no pop at either end.
- **Bright-core start for impacts.** Flashes/fireballs start at `a: 1` full white
  and only fade (`explosion` flash `[0:rgba(1,1,0.9,1), 1:rgba(1,0.8,0.4,0)]`).
- **Hot-to-cool color travel.** Fire/spark gradients move white → yellow → orange →
  dark red as they cool: `[0:(1,1,0.95), 0.4:(1,0.35,0.08), 1:(0.4,0.05,0)]`.
- **Size curves:**
  - Shrink to nothing — sparks, fireball debris: `[0:1, 1:0]`.
  - Grow — smoke expands as it dissipates: `[0:0.5, 1:1.6]`.
  - Grow-and-fade flash — `[0:0.5, 1:1.5]` or `[0:1, 1:0.2]`.
  - Pop-in then settle — sparkle/pickup: `[0:0, 0.3:1, 1:0]` (born tiny, snap to
    full, shrink out).
  - Bell — fire core holds mid-life: `[0:0.9, 0.3:1, 1:0.3]`.

Keys take an optional `ease`; linear is the default and is fine for most work.

**Per-particle variety** comes from `range` init modes (`life`, `speed`, `size`
all sampled per particle) and from `startColor` (`palette` picks one of N colors
per particle — use it for confetti/glints variety; `hueJitter` rotates hue per
particle). Uniform particles look mechanical; a `±30%` range on size and speed
reads as natural.

## Trail recipes

A `trail` module turns a layer's particles into ribbons. Two modes:

- **`perParticle`** (`get_preset("comet")` head layer) — each particle drags its own
  ribbon of its last `maxPoints` positions. Recipe: `maxPoints: 20`,
  `minVertexDistance` a few px, `width` a curve that tapers head→tail
  (`[0:9, 1:0]`), `color` a gradient whose alpha fades to 0 along the ribbon
  (`[0:a0.9, 0.5:a0.5, 1:a0]`). `null` color makes the ribbon wear the particle's
  own current color. Best on `add` for glowing tails. `teleport-flash` shards use a
  short punchy version (`maxPoints: 8`, `width [0:4, 1:0]`).
- **`connect`** (`get_preset("plasma-arc")` arc layer) — ONE ribbon threaded through
  **all live particles** of the layer, oldest→newest: a lightning bolt, energy beam,
  chain. `maxPoints`/`minVertexDistance` are ignored in this mode. Recipe: a handful
  of fast particles (speed 120–160) on a cone or circle, `noise` for the writhe, and
  a `width` curve that's fat in the middle (`[0:22, 0.6:14, 1:5]`). Fewer than 2 live
  particles → no ribbon, so keep the emission rate up.

Two v13 fields change how a trail looks. `style: "stamps"` (default `"ribbon"`)
draws one hard copy of the particle's texture per stored point instead of a
ribbon. `colorMode: "multiply"` (default `"replace"`) multiplies the trail
gradient's rgb by the particle's current colour, so a trail keeps the particle's
colour and per-instance tint while the gradient's alpha fades it.

**Pixel trail** (crisp, tinted, fading copies for pixel-art games):

- `texture`: an opaque white square user texture (for example a 4x4 white PNG);
  `blend: "normal"`; a small particle `size` (1 to 3 px).
- `trail`: `mode: "perParticle"`, `style: "stamps"`, `colorMode: "multiply"`,
  `maxPoints` 3 to 6, `minVertexDistance` about one particle size, and `color` a
  white gradient whose alpha runs 1 to 0 (`[0:#ffffff a1, 1:#ffffff a0]`).
  `width` is ignored for stamps.
- Per-instance tint: declare a colour param and point the layer's `tintParam` at
  it; the stamps pick up the tint through `colorMode: "multiply"`.
- Stamps are square at the particle's size and take its rotation, but not its
  aspect, speed stretch or flips.

A trail records at most one point per sim step (when the particle has moved at
least `minVertexDistance`), so its length in time is at most `maxPoints` steps
and depends on the host's step rate: the same document gives a shorter trail in
time when the host steps at 144 Hz than at 60 Hz.

Trails ignore flipbook frames (validator warns, E18) and are not eroded by dissolve
(E25). The trail shares its layer's texture and blend and draws **under** that
layer's sprites.

## Host parameters (the "one `.prt`, N instances" pattern)

`params` at the document root declares named knobs a game tunes per instance via
`Effect.setParam(name, value)` — no document editing. Each knob's **identity value
is `1`**: a param at 1 multiplies by exactly 1, so declaring params never changes
the authored look. Seven scalar knobs are bindable (see the format-spec binding
table), plus a `color` param via `tintParam`.

**Thrust-throttle example.** A rocket exhaust that scales with throttle: declare
`params: [{ kind:"scalar", name:"thrust", default:1, min:0, max:1.5 }]`, then bind
the flame layer's `emission.rateOverTimeParam: "thrust"` (fewer particles at idle)
and `initial.speedParam: "thrust"` (shorter flame at idle). One `.prt`, and the game
drives `setParam("thrust", 0.2..1.5)` from the throttle. `initial.sizeParam`,
`overLifetime.velocity.gravityParam`, and the layer-level `opacityParam` bind the
same way. `magic-burst` ships a `color` param (`tintParam`) so one burst re-skins to
any spell school.

Because identity is 1/white, **an effect with params still renders and validates
exactly as authored** — the render you see is the `default`-valued instance.

## Perceived continuity: a band is many dim particles, not few bright ones

A continuous-looking shape — a beam, a rim, a dome membrane, a ribbon of energy —
is an **optical sum of many overlapping particles**, not a handful of big bright
ones. This is the trap `simulate_effect` cannot see: it reports perfectly healthy
counts and bounds while `render_effect` shows **beads on a string** — a dotted line
of separate blobs where you wanted a solid band.

The diagnosis rule: if simulate looks fine but the render reads as discrete dots,
you have too few particles each too bright. **Raise the emission rate (more, closer
particles) and lower the per-particle alpha and/or size** so their overlap sums back
to the target brightness. Ten particles at `a: 0.15` packed edge-to-edge read as one
smooth glowing band; three at `a: 0.8` read as three dots. This is exactly how the
aura base-glow pattern works (many low-alpha `add` sprites), and it is the fix for
domes, shields, beams, and any effect that must look like a surface rather than a
scatter.

## Common mistakes — and the feedback signal each gives

Each of these is something the loop will tell you, if you read it:

- **Gradient ends at non-zero alpha.** `validate`/`simulate` pass clean; **`render`**
  shows particles blinking off as hard shapes in the last frames. Fix: end every
  gradient on `a: 0`.
- **`maxParticles` too low.** `simulate_effect` reports `peak == capacity` (an
  over-budget warning) and the effect looks thinner than the rate implies. Fix:
  raise the cap to `rate × maxLife × 1.3`.
- **Additive effect invisible.** `render` on a light/`transparent` background shows
  almost nothing. Additive light needs darkness — render on the default checker or a
  dark hex bg, and design for dark game scenes.
- **No motion, everything piled at the origin.** `simulate` bounds are near-zero;
  `render` shows one blob. Fix: give `initial.speed` a nonzero `range`, add gravity,
  or a `cone`/`circle` shape with radius.
- **One-shot that never ends.** `looping:false` but `simulate_effect` reports
  `completionTime: null` — a layer still emits forever (a nonzero `rateOverTime`).
  Fix: one-shots should emit via `bursts`, with `rateOverTime: {mode:"constant",
  value:0}`.
- **Schema too new.** `validate_effect` error E11 "refuse to open … newer
  schemaVersion". Set `schemaVersion` to what the schema reports (currently 12);
  older versions migrate forward automatically.
- **Absent nullable field.** `validate` E43 warning (`absent-nullable`). The
  canonical "off" value is explicit `null`, not a missing key. Emit `null`.
- **Bad texture value.** `validate` E44 at `textures.<name>`: a texture must be a
  `data:image/<subtype>;base64,…` data URL (a `.prt` is self-contained — no paths,
  no URLs). Or just use a builtin ref: `circle-soft`, `circle-hard`, `square`,
  `spark`, `smoke`.
- **`randomBetweenCurves` rejected.** `validate` E28 — that track mode is valid only
  on the eight per-particle over-life tracks, never on `emission.rateOverTime` or a
  constant/curve-only track.
- **Trail + flipbook on one layer.** `validate` E18 warning — the ribbon samples the
  whole texture along its length and ignores frames. Drop one or the other.
- **Duration or life at zero.** `validate` E13 (`duration` floor 0.05s) / a life of 0
  never renders. Give real positive times.

## A minimal skeleton to start from

Rather than write JSON from scratch, start from the nearest preset. But when you do
need a bare layer, this is the shape (fill the ellipses; `null` every off module):

```jsonc
{
  "schemaVersion": 12,
  "meta": { "name": "My Effect", "createdWith": "particlr@0.x", "notes": "" },
  "duration": 1.0, "looping": true, "seed": 1337, "params": [],
  "layers": [{
    "id": "l1", "name": "core", "enabled": true, "blend": "add",
    "texture": { "ref": "circle-soft", "frames": null },
    "emission": { "rateOverTime": {"mode":"constant","value":0}, "rateOverDistance": null,
      "bursts": [{"time":0,"count":24,"spread":0,"cycles":1,"interval":0,"probability":1}],
      "delay": 0, "prewarm": false, "maxParticles": 64 },
    "shape": { "kind": "circle", "radius": 6, "innerRadius": 0, "arc": 360,
      "arcMode": "random", "arcSpeed": 1, "emitFrom": "volume" },
    "space": "local", "inheritVelocity": 0, "attractorInfluence": 0,
    "initial": { "life": {"mode":"range","min":0.4,"max":0.7},
      "speed": {"mode":"range","min":60,"max":160},
      "size": {"mode":"range","min":18,"max":34},
      "rotation": {"mode":"constant","value":0},
      "angularVelocity": {"mode":"constant","value":0} },
    "overLifetime": {
      "size": {"mode":"curve","keys":[{"t":0,"v":1},{"t":1,"v":0}]},
      "color": {"keys":[
        {"t":0,"r":1,"g":0.9,"b":0.5,"a":1},
        {"t":0.4,"r":1,"g":0.35,"b":0.08,"a":1},
        {"t":1,"r":0.4,"g":0.05,"b":0,"a":0}]},
      "rotation": null,
      "velocity": { "gravity": {"x":0,"y":40}, "drag": null, "speedMultiplier": null,
        "x": null, "y": null, "orbital": null, "radial": null } },
    "limitVelocity": null, "noise": null, "bySpeed": null, "startColor": null,
    "randomFlip": null, "render": null, "dissolve": null, "collision": null,
    "attractor": null, "subEmitters": null, "trail": null
  }]
}
```

Validate it, simulate it (check the peak count and bounds), render it, then layer a
smoke or a flash on top. Build up; don't perfect one layer.
