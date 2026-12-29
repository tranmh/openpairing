import { describe, it, expect, vi, afterEach } from "vitest";
import { findBlockingRematches, fetchOpponentHistoryData } from "../use-rematch-warnings";
import { buildOpponentHistory } from "@/lib/pairing/rematch-check";

// findBlockingRematches + fetchOpponentHistoryData are the two plain
// functions extracted from useRematchWarnings's `checkForRematches` /
// `fetchOpponentHistory`. The hook itself just wires these into useState
// exactly as pairings-view.tsx's originals did — no independent logic to
// test there without a React render context (this repo has no
// @testing-library/react renderHook).

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("findBlockingRematches", () => {
  const history = buildOpponentHistory([
    { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "b" }] },
  ]);

  it("returns null when there is no history yet (mirrors the original `opponentHistory &&` guard)", () => {
    expect(findBlockingRematches(null, [{ whitePlayerId: "a", blackPlayerId: "b" }])).toBeNull();
  });

  it("returns null when none of the proposed pairings repeat an earlier opponent", () => {
    expect(findBlockingRematches(history, [{ whitePlayerId: "a", blackPlayerId: "c" }])).toBeNull();
  });

  it("returns the rematches when a proposed pairing repeats an earlier opponent (color-agnostic)", () => {
    const result = findBlockingRematches(history, [{ whitePlayerId: "b", blackPlayerId: "a" }]);
    expect(result).not.toBeNull();
    expect(result).toHaveLength(1);
    expect(result![0]).toMatchObject({ whiteId: "b", blackId: "a", rounds: [1] });
  });
});

describe("fetchOpponentHistoryData", () => {
  it("returns the deserialized history on a 2xx response", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ a: { b: [1] }, b: { a: [1] } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const history = await fetchOpponentHistoryData("t1");

    expect(fetchMock).toHaveBeenCalledWith("/api/tournaments/t1/opponent-history");
    expect(history).not.toBeNull();
    expect(findBlockingRematches(history, [{ whitePlayerId: "b", blackPlayerId: "a" }])).not.toBeNull();
  });

  it("returns null (non-fatal) on a non-2xx response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    expect(await fetchOpponentHistoryData("t1")).toBeNull();
  });

  it("returns null (non-fatal) when fetch itself throws", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    expect(await fetchOpponentHistoryData("t1")).toBeNull();
  });

  // Bug fix: the round under edit must be excluded from its own rematch
  // check, or a color swap in that round falsely matches its own pre-edit
  // row (findRematches is deliberately color-agnostic). The caller passes
  // the round being generated/edited as `excludeRound`.
  it("omits excludeRound from the URL when not given (byte-identical to before)", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);

    await fetchOpponentHistoryData("t1");

    expect(fetchMock).toHaveBeenCalledWith("/api/tournaments/t1/opponent-history");
  });

  it("appends ?excludeRound=<n> when given", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);

    await fetchOpponentHistoryData("t1", 3);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/tournaments/t1/opponent-history?excludeRound=3",
    );
  });
});
