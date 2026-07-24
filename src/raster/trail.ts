// The per-layer TRAIL pass (MCP_M2_PLAN facts 1-4). Runs BEFORE the sprite pass
// inside the same per-layer loop, so a trail draws UNDER its layer's sprites and
// shares the layer's TEXTURE and BLEND — exactly the pixi adapter's order (the
// trail Mesh is added to the container before the ParticleContainer;
// packages/runtime/src/pixi/renderer.ts ~L258-272).
//
// Per frame (computeRenderState has already filled `buffers`, so the ribbon's
// null-color path reads each particle's current RGBA), we run core's
// mode-appropriate builder to fill the caller-owned TrailGeometry, then walk
// indices[0..indexCount) in triangle triples through fillTriangle. Whatever core
// puts in colors[]/uvs is consumed VERBATIM (V1): colors[] are straight RGBA
// (trailGeometry.ts emitStrip: the trail's own `color` gradient at tT with its
// alpha scaled by the particle alpha, OR the particle's current RGBA when the
// trail has no color); uvs run u = tT (0 at head -> 1 at tail) across v = 0/1,
// spanning the FULL texture. The pixi trail mesh binds the layer's WHOLE texture
// (trailMesh.ts makeTrailView(geom, tex, ...)), NOT a flipbook cell, so the CPU
// pass samples the whole texture with uv in [0,1].
import {
  computeTrailGeometry,
  computeConnectGeometry,
  type TrailGeometry,
  type LayerSim,
  type LayerRenderBuffers,
  type TrailMode,
} from "@particlr/runtime";
import type { PreparedTexture, CellRect } from "./texture.js";
import type { BlendFn } from "./blend.js";
import type { Viewport } from "./sprite.js";
import { fillTriangle } from "./triangle.js";

// Module-level scratch. Rendering is synchronous and single-threaded, and each
// triangle fully consumes V before the next is packed, so this avoids per-
// triangle allocation without any re-entrancy hazard.
const V = new Float32Array(24);
const SAMPLE = new Float32Array(4);

/** Pack vertex `i` of the geometry into scratch slot `slot` (0/1/2): transform
 * its sim-frame position to screen (adding the emitter offset for non-world
 * layers, exactly as the sprite path does), and copy its uv + straight RGBA. */
function packVertex(
  slot: number,
  i: number,
  pos: Float32Array,
  uv: Float32Array,
  col: Float32Array,
  vp: Viewport,
  offX: number,
  offY: number,
): void {
  const o = slot * 8;
  const wx = pos[i * 2]! + offX;
  const wy = pos[i * 2 + 1]! + offY;
  V[o] = (wx - vp.vx) * vp.pxScale;
  V[o + 1] = (wy - vp.vy) * vp.pxScale;
  V[o + 2] = uv[i * 2]!;
  V[o + 3] = uv[i * 2 + 1]!;
  V[o + 4] = col[i * 4]!;
  V[o + 5] = col[i * 4 + 1]!;
  V[o + 6] = col[i * 4 + 2]!;
  V[o + 7] = col[i * 4 + 3]!;
}

/**
 * Rebuild this frame's ribbon geometry into `geom` and rasterize it into `fb`.
 * `offX`/`offY` are the emitter offset for a non-world layer (0 for world),
 * mirroring the sprite quad transform and the pixi trail mesh's position
 * (renderer.ts sync(): world -> (0,0), local -> (emitterX, emitterY)). Call only
 * when the layer is enabled and has live particles (computeRenderState must have
 * run first); an empty ribbon (indexCount 0) draws nothing.
 */
export function drawTrailPass(
  fb: Float32Array,
  W: number,
  H: number,
  tex: PreparedTexture,
  blend: BlendFn,
  geom: TrailGeometry,
  mode: TrailMode,
  ls: LayerSim,
  buffers: LayerRenderBuffers,
  vp: Viewport,
  offX: number,
  offY: number,
): void {
  if (mode === "connect") computeConnectGeometry(ls, buffers, geom);
  else computeTrailGeometry(ls, buffers, geom);
  const ic = geom.indexCount;
  if (ic === 0) return;
  // Whole texture, no flipbook cell (see file header + V1).
  const cell: CellRect = { cx: 0, cy: 0, cw: tex.width, ch: tex.height };
  const pos = geom.positions;
  const uv = geom.uvs;
  const col = geom.colors;
  const idx = geom.indices;
  for (let t = 0; t < ic; t += 3) {
    packVertex(0, idx[t]!, pos, uv, col, vp, offX, offY);
    packVertex(1, idx[t + 1]!, pos, uv, col, vp, offX, offY);
    packVertex(2, idx[t + 2]!, pos, uv, col, vp, offX, offY);
    fillTriangle(fb, W, H, tex, cell, blend, V, SAMPLE);
  }
}
