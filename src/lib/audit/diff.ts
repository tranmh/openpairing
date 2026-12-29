function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof Date || b instanceof Date) return false;
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
  for (const k of keys) if (!deepEqual(ao[k], bo[k])) return false;
  return true;
}

type Obj = Record<string, unknown>;

/**
 * Returns the subset of `from` whose values differ from `to`. Used to keep
 * audit payloads small — we store only the keys that actually changed, on
 * each side. Treats `undefined` and missing keys as identical.
 */
export function pickChanged(from: Obj | null | undefined, to: Obj | null | undefined): Obj {
  if (!from) return {};
  if (!to) return { ...from };
  const out: Obj = {};
  const keys = new Set([...Object.keys(from), ...Object.keys(to)]);
  for (const k of keys) {
    const a = from[k];
    const b = to[k];
    if (a === undefined && b === undefined) continue;
    if (deepEqual(a, b)) continue;
    out[k] = a === undefined ? null : a;
  }
  return out;
}

export type ArrayDiff<T extends Record<string, unknown>> = {
  added: T[];
  removed: T[];
  changed: Array<{ key: string | number; before: Partial<T>; after: Partial<T> }>;
};

/**
 * Per-key diff over two arrays of objects. Items present only in `to` are
 * `added`, only in `from` are `removed`, and overlapping items contribute a
 * `changed` entry whose `before`/`after` are the per-field pickChanged.
 */
export function diffArrays<T extends Record<string, unknown>>(
  from: T[],
  to: T[],
  key: keyof T,
): ArrayDiff<T> {
  const fromMap = new Map<string | number, T>();
  for (const item of from) fromMap.set(item[key] as string | number, item);
  const toMap = new Map<string | number, T>();
  for (const item of to) toMap.set(item[key] as string | number, item);

  const added: T[] = [];
  const removed: T[] = [];
  const changed: ArrayDiff<T>["changed"] = [];

  for (const [k, after] of toMap) {
    const before = fromMap.get(k);
    if (!before) {
      added.push(after);
      continue;
    }
    const beforeChanged = pickChanged(before as Obj, after as Obj);
    const afterChanged = pickChanged(after as Obj, before as Obj);
    if (Object.keys(beforeChanged).length === 0) continue;
    changed.push({ key: k, before: beforeChanged as Partial<T>, after: afterChanged as Partial<T> });
  }
  for (const [k, before] of fromMap) {
    if (!toMap.has(k)) removed.push(before);
  }
  return { added, removed, changed };
}
