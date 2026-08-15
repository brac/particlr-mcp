import { describe, it, expect } from "vitest";
import { applyPatch, PatchError, type PatchOp } from "../src/patch.js";

// Unit tests for the restricted RFC 6902 apply (replace/add/remove). The function
// mutates its input in place for nested ops and returns the root; each test uses a
// fresh literal. Error cases must throw a PatchError carrying the offending op
// index — patch_effect turns that index into an "ops/<i>" error path and a rollback.

function op(o: PatchOp["op"], path: string, value?: unknown): PatchOp {
  return value === undefined ? { op: o, path } : { op: o, path, value };
}

describe("applyPatch — replace", () => {
  it("replaces a nested object leaf", () => {
    const doc = { a: { b: { c: 1 } } };
    applyPatch(doc, [op("replace", "/a/b/c", 42)]);
    expect(doc.a.b.c).toBe(42);
  });

  it("replaces an array element by index", () => {
    const doc = { xs: [10, 20, 30] };
    applyPatch(doc, [op("replace", "/xs/1", 99)]);
    expect(doc.xs).toEqual([10, 99, 30]);
  });

  it("replaces the whole document at the root pointer", () => {
    const out = applyPatch({ a: 1 }, [op("replace", "", { b: 2 })]);
    expect(out).toEqual({ b: 2 });
  });

  it("throws (with op index) replacing a missing object key", () => {
    try {
      applyPatch({ a: 1 }, [op("replace", "/a", 1), op("replace", "/missing", 2)]);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(PatchError);
      expect((e as PatchError).opIndex).toBe(1);
    }
  });
});

describe("applyPatch — add", () => {
  it("adds a new object member", () => {
    const doc: { a: number; b?: number } = { a: 1 };
    applyPatch(doc, [op("add", "/b", 2)]);
    expect(doc).toEqual({ a: 1, b: 2 });
  });

  it("inserts into an array at an index (shifting the rest)", () => {
    const doc = { xs: [1, 3] };
    applyPatch(doc, [op("add", "/xs/1", 2)]);
    expect(doc.xs).toEqual([1, 2, 3]);
  });

  it("appends with the '-' end token", () => {
    const doc = { xs: [1, 2] };
    applyPatch(doc, [op("add", "/xs/-", 3)]);
    expect(doc.xs).toEqual([1, 2, 3]);
  });

  it("allows appending at index == length", () => {
    const doc = { xs: [1, 2] };
    applyPatch(doc, [op("add", "/xs/2", 3)]);
    expect(doc.xs).toEqual([1, 2, 3]);
  });

  it("throws when add has no value", () => {
    try {
      applyPatch({ a: 1 }, [op("add", "/b")]);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(PatchError);
      expect((e as PatchError).opIndex).toBe(0);
    }
  });

  it("throws on an add index past the array end", () => {
    try {
      applyPatch({ xs: [1] }, [op("add", "/xs/5", 9)]);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(PatchError);
      expect((e as PatchError).opIndex).toBe(0);
    }
  });
});

describe("applyPatch — remove", () => {
  it("removes an object member", () => {
    const doc: { a: number; b: number } = { a: 1, b: 2 };
    applyPatch(doc, [op("remove", "/b")]);
    expect(doc).toEqual({ a: 1 });
  });

  it("removes an array element (compacting)", () => {
    const doc = { xs: [1, 2, 3] };
    applyPatch(doc, [op("remove", "/xs/1")]);
    expect(doc.xs).toEqual([1, 3]);
  });

  it("throws (with op index) removing a missing key", () => {
    try {
      applyPatch({ a: 1 }, [op("remove", "/nope")]);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(PatchError);
      expect((e as PatchError).opIndex).toBe(0);
    }
  });

  it("throws removing an out-of-range array index", () => {
    try {
      applyPatch({ xs: [1] }, [op("remove", "/xs/9")]);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(PatchError);
      expect((e as PatchError).opIndex).toBe(0);
    }
  });

  it("rejects the '-' end token on remove", () => {
    try {
      applyPatch({ xs: [1] }, [op("remove", "/xs/-")]);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(PatchError);
    }
  });
});

