import { describe, test, expect, vi } from "vitest";
import { sortAndContinue } from "../sort-and-continue";
import { createSortWarningActions } from "../sort-warning-actions";
import { createResortActions } from "@/components/tournament/resort-actions";
import { postTeamSort } from "@/components/tournament/team-sort-request";
import type { SortWarningState } from "../sort-warning-dialog";

/**
 * Follow-up 13a (docs/plans/maintainability-refactoring.md, Issue 5): the
 * browser's fetch throws "Illegal invocation" when it is called with a `this`
 * other than the window (or undefined). The pairing views and the teams page
 * pass the bare global `fetch` into modules that take it as an injected seam,
 * so a seam called as a method (`args.fetch(…)`) breaks in the browser while
 * a plain vi.fn() mock in the unit tests does not care.
 *
 * `browserLikeFetch` mimics that receiver check.
 */
function browserLikeFetch(status = 200, body: unknown = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = function fetch(this: unknown, url: string, init?: RequestInit) {
    if (this !== undefined && this !== globalThis) {
      throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
    }
    calls.push({ url, init });
    return Promise.resolve({ ok: status < 300, status, json: async () => body } as Response);
  };
  return { fetch: fn as unknown as typeof fetch, calls };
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

describe("injected fetch seams are called without a receiver (browser fetch)", () => {
  test("sortAndContinue (individual): resorts with the bare global fetch, then generates", async () => {
    const { fetch, calls } = browserLikeFetch();
    const generate = vi.fn(async () => {});
    const ok = await sortAndContinue({
      tournamentId: "t1",
      isTeam: false,
      warning: warning(),
      fetch,
      generate,
      onSortError: vi.fn(),
    });
    expect(ok).toBe(true);
    expect(calls.map((c) => c.url)).toEqual(["/api/tournaments/t1/players/resort"]);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  test("sortAndContinue (team): sorts the team list with the bare global fetch, then generates", async () => {
    const { fetch, calls } = browserLikeFetch();
    const generate = vi.fn(async () => {});
    const ok = await sortAndContinue({
      tournamentId: "t1",
      isTeam: true,
      warning: warning({ violations: { teamOrder: true } }),
      fetch,
      generate,
      onSortError: vi.fn(),
    });
    expect(ok).toBe(true);
    expect(calls.map((c) => c.url)).toEqual(["/api/tournaments/t1/teams/sort"]);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  test("createSortWarningActions as the three views wire it (fetch: the global fetch)", async () => {
    const { fetch, calls } = browserLikeFetch();
    const setWarning = vi.fn();
    const generate = vi.fn(async () => {});
    await createSortWarningActions({
      tournamentId: "t1",
      isTeam: false,
      warning: warning(),
      fetch,
      setWarning,
      generate,
      onSortError: vi.fn(),
    }).sortNowAndContinue();
    expect(calls.map((c) => c.url)).toEqual(["/api/tournaments/t1/players/resort"]);
    expect(setWarning).toHaveBeenCalledWith(null);
    expect(generate).toHaveBeenCalledWith();
  });

  test("postTeamSort (teams page sort menu passes the bare global fetch)", async () => {
    const { fetch, calls } = browserLikeFetch();
    const result = await postTeamSort({ tournamentId: "t1", mode: "rating_avg", fetch });
    expect(result).toEqual({ ok: true });
    expect(calls.map((c) => c.url)).toEqual(["/api/tournaments/t1/teams/sort"]);
  });

  test("createResortActions with the bare global fetch", async () => {
    const { fetch, calls } = browserLikeFetch(200, []);
    const onSuccess = vi.fn();
    const actions = createResortActions({
      tournamentId: "t1",
      fetch,
      onPlayers: vi.fn(),
      onSuccess,
      onError: vi.fn(),
      onFideLocked: vi.fn(),
    });
    expect((await actions.post({})).kind).toBe("ok");
    expect(calls.map((c) => c.url)).toEqual(["/api/tournaments/t1/players/resort"]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });
});
