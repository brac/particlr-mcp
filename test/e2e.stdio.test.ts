// THE SEAM GATE. Spawns the BUILT bin (a separate process) via the SDK's own
// Client + StdioClientTransport and exercises the entrypoint seam end to end:
// tool listing, every tool (happy + one error path), both resources, and
// cross-process determinism (kill the server, spawn a fresh one, identical
// statehash). The built bin resolves @particlr/runtime to its dist across the
// process boundary — vitest's source alias does NOT cross it — so both packages
// must be built first. Producing that build is NOT this test's job (H-3): a test
// that shells out to `npm run build` is non-hermetic (copy-assets.mjs rm -rf's
// dist/assets first, so an interrupted run leaves the bin without its preset
// corpus) and silently becomes the repo's real build step. `beforeAll` now only
// ASSERTS the artifacts, naming the command to run when they are missing.
// Corollary: the bin under test is whatever `npm run build` last produced, so
// rebuild after editing packages/mcp/src — CI always builds fresh in its own
// step immediately before `npm test`.
import { describe, it, expect, beforeAll } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { decodePng } from "../src/png/decode.js";

interface ImageBlock {
  type: string;
  data: string;
  mimeType: string;
}

const testDir = dirname(fileURLToPath(import.meta.url));
const presetsDir = resolve(testDir, "..", "assets", "presets"); // the package's synced corpus
const binPath = resolve(testDir, "..", "dist", "index.js");
const builtPresetsDir = resolve(testDir, "..", "dist", "assets", "presets");
const explosionText = readFileSync(resolve(presetsDir, "explosion.prt"), "utf8");
// A trail-bearing doc (perParticle ribbon) passed AS a doc string to the built bin —
// exercises the M2 trail pass across the process boundary.
const cometText = readFileSync(resolve(testDir, "fixtures", "comet.prt"), "utf8");
// A looping doc (shield-shimmer, duration 2.5) for the M2.5 loop-seam overrun, and a
// non-looping doc (dust-puff) for the ignored-with-warning branch.
const shieldText = readFileSync(resolve(presetsDir, "shield-shimmer.prt"), "utf8");
const shieldDuration = (JSON.parse(shieldText) as { duration: number }).duration;
const dustPuffText = readFileSync(resolve(presetsDir, "dust-puff.prt"), "utf8");
const dustPuffDuration = (JSON.parse(dustPuffText) as { duration: number }).duration;

async function connect(): Promise<Client> {
  const transport = new StdioClientTransport({ command: process.execPath, args: [binPath] });
  const client = new Client({ name: "e2e-client", version: "0.0.0" });
  await client.connect(transport);
  return client;
}

// The build is a PRECONDITION, not a fixture. Each check names `npm run build`
// so a clean checkout fails here with an instruction instead of a mystery
// ECONNRESET from a bin that does not exist. The asset check is not redundant
// with the bin check: copy-assets.mjs deletes dist/assets before repopulating
// it, so a build interrupted mid-copy leaves index.js present and the corpus
// short — the exact state that used to produce baffling get_preset failures.
beforeAll(() => {
  const buildHint = "Run `npm run build` first (at the repo root in the monorepo; CI does this in its own step).";
  // Resolve the runtime through node's resolver (not vitest's source alias),
  // which finds what the spawned bin will load: the workspace symlink to a
  // built dist in the monorepo, the registry package in a standalone checkout.
  // The runtime's "." export has only an `import` condition, so require.resolve
  // cannot resolve it directly; resolve the schema subpath (exported without
  // conditions, and itself read by the bin) and expect index.js beside it.
  let runtimeEntry: string | null = null;
  try {
    const schema = createRequire(import.meta.url).resolve("@particlr/runtime/particle.schema.json");
    runtimeEntry = resolve(dirname(schema), "index.js");
  } catch {
    runtimeEntry = null;
  }
  expect(
    runtimeEntry !== null && existsSync(runtimeEntry),
    `@particlr/runtime does not resolve to a built entry (${runtimeEntry ?? "unresolved"}). ${buildHint}`,
  ).toBe(true);
  expect(
    existsSync(binPath),
    `@particlr/mcp bin is not built (${binPath} missing). ${buildHint}`,
  ).toBe(true);
  const sourcePresets = readdirSync(presetsDir).filter((f) => f.endsWith(".prt"));
  const builtPresets = existsSync(builtPresetsDir)
    ? readdirSync(builtPresetsDir).filter((f) => f.endsWith(".prt"))
    : [];
  expect(
    builtPresets.length,
    `The built bin's preset corpus is stale or incomplete (${builtPresets.length} in dist/assets/presets, ${sourcePresets.length} in assets/presets/). ${buildHint}`,
  ).toBe(sourcePresets.length);
});

