// patch.ts — a restricted RFC 6902 JSON Patch apply (MCP_M2.5_PLAN fact 5).
// Only `replace`, `add`, `remove` — no `move`/`copy`/`test` (index-arithmetic
// footguns) and NOT JSON Merge Patch (whose whole-array-replace semantics force
// resending entire layers/curve-key arrays, the exact payload bloat handles
// exist to remove). ~60 lines, zero deps. Ops apply IN ORDER to a mutable value;
// any failure throws a PatchError carrying the op index, and patch_effect turns
// that into a rollback (the stored doc is never touched on failure).
//
// JSON Pointer (RFC 6901) semantics: "" is the whole document, "/a/0/b" walks
// keys/indices, "-" appends to an array (add only), and "~1"/"~0" unescape to
// "/"/"~". Leading zeros in an array index are rejected (RFC 6901).

/** A patch failure that names the offending op by its index in the ops array. */
export class PatchError extends Error {
  constructor(
    public readonly opIndex: number,
    message: string,
  ) {
    super(message);
    this.name = "PatchError";
  }
}

export type PatchOp = { op: "replace" | "add" | "remove"; path: string; value?: unknown };

/** Unescape one JSON Pointer reference token: ~1 -> "/", ~0 -> "~" (order matters). */
function unescapeToken(t: string): string {
  return t.replace(/~1/g, "/").replace(/~0/g, "~");
}

/** Split a JSON Pointer into its (unescaped) reference tokens. "" -> []. */
function parsePointer(path: string, opIndex: number): string[] {
  if (path === "") return [];
  if (path[0] !== "/") {
    throw new PatchError(opIndex, `path must be "" or start with "/" (got ${JSON.stringify(path)})`);
  }
  return path.slice(1).split("/").map(unescapeToken);
}

/** Parse an array reference token into an index. Rejects leading zeros and, unless
 * appending, the "-" end token. Bounds are checked by the caller. */
function arrayIndex(token: string, opIndex: number, allowDash: boolean, len: number): number {
  if (token === "-") {
    if (!allowDash) throw new PatchError(opIndex, `array end token "-" is only valid when appending (add)`);
    return len;
  }
  if (!/^(0|[1-9]\d*)$/.test(token)) {
    throw new PatchError(opIndex, `invalid array index ${JSON.stringify(token)} (expected a non-negative integer or "-")`);
  }
  return Number(token);
}

/** Apply one op, returning the (possibly new) root — root replacement returns a
 * new value; nested ops mutate `root` in place and return it. */
function applyOne(root: unknown, op: PatchOp, i: number): unknown {
  if ((op.op === "add" || op.op === "replace") && op.value === undefined) {
    throw new PatchError(i, `op "${op.op}" at "${op.path}" requires a "value"`);
  }
  const tokens = parsePointer(op.path, i);

  // Whole-document target.
  if (tokens.length === 0) {
    if (op.op === "remove") throw new PatchError(i, `remove on the document root ("") is not allowed`);
    return op.value; // replace/add at root swaps the whole document
  }

  // Walk to the parent container of the final token.
  let parent: unknown = root;
  for (let k = 0; k < tokens.length - 1; k++) {
    const token = tokens[k]!;
    if (Array.isArray(parent)) {
      const idx = arrayIndex(token, i, false, parent.length);
      if (idx >= parent.length) throw new PatchError(i, `array index ${idx} out of range at segment ${k} of "${op.path}"`);
      parent = parent[idx];
    } else if (parent !== null && typeof parent === "object") {
      if (!(token in (parent as Record<string, unknown>))) {
        throw new PatchError(i, `path segment ${JSON.stringify(token)} does not exist in "${op.path}"`);
      }
      parent = (parent as Record<string, unknown>)[token];
    } else {
      throw new PatchError(i, `cannot descend into a non-container at segment ${k} of "${op.path}"`);
    }
  }

  const last = tokens[tokens.length - 1]!;
  if (Array.isArray(parent)) {
    if (op.op === "add") {
      const idx = arrayIndex(last, i, true, parent.length);
      if (idx > parent.length) throw new PatchError(i, `add index ${idx} out of range (length ${parent.length}) in "${op.path}"`);
      parent.splice(idx, 0, op.value);
    } else {
      const idx = arrayIndex(last, i, false, parent.length);
      if (idx >= parent.length) throw new PatchError(i, `${op.op} index ${idx} out of range (length ${parent.length}) in "${op.path}"`);
      if (op.op === "remove") parent.splice(idx, 1);
      else parent[idx] = op.value; // replace
    }
  } else if (parent !== null && typeof parent === "object") {
    const obj = parent as Record<string, unknown>;
    if (op.op === "add") {
      obj[last] = op.value; // add to an object member creates or replaces it
    } else if (op.op === "remove") {
      if (!(last in obj)) throw new PatchError(i, `remove target ${JSON.stringify(last)} does not exist in "${op.path}"`);
      delete obj[last];
    } else {
      if (!(last in obj)) throw new PatchError(i, `replace target ${JSON.stringify(last)} does not exist in "${op.path}"`);
      obj[last] = op.value;
    }
  } else {
    throw new PatchError(i, `cannot apply "${op.op}" to a non-container at "${op.path}"`);
  }
  return root;
}

/** Apply ops in order to `root`, returning the resulting value. Throws PatchError
 * (with the op index) on the first failure — callers roll back on throw. */
export function applyPatch(root: unknown, ops: PatchOp[]): unknown {
  let doc = root;
  ops.forEach((op, i) => {
    doc = applyOne(doc, op, i);
  });
  return doc;
}