describe("applyPatch — pointer escapes and errors", () => {
  it("unescapes ~1 (/) and ~0 (~) in reference tokens", () => {
    const doc: Record<string, number> = { "a/b": 1, "m~n": 2 };
    applyPatch(doc, [op("replace", "/a~1b", 10), op("replace", "/m~0n", 20)]);
    expect(doc["a/b"]).toBe(10);
    expect(doc["m~n"]).toBe(20);
  });

  it("rejects a leading-zero array index", () => {
    try {
      applyPatch({ xs: [1, 2] }, [op("replace", "/xs/01", 9)]);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(PatchError);
      expect((e as PatchError).opIndex).toBe(0);
    }
  });

  it("rejects a path that does not start with '/'", () => {
    try {
      applyPatch({ a: 1 }, [op("replace", "a", 1)]);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(PatchError);
    }
  });

  it("reports the failing op index when an earlier op succeeded", () => {
    const doc = { a: 1, b: 2 };
    try {
      applyPatch(doc, [op("replace", "/a", 10), op("remove", "/c")]);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect((e as PatchError).opIndex).toBe(1);
    }
  });

  it("applies multiple ops in order", () => {
    const doc = { xs: [1], a: 0 };
    applyPatch(doc, [op("add", "/xs/-", 2), op("add", "/xs/-", 3), op("replace", "/a", 7)]);
    expect(doc).toEqual({ xs: [1, 2, 3], a: 7 });
  });
});

// Prototype pollution (audit R-1). applyPatch runs on JSON.parse'd objects with a
// real prototype chain, so a reserved reference token must be refused before the
// walk follows it — otherwise `/__proto__/x` writes onto Object.prototype and
// poisons every later request in the long-lived stdio server process.
describe("applyPatch — reserved property names", () => {
  /** Read a key off a fresh object: non-undefined means Object.prototype is polluted. */
  function canary(key: string): unknown {
    return ({} as Record<string, unknown>)[key];
  }

  /** Assert the ops are refused as a reserved-name walk, and that nothing leaked. */
  function expectRefused(ops: PatchOp[], opIndex: number): void {
    try {
      applyPatch({ a: {}, xs: [1] }, ops);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(PatchError);
      expect((e as PatchError).opIndex).toBe(opIndex);
      expect((e as PatchError).message).toMatch(/reserved property name/);
    }
  }

  it("refuses an add through __proto__", () => {
    expectRefused([op("add", "/__proto__/pwned", "yes")], 0);
    expect(canary("pwned")).toBeUndefined();
  });

  it("refuses a replace through __proto__", () => {
    expectRefused([op("replace", "/__proto__/x", "yes")], 0);
    expect(canary("x")).toBeUndefined();
  });

  it("refuses __proto__ as a mid-path segment", () => {
    expectRefused([op("add", "/a/__proto__/midpwned", "yes")], 0);
    expect(canary("midpwned")).toBeUndefined();
  });

  it("refuses constructor/prototype segments", () => {
    expectRefused([op("add", "/constructor/prototype/ctorpwned", "yes")], 0);
    expect(canary("ctorpwned")).toBeUndefined();
  });

  it("refuses a remove of __proto__", () => {
    expectRefused([op("replace", "/a", {}), op("remove", "/__proto__")], 1);
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it("still applies a legitimate patch of ordinary keys and array indices", () => {
    const doc = { name: "boom", layers: [{ rate: 1 }, { rate: 2 }] };
    applyPatch(doc, [
      op("replace", "/layers/0/rate", 10),
      op("add", "/layers/-", { rate: 3 }),
      op("remove", "/layers/1"),
      op("replace", "/name", "spark"),
    ]);
    expect(doc).toEqual({ name: "spark", layers: [{ rate: 10 }, { rate: 3 }] });
  });
});
