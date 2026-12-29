import { describe, test, expect, vi } from "vitest";
import { createSortWarningActions, roundsUrl } from "../sort-warning-actions";
import type { SortWarningState } from "../sort-warning-dialog";

/**
 * N4: behavioural test of the pre-R1 dialog's two actions as the three
 * pairing views wire them (no jsdom in this project, so the smallest
 * extractable handler is tested instead of a rendered view): the request
 * sequence for "Sort now and continue" is sort → generate WITHOUT force;
 * "Continue anyway" generates WITH force.
 */
function recordingFetch(responses: Record<string, number> = {}) {
  const calls: { url: string; body?: unknown }[] = [];
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(responses).find((k) => url.includes(k));
    const status = key ? responses[key] : 200;
    return { ok: status < 300, status, json: async () => ({}) } as Response;
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

const warning = (over: Partial<SortWarningState> = {}): SortWarningState => ({
  violations: { players: true },
  criterion: "NATIONAL_RATING",
  fideRatingType: "FIDE_STANDARD",
  fideRelevant: true,
  fideModeActive: false,
  selectedCriterion: "NATIONAL_RATING",
  ...over,
});

describe("roundsUrl", () => {
  test("plain, force, lottery", () => {
    expect(roundsUrl("t1")).toBe("/api/tournaments/t1/rounds");
    expect(roundsUrl("t1", { force: true })).toBe("/api/tournaments/t1/rounds?force=1");
    expect(roundsUrl("t1", { unratedLottery: true })).toBe("/api/tournaments/t1/rounds?unratedLottery=1");
  });

  test("acknowledged explained blocks and a one-shot engine", () => {
    expect(roundsUrl("t1", { acknowledge: ["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"] })).toBe(
      "/api/tournaments/t1/rounds?ack=TOURNAMENT_COMPLETED%2CROUNDS_LIMIT_REACHED",
    );
    expect(roundsUrl("t1", { acknowledge: [] })).toBe("/api/tournaments/t1/rounds");
    expect(roundsUrl("t1", { engine: "JAVAFO" })).toBe("/api/tournaments/t1/rounds?engine=JAVAFO");
    expect(roundsUrl("t1", { force: true, acknowledge: ["X"] })).toBe("/api/tournaments/t1/rounds?force=1&ack=X");
  });
});

describe("createSortWarningActions", () => {
  function setup(isTeam: boolean, w: SortWarningState, responses?: Record<string, number>) {
    const { fetchFn, calls } = recordingFetch(responses);
    const setWarning = vi.fn();
    const onSortError = vi.fn();
    // The views' generate handlers POST roundsUrl(tournamentId, opts).
    const generate = async (opts: { force?: boolean } = {}) => {
      await fetchFn(roundsUrl("t1", opts), { method: "POST" });
    };
    const actions = createSortWarningActions({
      tournamentId: "t1",
      isTeam,
      warning: w,
      fetch: fetchFn,
      setWarning,
      generate,
      onSortError,
    });
    return { actions, calls, setWarning, onSortError };
  }

  test("individual: sort now → resort, then generate without force; dialog closed first", async () => {
    const { actions, calls, setWarning } = setup(false, warning({ selectedCriterion: "RATING_MAX" }));
    await actions.sortNowAndContinue();
    expect(calls.map((c) => c.url)).toEqual([
      "/api/tournaments/t1/players/resort",
      "/api/tournaments/t1/rounds",
    ]);
    expect(calls[0].body).toEqual({ sortingDisplay: "RATING_MAX" });
    expect(setWarning).toHaveBeenCalledWith(null);
  });

  test("team: sort now → team sort by average, then generate without force", async () => {
    const { actions, calls } = setup(true, warning({ violations: { teamOrder: true } }));
    await actions.sortNowAndContinue();
    expect(calls.map((c) => c.url)).toEqual([
      "/api/tournaments/t1/teams/sort",
      "/api/tournaments/t1/rounds",
    ]);
    expect(calls[0].body).toEqual({ mode: "rating_avg" });
  });

  test("failed sort → error reported, no generate", async () => {
    const { actions, calls, onSortError } = setup(false, warning(), { "/players/resort": 403 });
    await actions.sortNowAndContinue();
    expect(calls).toHaveLength(1);
    expect(onSortError).toHaveBeenCalled();
  });

  test("continue anyway → closes the dialog and generates WITH force, no sort", async () => {
    const { actions, calls, setWarning } = setup(false, warning());
    await actions.continueAnyway();
    expect(calls.map((c) => c.url)).toEqual(["/api/tournaments/t1/rounds?force=1"]);
    expect(setWarning).toHaveBeenCalledWith(null);
  });
});
