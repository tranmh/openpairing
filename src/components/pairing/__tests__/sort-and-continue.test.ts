import { describe, test, expect, vi } from "vitest";
import { sortAndContinue } from "../sort-and-continue";
import {
  sortWarningFromResponse,
  type SortWarningState,
} from "../sort-warning-dialog";

/**
 * R2: "Sort now and continue" must sort, then retry generation WITHOUT
 * `force`, so a violation that remains (or that a newly chosen criterion
 * creates, e.g. board order evaluated under the new sortingDisplay) re-opens
 * the dialog instead of being forced through with only an audit row. Only
 * "Continue anyway" sends `force`.
 */

type Call = { url: string; init?: RequestInit };

function fakeFetch(responses: Record<string, { status: number; body: unknown }>) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const key = Object.keys(responses).find((k) => url.includes(k));
    const r = key ? responses[key] : { status: 200, body: {} };
    return {
      ok: r.status < 300,
      status: r.status,
      json: async () => r.body,
    } as Response;
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

const base: SortWarningState = {
  violations: { players: true },
  criterion: "NATIONAL_RATING",
  fideRatingType: "FIDE_STANDARD",
  fideRelevant: true,
  fideModeActive: false,
  selectedCriterion: "NATIONAL_RATING",
};

describe("sortAndContinue", () => {
  test("individual: resorts, then generates without force", async () => {
    const { fn, calls } = fakeFetch({ "/players/resort": { status: 200, body: [] } });
    const generate = vi.fn(async () => {});
    const ok = await sortAndContinue({
      tournamentId: "t1",
      isTeam: false,
      warning: base,
      fetch: fn,
      generate,
      onSortError: vi.fn(),
    });
    expect(ok).toBe(true);
    expect(calls[0].url).toBe("/api/tournaments/t1/players/resort");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({});
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith();
  });

  test("team: sorts the team list by average with the chosen criterion", async () => {
    const { fn, calls } = fakeFetch({ "/teams/sort": { status: 200, body: { success: true } } });
    const generate = vi.fn(async () => {});
    await sortAndContinue({
      tournamentId: "t1",
      isTeam: true,
      warning: { ...base, violations: { teamOrder: true }, selectedCriterion: "RATING_MAX" },
      fetch: fn,
      generate,
      onSortError: vi.fn(),
    });
    expect(calls[0].url).toBe("/api/tournaments/t1/teams/sort");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      mode: "rating_avg",
      sortingDisplay: "RATING_MAX",
    });
    expect(generate).toHaveBeenCalledWith();
  });

  test("a failed sort reports the error and does not generate", async () => {
    const { fn } = fakeFetch({ "/players/resort": { status: 403, body: { error: "requiresFullAccess" } } });
    const generate = vi.fn(async () => {});
    const onSortError = vi.fn();
    const ok = await sortAndContinue({
      tournamentId: "t1",
      isTeam: false,
      warning: { ...base, selectedCriterion: "RATING_MAX" },
      fetch: fn,
      generate,
      onSortError,
    });
    expect(ok).toBe(false);
    expect(onSortError).toHaveBeenCalledWith("requiresFullAccess");
    expect(generate).not.toHaveBeenCalled();
  });

  test("a violation left after sorting re-opens the dialog with the NEW criterion (no force sent)", async () => {
    const { fn, calls } = fakeFetch({
      "/teams/sort": { status: 200, body: { success: true } },
      "/rounds": {
        status: 409,
        body: {
          code: "PARTICIPANTS_NOT_SORTED",
          violations: { boardOrder: [{ teamId: "x", teamName: "X" }] },
          criterion: "RATING_MAX",
          fideRelevant: true,
        },
      },
    });
    let reopened: SortWarningState | null = null;
    // Mirrors what every view's generate handler does on a 409.
    const generate = async () => {
      const res = await fn("/api/tournaments/t1/rounds", { method: "POST" });
      if (res.status === 409) reopened = sortWarningFromResponse(await res.json());
    };
    await sortAndContinue({
      tournamentId: "t1",
      isTeam: true,
      warning: { ...base, violations: { teamOrder: true }, selectedCriterion: "RATING_MAX" },
      fetch: fn,
      generate,
      onSortError: vi.fn(),
    });
    expect(calls[1].url).toBe("/api/tournaments/t1/rounds");
    expect(calls[1].url).not.toContain("force");
    expect(reopened).not.toBeNull();
    expect(reopened!.criterion).toBe("RATING_MAX");
    expect(reopened!.violations.boardOrder).toHaveLength(1);
  });
});