describe("stdio e2e (built bin over the SDK client)", () => {
  it("lists exactly the nine tools (six feedback + open/patch/get_effect)", async () => {
    const client = await connect();
    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name).sort();
      expect(names).toEqual([
        "get_effect",
        "get_preset",
        "get_reference",
        "list_presets",
        "open_effect",
        "patch_effect",
        "render_effect",
        "simulate_effect",
        "validate_effect",
      ]);
    } finally {
      await client.close();
    }
  });

  it("calls every tool (happy + error path) and reads both resources", async () => {
    const client = await connect();
    try {
      // validate — happy + error
      const vOk = await client.callTool({ name: "validate_effect", arguments: { doc: explosionText } });
      expect((vOk.structuredContent as { ok: boolean }).ok).toBe(true);
      const vErr = await client.callTool({ name: "validate_effect", arguments: { doc: "{not json" } });
      expect(vErr.isError).toBe(true);

      // simulate — happy + error
      const sOk = await client.callTool({ name: "simulate_effect", arguments: { doc: explosionText, seed: 7, duration: 1 } });
      expect((sOk.structuredContent as { statehash: string }).statehash).toMatch(/^[0-9a-f]{8}$/);
      const sErr = await client.callTool({ name: "simulate_effect", arguments: { doc: "{}" } });
      expect(sErr.isError).toBe(true);

      // list_presets — happy
      const lp = await client.callTool({ name: "list_presets", arguments: {} });
      expect((lp.structuredContent as { presets: unknown[] }).presets.length).toBe(71);

      // get_preset — happy + error
      const gp = await client.callTool({ name: "get_preset", arguments: { name: "explosion" } });
      expect((gp.structuredContent as { name: string }).name).toBe("explosion");
      const gpErr = await client.callTool({ name: "get_preset", arguments: { name: "nope" } });
      expect(gpErr.isError).toBe(true);

      // get_reference — happy (format-spec + schema + authoring-guide); invalid rejected
      const grSpec = await client.callTool({ name: "get_reference", arguments: { topic: "format-spec" } });
      expect((grSpec.structuredContent as { text: string }).text).toContain("FORMAT_SPEC");
      const grSchema = await client.callTool({ name: "get_reference", arguments: { topic: "schema" } });
      expect((grSchema.structuredContent as { text: string }).text).toContain("schemaVersion");
      const grGuide = await client.callTool({ name: "get_reference", arguments: { topic: "authoring-guide" } });
      const guideText = (grGuide.structuredContent as { text: string; format: string }).text;
      expect(guideText).toContain("Authoring a `.prt`");
      expect((grGuide.structuredContent as { format: string }).format).toBe("markdown");
      // An out-of-enum topic is rejected by the SDK's input validation as an
      // error result (not a thrown promise).
      const grErr = await client.callTool({ name: "get_reference", arguments: { topic: "bogus" } });
      expect(grErr.isError).toBe(true);

      // resources — all three
      const { resources } = await client.listResources();
      const uris = resources.map((r) => r.uri).sort();
      expect(uris).toEqual([
        "particlr://docs/authoring-guide",
        "particlr://docs/format-spec",
        "particlr://schema/particle",
      ]);
      const specRes = await client.readResource({ uri: "particlr://docs/format-spec" });
      expect((specRes.contents[0] as { text: string }).text).toContain("FORMAT_SPEC");
      const schemaRes = await client.readResource({ uri: "particlr://schema/particle" });
      expect((schemaRes.contents[0] as { text: string }).text).toContain("schemaVersion");
      const guideRes = await client.readResource({ uri: "particlr://docs/authoring-guide" });
      expect((guideRes.contents[0] as { text: string }).text).toContain("Authoring a `.prt`");
    } finally {
      await client.close();
    }
  });

  it("is deterministic across a fresh process: same simulate call ⇒ identical statehash", async () => {
    const args = { name: "simulate_effect", arguments: { doc: explosionText, seed: 99, duration: 2 } };

    const c1 = await connect();
    let hash1: string;
    try {
      const r1 = await c1.callTool(args);
      hash1 = (r1.structuredContent as { statehash: string }).statehash;
    } finally {
      await c1.close(); // kills the first server process
    }

    const c2 = await connect();
    let hash2: string;
    try {
      const r2 = await c2.callTool(args);
      hash2 = (r2.structuredContent as { statehash: string }).statehash;
    } finally {
      await c2.close();
    }

    expect(hash1).toMatch(/^[0-9a-f]{8}$/);
    expect(hash2).toBe(hash1);
  });

  it("render_effect returns a decodable default contact sheet with the documented grid", async () => {
    const client = await connect();
    try {
      const res = await client.callTool({ name: "render_effect", arguments: { doc: explosionText, seed: 7 } });
      expect(res.isError).toBeFalsy();
      const sc = res.structuredContent as {
        layout: string;
        imageCount: number;
        grid: { cols: number; rows: number };
        snappedTimes: number[];
        frameWidth: number;
        frameHeight: number;
      };
      expect(sc.layout).toBe("sheet");
      expect(sc.imageCount).toBe(1);
      expect(sc.snappedTimes.length).toBe(16); // default 16 frames
      expect(sc.grid).toEqual({ cols: 4, rows: 4 }); // ceil(sqrt(16)) = 4
      const images = (res.content as unknown[]).filter((c): c is ImageBlock => (c as ImageBlock).type === "image");
      expect(images.length).toBe(1);
      expect(images[0]!.mimeType).toBe("image/png");
      // Decode with OUR decoder — the sheet is 4·frameW × 4·frameH.
      const png = decodePng(new Uint8Array(Buffer.from(images[0]!.data, "base64")));
      expect(png.width).toBe(sc.grid.cols * sc.frameWidth);
      expect(png.height).toBe(sc.grid.rows * sc.frameHeight);
    } finally {
      await client.close();
    }
  });

  it("render_effect rasterizes a trail-bearing preset (comet): decodable PNG + cross-process stable hash", async () => {
    const args = { name: "render_effect", arguments: { doc: cometText, seed: 909, frames: 4, width: 96, height: 96 } };

    const c1 = await connect();
    let hash1: string;
    let png1: string;
    try {
      const r1 = await c1.callTool(args);
      expect(r1.isError).toBeFalsy();
      hash1 = (r1.structuredContent as { renderHash: string }).renderHash;
      png1 = (r1.content as ImageBlock[]).find((c) => c.type === "image")!.data;
    } finally {
      await c1.close();
    }
    // Decodes with our own PNG decoder (a real image came back).
    const png = decodePng(new Uint8Array(Buffer.from(png1, "base64")));
    expect(png.width).toBeGreaterThan(0);
    expect(png.height).toBeGreaterThan(0);

    const c2 = await connect();
    let hash2: string;
    try {
      const r2 = await c2.callTool(args);
      hash2 = (r2.structuredContent as { renderHash: string }).renderHash;
    } finally {
      await c2.close();
    }
    expect(hash1).toMatch(/^[0-9a-f]{8}$/);
    expect(hash2).toBe(hash1); // the trail pass is deterministic across processes
  });

  it("render_effect renderHash AND PNG bytes are identical across two fresh processes", async () => {
    const args = { name: "render_effect", arguments: { doc: explosionText, seed: 42, frames: 4, width: 96, height: 96 } };

    const c1 = await connect();
    let hash1: string;
    let png1: string;
    try {
      const r1 = await c1.callTool(args);
      hash1 = (r1.structuredContent as { renderHash: string }).renderHash;
      png1 = (r1.content as ImageBlock[]).find((c) => c.type === "image")!.data;
    } finally {
      await c1.close();
    }

    const c2 = await connect();
    let hash2: string;
    let png2: string;
    try {
      const r2 = await c2.callTool(args);
      hash2 = (r2.structuredContent as { renderHash: string }).renderHash;
      png2 = (r2.content as ImageBlock[]).find((c) => c.type === "image")!.data;
    } finally {
      await c2.close();
    }

    expect(hash1).toMatch(/^[0-9a-f]{8}$/);
    expect(hash2).toBe(hash1);
    // Same machine, same Node major ⇒ byte-identical PNG (valid per fact 4/5).
    expect(png2).toBe(png1);
  });
});

