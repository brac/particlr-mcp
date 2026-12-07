# Changelog — @particlr/mcp

## 0.6.0 — prepared 2026-12-07 (not yet published)

### Added

- The code-layer preset pack: 17 CC0 presets whose effects are drawn by code
  layers, authored clean-room. `list_presets` and `get_preset` now serve 88
  presets, up from 71: arcane-sigil, brazier-flame, collect-pop, frost-nova,
  heal-ring, ice-crystal, impact-flare, laser-bolt, loot-pillar,
  plasma-blast, saw-disc, spell-charge, spirit-fire, storm-strike, sunburst,
  void-rift and xp-orb.
- Each pack preset ships with its code layers already baked, so the text
  `get_preset` returns carries `baked` frames and `render_effect` draws them.
  The bake follows the editor export's rules (grid, frame times, seed, param
  defaults, palette, and the editor worker's strict compile and lockdown).

### Changed

- `teleport-flash` preset notes: an em dash replaced with a colon.
- Tool text and README count 88 presets.

### Internal

- `scripts/sync-assets.mjs` bakes every enabled code layer as it copies a
  preset into `assets/presets`, and fails on a frame cap, a draw error or an
  oversized sheet rather than ship a different bake. Emitter-only presets are
  still copied byte for byte.
- New tests: a drift test (synced code presets equal the source once `baked`
  is stripped, and each baked layer's fingerprint matches its source), and a
  size test holding every bundled preset to 100 KB of raw bytes.

## 0.5.0 — 2026-12-01

### Changed

- Depends on `@particlr/runtime@^0.11.0` (schemaVersion 15, baked frames on
  code layers).
- `render_effect` draws a code layer's baked frame as one nearest-sampled quad
  at its document index, with the layer's blend, tint and opacity and the
  frame chosen by `bakedFrameIndex`; auto-framing includes the quad. A code
  layer without baked frames is still skipped with a warning. The warnings
  match the runtime adapters.
- Tool text says baked code layers render and that agents cannot bake (baking
  runs the code in the editor's worker). `simulate_effect` still skips code
  layers (they have no particles).

## 0.4.0 — 2026-11-30

### Changed

- Depends on `@particlr/runtime@^0.10.0` (schemaVersion 14, code layers).
- `render_effect` and `simulate_effect` skip code layers with a warning.

### Fixed

- `render_effect` decodes 8-bit grayscale (colour type 0) and gray+alpha
  (colour type 4) PNG textures. It used to reject them, which made the
  bundled `blast-anim` preset fail to render. Palette PNGs are still
  rejected.

## 0.3.1 — 2026-11-13

Metadata only. No behaviour change.

### Changed

- `package.json` and `server.json` now carry `repository` and `bugs`
  pointing at the public source mirror, https://github.com/brac/particlr-mcp.
- The package builds and tests standalone from its own `assets/` copy and
  `tsconfig.base.json`, so the mirror is self-contained.

## 0.3.0 — 2026-11-02

### Changed

- Depends on `@particlr/runtime@^0.9.0` (schemaVersion 13, pixel trails).
- `render_effect` draws stamp trails: the rasterizer sizes its buffers through
  `makeTrailGeometryFor`. The authoring guide gains a pixel-trail recipe.

## 0.2.1 — 2026-10-19

Dependency refresh. No tool or schema-surface changes in the server itself.

### Changed

- Depends on `@particlr/runtime@^0.8.0` (was `^0.6.0`). The old range
  resolved a stale nested published copy of the runtime, so the tools
  validated against an older `.prt` schema than the current runtime ships.
- `@modelcontextprotocol/sdk` 1.29.0 to 1.32.1, which clears the SDK's high
  advisory. `npm audit fix` also cleared the transitive hono, qs, proxy-addr,
  fast-uri, ip-address and xmldom findings. The server is stdio-only, so the
  HTTP-layer advisories were not reachable in its use. The declared range
  is now `^1.32.1`, so a fresh install cannot resolve the advisory version.

## 0.2.0 — 2026-08-15

Hardening release from the 2026-08-15 adversarial audit. **Contains a
security fix — update as soon as it is published.**

### Security

- `patch_effect` rejects JSON-Pointer paths that traverse `__proto__` /
  `constructor` / `prototype` (prototype pollution via a crafted pointer,
  audit R-1).

### Fixed

- Render/simulate tool inputs are bounded (dimensions, frame counts, output
  budgets) so a hostile or confused caller cannot OOM the server process
  (R-4..R-8).
- PNG decode is bounded before allocation (R-8).
- The rasterizer clamps flipbook taps to integer texels (R-3 — subpixel taps
  bled neighboring flipbook cells into rendered frames).

### Changed

- Depends on `@particlr/runtime@^0.6.0` (must be published first).

## 0.1.0

Initial release: MCP server exposing preset browsing, effect patching, and
headless render/simulate tools over the particlr runtime.
