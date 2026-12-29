import {
  changedTournamentIds,
  emptyRows,
  newLoadingRecord,
  parseDemoDataRecord,
  recordedRowCount,
  serializeDemoDataRecord,
  withRoot,
} from "../record";

describe("demo-data record", () => {
  it("round-trips and fills a model missing from an older value", () => {
    const r = withRoot(withRoot(newLoadingRecord(new Date("2026-01-01T00:00:00Z")), "tournament", "t1"), "user", "u1");
    expect(parseDemoDataRecord(serializeDemoDataRecord(r))).toEqual(r);
    const partial = JSON.stringify({ version: 1, state: "loading", startedAt: "x", rows: { tournament: ["t1"] } });
    expect(parseDemoDataRecord(partial)!.rows).toEqual({ ...emptyRows(), tournament: ["t1"] });
  });

  it("no value is no record; a broken value throws (the ids must never be lost silently)", () => {
    expect(parseDemoDataRecord(null)).toBeNull();
    expect(parseDemoDataRecord(undefined)).toBeNull();
    expect(() => parseDemoDataRecord("{")).toThrow();
    expect(() => parseDemoDataRecord(JSON.stringify({ version: 2 }))).toThrow();
  });

  it("withRoot is idempotent and counts", () => {
    let r = newLoadingRecord(new Date());
    r = withRoot(withRoot(r, "event", "e1"), "event", "e1");
    expect(r.rows.event).toEqual(["e1"]);
    expect(recordedRowCount(withRoot(r, "ratingList", "l1"))).toBe(2);
  });

  it("changed tournaments: a differing digest; gone or unfingerprinted ones are not changed", () => {
    const r = {
      ...withRoot(withRoot(withRoot(newLoadingRecord(new Date()), "tournament", "a"), "tournament", "b"), "tournament", "c"),
      digests: { a: "1", b: "2", c: "3" },
    };
    expect(changedTournamentIds(r, new Map([["a", "1"], ["b", "x"]]))).toEqual(["b"]);
    expect(changedTournamentIds({ ...r, digests: undefined }, new Map([["a", "x"]]))).toEqual([]);
  });
});