interface OpenResult {
  handle: string | null;
  ok: boolean;
  errors: { path: string; message: string }[];
}

describe("session handles + loop seam (M2.5, through the real stdio child)", () => {
  it("open_effect handle path is identity-preserving: simulate{handle} statehash == simulate{doc}", async () => {
    const client = await connect();
    try {
      const opened = await client.callTool({ name: "open_effect", arguments: { doc: explosionText } });
      expect(opened.isError).toBeFalsy();
      const handle = (opened.structuredContent as OpenResult).handle;
      expect(handle).toMatch(/^fx-\d+$/);

      const args = { seed: 7, duration: 1 };
      const byHandle = await client.callTool({ name: "simulate_effect", arguments: { handle, ...args } });
      const byDoc = await client.callTool({ name: "simulate_effect", arguments: { doc: explosionText, ...args } });
      const h1 = (byHandle.structuredContent as { statehash: string }).statehash;
      const h2 = (byDoc.structuredContent as { statehash: string }).statehash;
      expect(h1).toMatch(/^[0-9a-f]{8}$/);
      expect(h2).toBe(h1);
    } finally {
      await client.close();
    }
  });

  it("patch_effect one-leaf change: get_effect shows it and the statehash moves", async () => {
    const client = await connect();
    try {
      const opened = await client.callTool({ name: "open_effect", arguments: { doc: explosionText } });
      const handle = (opened.structuredContent as OpenResult).handle!;

      // Pre-patch statehash uses the doc's OWN seed (no override) so the seed change bites.
      const pre = await client.callTool({ name: "simulate_effect", arguments: { handle, duration: 1 } });
      const preHash = (pre.structuredContent as { statehash: string }).statehash;

      const patched = await client.callTool({
        name: "patch_effect",
        arguments: { handle, ops: [{ op: "replace", path: "/seed", value: 424242 }] },
      });
      expect(patched.isError).toBeFalsy();
      expect((patched.structuredContent as OpenResult).ok).toBe(true);

      const got = await client.callTool({ name: "get_effect", arguments: { handle } });
      const doc = (got.structuredContent as { doc: string }).doc;
      expect(doc).toContain("424242"); // the change is in the stored canonical doc

      const post = await client.callTool({ name: "simulate_effect", arguments: { handle, duration: 1 } });
      const postHash = (post.structuredContent as { statehash: string }).statehash;
      expect(postHash).not.toBe(preHash); // a different seed ⇒ a different final state
    } finally {
      await client.close();
    }
  });

  it("rollback: a bad-path op errors on its op index and leaves the stored doc unchanged", async () => {
    const client = await connect();
    try {
      const opened = await client.callTool({ name: "open_effect", arguments: { doc: explosionText } });
      const handle = (opened.structuredContent as OpenResult).handle!;
      const before = (
        (await client.callTool({ name: "get_effect", arguments: { handle } })).structuredContent as { doc: string }
      ).doc;

      const bad = await client.callTool({
        name: "patch_effect",
        arguments: {
          handle,
          ops: [
            { op: "replace", path: "/seed", value: 1 }, // op 0 ok
            { op: "remove", path: "/layers/99/blend" }, // op 1 bad index
          ],
        },
      });
      expect(bad.isError).toBe(true);
      expect((bad.structuredContent as OpenResult).errors[0]!.path).toBe("ops/1");

      const after = (
        (await client.callTool({ name: "get_effect", arguments: { handle } })).structuredContent as { doc: string }
      ).doc;
      expect(after).toBe(before); // rollback: even op 0 did not persist
    } finally {
      await client.close();
    }
  });

  it("rollback: a valid op that produces an invalid doc returns a validate-shaped error, doc unchanged", async () => {
    const client = await connect();
    try {
      const opened = await client.callTool({ name: "open_effect", arguments: { doc: explosionText } });
      const handle = (opened.structuredContent as OpenResult).handle!;
      const before = (
        (await client.callTool({ name: "get_effect", arguments: { handle } })).structuredContent as { doc: string }
      ).doc;

      const bad = await client.callTool({
        name: "patch_effect",
        arguments: { handle, ops: [{ op: "replace", path: "/duration", value: -1 }] },
      });
      expect(bad.isError).toBe(true);
      const sc = bad.structuredContent as { ok: boolean; errors: { path: string; message: string }[] };
      expect(sc.ok).toBe(false);
      expect(sc.errors.length).toBeGreaterThan(0); // validate-shaped errors

      const after = (
        (await client.callTool({ name: "get_effect", arguments: { handle } })).structuredContent as { doc: string }
      ).doc;
      expect(after).toBe(before);
    } finally {
      await client.close();
    }
  });

  it("unknown handle errors; and a fresh process does not see another process's handle", async () => {
    // Client 1 opens a handle, then dies.
    const c1 = await connect();
    let handle: string;
    try {
      const opened = await c1.callTool({ name: "open_effect", arguments: { doc: explosionText } });
      handle = (opened.structuredContent as OpenResult).handle!;
      // Same-process unknown handle → isError.
      const miss = await c1.callTool({ name: "get_effect", arguments: { handle: "fx-999" } });
      expect(miss.isError).toBe(true);
      expect((miss.structuredContent as { errors: { path: string }[] }).errors[0]!.path).toBe("handle");
    } finally {
      await c1.close(); // kills the first server process (and its handle store)
    }

    // Client 2 is a fresh process: client 1's handle is gone.
    const c2 = await connect();
    try {
      const cross = await c2.callTool({ name: "get_effect", arguments: { handle } });
      expect(cross.isError).toBe(true);
    } finally {
      await c2.close();
    }
  });

  it("render_effect{overrunSeconds} on a looping doc shows frames past duration, stable across processes", async () => {
    const args = {
      name: "render_effect",
      arguments: { doc: shieldText, seed: 5, frames: 8, width: 96, height: 96, overrunSeconds: 0.5 },
    };

    const c1 = await connect();
    let hash1: string;
    let times1: number[];
    try {
      const r1 = await c1.callTool(args);
      expect(r1.isError).toBeFalsy();
      const sc = r1.structuredContent as { renderHash: string; snappedTimes: number[] };
      hash1 = sc.renderHash;
      times1 = sc.snappedTimes;
    } finally {
      await c1.close();
    }
    // Some frames sit PAST the loop seam (duration).
    expect(Math.max(...times1)).toBeGreaterThan(shieldDuration);

    const c2 = await connect();
    let hash2: string;
    try {
      const r2 = await c2.callTool(args);
      hash2 = (r2.structuredContent as { renderHash: string }).renderHash;
    } finally {
      await c2.close();
    }
    expect(hash1).toMatch(/^[0-9a-f]{8}$/);
    expect(hash2).toBe(hash1); // the overrun render is deterministic across processes
  });

  it("render_effect{overrunSeconds} on a NON-looping doc warns and does not extend the range", async () => {
    const client = await connect();
    try {
      const res = await client.callTool({
        name: "render_effect",
        arguments: { doc: dustPuffText, seed: 3, frames: 8, width: 96, height: 96, overrunSeconds: 0.5 },
      });
      expect(res.isError).toBeFalsy();
      const sc = res.structuredContent as {
        warnings: string[];
        snappedTimes: number[];
        completionTime: number | null;
      };
      expect(sc.warnings.some((w) => w.includes("not looping"))).toBe(true);
      const end = sc.completionTime ?? dustPuffDuration;
      expect(Math.max(...sc.snappedTimes)).toBeLessThanOrEqual(end + 1e-6);
    } finally {
      await client.close();
    }
  });

  it("get_reference(authoring-guide) carries the new perceived-continuity guidance", async () => {
    const client = await connect();
    try {
      const gr = await client.callTool({ name: "get_reference", arguments: { topic: "authoring-guide" } });
      const text = (gr.structuredContent as { text: string }).text;
      expect(text).toContain("Perceived continuity");
      expect(text).toContain("Iterating efficiently");
    } finally {
      await client.close();
    }
  });
});
