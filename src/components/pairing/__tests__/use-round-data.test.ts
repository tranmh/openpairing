import { beforeEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "@/test/component-harness";
import { getRound } from "../round-api";
import type { RoundSummary } from "../pairing-types";
import { boardResultCell } from "../result-entry";
import {
  PAIRING_ROUND_ADAPTER,
  useRoundData,
  type RoundDataAdapter,
  type RoundDataOptions,
  type RoundDataState,
} from "../use-round-data";

/**
 * useRoundData, generic over the round's shape: PairingsView's individual
 * rounds (`PAIRING_ROUND_ADAPTER`) and a team round (boards, match points),
 * plus `followInitialRounds` — the team view's re-sync from the page's
 * `initialRounds` and the cache drop of rounds no longer listed.
 */
vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);
vi.mock("../round-api", () => ({ getRound: vi.fn() }));

interface TeamRound {
  id: string;
  roundNumber: number;
  status: string;
  teamPairings: { id: string; boardPairings: { id: string; result: string }[] }[];
  teamScoresBefore?: Record<string, number>;
}

const TEAM_ADAPTER: RoundDataAdapter<TeamRound> = {
  resultCell: boardResultCell<TeamRound>(),
  scoresOf: (data) => data.teamScoresBefore,
};

const summaries = (...rounds: [number, string][]): RoundSummary[] =>
  rounds.map(([n, status]) => ({ id: `r${n}`, roundNumber: n, status }));

const teamRound = (n: number, status = "PAIRED", scores?: Record<string, number>): TeamRound => ({
  id: `r${n}`,
  roundNumber: n,
  status,
  teamPairings: [{ id: `m${n}`, boardPairings: [{ id: `b${n}`, result: "NOT_PLAYED" }] }],
  ...(scores ? { teamScoresBefore: scores } : {}),
});

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

function mount<R extends { roundNumber: number; status: string }>(
  initialRounds: RoundSummary[],
  options: RoundDataOptions<R>,
) {
  let state!: RoundDataState<R>;
  function Probe(props: { initialRounds: RoundSummary[] }) {
    state = useRoundData<R>("t1", props.initialRounds, options);
    return null;
  }
  const mounted = mountComponent(Probe, { initialRounds }, { autoRunEffects: true });
  mounted.render();
  return {
    get state() {
      return state;
    },
    render: (next?: RoundSummary[]) => mounted.render(next ? { initialRounds: next } : undefined),
  };
}

beforeEach(() => vi.clearAllMocks());

describe("useRoundData — individual rounds (PAIRING_ROUND_ADAPTER)", () => {
  it("shows the latest non-pending round, loaded with its points before the round", async () => {
    vi.mocked(getRound).mockResolvedValue({
      ok: true,
      status: 200,
      data: { id: "r2", roundNumber: 2, status: "PAIRED", pairings: [], scoresBefore: { p1: 1 } },
    } as never);
    const v = mount(summaries([1, "COMPLETED"], [2, "PAIRED"], [3, "PENDING"]), { adapter: PAIRING_ROUND_ADAPTER });
    expect(v.state.rounds.map((r) => r.roundNumber)).toEqual([1, 2]);
    expect(v.state.selectedRound).toBe(2);
    await settle();
    v.render();
    expect(vi.mocked(getRound).mock.calls[0].slice(0, 2)).toEqual(["t1", 2]);
    expect(v.state.roundData?.roundNumber).toBe(2);
    expect(v.state.currentScores).toEqual({ p1: 1 });
  });

  it("ignores a new initialRounds without followInitialRounds", async () => {
    vi.mocked(getRound).mockResolvedValue({ ok: true, status: 200, data: { id: "r1", roundNumber: 1, status: "PAIRED", pairings: [] } } as never);
    const v = mount(summaries([1, "PAIRED"]), { adapter: PAIRING_ROUND_ADAPTER });
    await settle();
    v.render(summaries([1, "COMPLETED"], [2, "PAIRED"]));
    expect(v.state.rounds).toEqual(summaries([1, "PAIRED"]));
    expect(v.state.selectedRound).toBe(1);
  });
});

describe("useRoundData — team rounds", () => {
  beforeEach(() => {
    vi.mocked(getRound).mockImplementation(async (_t, n) =>
      ({ ok: true, status: 200, data: teamRound(n as number, "PAIRED", { home: n as number }) }) as never,
    );
  });

  it("reads the match points with the adapter and enters a board result optimistically", async () => {
    const v = mount(summaries([1, "PAIRED"]), { adapter: TEAM_ADAPTER });
    await settle();
    v.render();
    expect(v.state.currentScores).toEqual({ home: 1 });

    let release!: (v: unknown) => void;
    const pending = v.state.enterResult({
      roundNumber: 1,
      cellId: "b1",
      result: "WHITE_WIN",
      view: v.state.roundData!,
      request: () => new Promise((r) => (release = r)) as never,
    });
    v.render();
    expect(v.state.roundData?.teamPairings[0].boardPairings[0].result).toBe("WHITE_WIN");
    release({ ok: true, status: 200, data: { ...teamRound(1, "COMPLETED"), teamPairings: [{ id: "m1", boardPairings: [{ id: "b1", result: "WHITE_WIN" }] }] } });
    await pending;
    v.render();
    expect(v.state.rounds).toEqual([{ id: "r1", roundNumber: 1, status: "COMPLETED" }]);
  });

  it("followInitialRounds: a new list replaces the rounds and keeps the selection while it is listed", async () => {
    const v = mount(summaries([1, "COMPLETED"], [2, "PAIRED"]), { adapter: TEAM_ADAPTER, followInitialRounds: true });
    await settle();
    v.state.selectRound(1);
    await settle();
    v.render(summaries([1, "COMPLETED"], [2, "COMPLETED"], [3, "PAIRED"], [4, "PENDING"]));
    expect(v.state.rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
    expect(v.state.selectedRound).toBe(1);
  });

  it("followInitialRounds: an unlisted selection moves to the latest round; an empty list clears it", async () => {
    const v = mount(summaries([1, "COMPLETED"], [2, "PAIRED"]), { adapter: TEAM_ADAPTER, followInitialRounds: true });
    await settle();
    v.render(summaries([1, "COMPLETED"]));
    expect(v.state.selectedRound).toBe(1);
    v.render([]);
    expect(v.state.rounds).toEqual([]);
    expect(v.state.selectedRound).toBeNull();
    expect(v.state.roundData).toBeNull();
    expect(v.state.loading).toBe(false);
  });

  it("followInitialRounds: a round the list drops loses its cache and points, so a returning number loads fresh", async () => {
    const v = mount(summaries([1, "COMPLETED"], [2, "PAIRED"]), { adapter: TEAM_ADAPTER, followInitialRounds: true });
    await settle();
    v.render();
    expect(v.state.roundCache.current.has(2)).toBe(true);
    v.render(summaries([1, "COMPLETED"]));
    await settle();
    v.render();
    expect(v.state.roundCache.current.has(2)).toBe(false);

    vi.mocked(getRound).mockClear();
    v.render(summaries([1, "COMPLETED"], [2, "PAIRED"]));
    await settle();
    v.render();
    expect(v.state.selectedRound).toBe(1);
    v.state.selectRound(2);
    await settle();
    v.render();
    expect(vi.mocked(getRound).mock.calls.map((c) => c[1])).toContain(2);
  });
});
