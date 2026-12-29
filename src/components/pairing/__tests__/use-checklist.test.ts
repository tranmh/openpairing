import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchChecklistData } from "../use-checklist";

// fetchChecklistData is the plain-async-function half of useChecklist,
// extracted so the fetch behavior is testable without a React render context
// (no @testing-library/react here; a hook that can't be split this way is
// mounted through src/test/component-harness.ts, as the view-behaviour/ tests
// do). useChecklist itself just wires this into useState/loading flags exactly
// as pairings-view.tsx's original fetchChecklist did.

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchChecklistData", () => {
  it("returns the parsed checklist on a 2xx response", async () => {
    const data = { entries: [{ playerId: "p1" }], totalRounds: 9 };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => data });
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchChecklistData("t1");

    expect(result).toEqual(data);
    expect(fetchMock).toHaveBeenCalledWith("/api/tournaments/t1/checklist");
  });

  it("returns null on a non-2xx response (caller keeps its last-known data)", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchChecklistData("t1")).toBeNull();
  });
});
