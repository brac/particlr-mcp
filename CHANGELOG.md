# Changelog — @particlr/mcp

## 0.2.0 — 2026-08-15 (unreleased at time of writing)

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
