import { describe, expect, test } from "vitest";
import {
  columnVisibilityStorageKey,
  parseStoredVisibility,
  readStoredVisibility,
  visibilityOverrides,
  writeStoredVisibility,
} from "../player-column-visibility";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const DEFAULTS = { email: false, ageClass: true, subgroup: false, publicRemark: false };

describe("players table column visibility in localStorage", () => {
  test("one key per tournament", () => {
    expect(columnVisibilityStorageKey("t1")).not.toBe(columnVisibilityStorageKey("t2"));
  });

  test("only the choices away from the defaults are stored", () => {
    expect(visibilityOverrides({ ...DEFAULTS, email: true }, DEFAULTS)).toEqual({ email: true });
    // A key missing from the state means visible (TanStack).
    expect(visibilityOverrides({ email: false, subgroup: false, publicRemark: false }, DEFAULTS)).toEqual({});
    expect(visibilityOverrides({ ...DEFAULTS, name: false }, DEFAULTS)).toEqual({ name: false });
  });

  test("round trip; the defaults alone remove the entry", () => {
    const s = memoryStorage();
    writeStoredVisibility(s, "t1", { ...DEFAULTS, publicRemark: true, ageClass: false }, DEFAULTS);
    expect(readStoredVisibility(s, "t1")).toEqual({ publicRemark: true, ageClass: false });
    expect(readStoredVisibility(s, "t2")).toEqual({});
    writeStoredVisibility(s, "t1", DEFAULTS, DEFAULTS);
    expect(s.map.size).toBe(0);
  });

  test("garbage, unknown columns and non-booleans are ignored", () => {
    expect(parseStoredVisibility("not json")).toEqual({});
    expect(parseStoredVisibility("[1,2]")).toEqual({});
    expect(parseStoredVisibility(JSON.stringify({ email: true, bogus: true, club: "yes" }))).toEqual({ email: true });
  });

  test("blocked storage never throws", () => {
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(readStoredVisibility(throwing, "t1")).toEqual({});
    expect(() => writeStoredVisibility(throwing, "t1", { email: true }, DEFAULTS)).not.toThrow();
    expect(readStoredVisibility(undefined, "t1")).toEqual({});
  });
});
