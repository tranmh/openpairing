import { describe, test, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

/**
 * The kiosk page and the match day view (team leagues, Phase 6 item 8): a
 * division of a league season gets the view and its initial snapshot; any
 * other tournament has the token dropped (no views left: the defaults),
 * and a kiosk without the token reads no event.
 */

const mockEventFind = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    round: { findFirst: (...a: unknown[]) => mockRoundFind(...a) },
    event: { findUnique: (...a: unknown[]) => mockEventFind(...a) },
  },
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-tournament", () => ({
  resolvePublicTournament: (...a: unknown[]) => mockResolve(...a),
}));

const mockMatchDay = vi.fn();
const mockMatchDayRound = vi.fn();
const mockRoundFind = vi.fn();
vi.mock("@/lib/kiosk/snapshots", () => ({
  getStandingsSnapshot: async () => ({ variant: "team" }),
  getPairingsSnapshot: async () => ({ variant: "team" }),
  getLatestResultsSnapshot: async () => ({ entries: [] }),
  getCrosstableSnapshot: async () => ({ variant: "team" }),
  getKoBracketSnapshot: async () => ({ rounds: [] }),
  getMatchDaySnapshot: (...a: unknown[]) => mockMatchDay(...a),
  loadMatchDayRoundNumber: (...a: unknown[]) => mockMatchDayRound(...a),
}));
vi.mock("@/lib/broadcast/snapshots", () => ({ getBroadcastSnapshot: async () => ({}) }));

function KioskShellStub(props: unknown) {
  void props;
  return null;
}
vi.mock("@/components/kiosk/kiosk-shell", () => ({ KioskShell: KioskShellStub }));

import KioskPage from "../page";

type ShellProps = {
  config: { views: { kind: string; token?: string }[] };
  initialSnapshots: Record<string, unknown>;
  tournament: { currentRoundNumber: number | null };
};

async function render(views: string, eventId: string | null, type = "RR_TEAM", isMatch = false) {
  mockResolve.mockResolvedValue({ id: "t1", name: "Division", publicSlug: "div", type, isMatch, eventId, chess960: false, onlinePlay: false });
  const out = (await KioskPage({
    params: Promise.resolve({ slugOrId: "div" }),
    searchParams: Promise.resolve({ views }),
  })) as ReactElement<ShellProps>;
  return out.props;
}

const tokens = (p: ShellProps) => p.config.views.map((v) => v.token);

beforeEach(() => {
  vi.clearAllMocks();
  mockMatchDay.mockResolvedValue({ variant: "matchday" });
  mockMatchDayRound.mockResolvedValue(null);
  mockRoundFind.mockResolvedValue(null);
});

describe("kiosk page: the match day view", () => {
  test("a division of a league season: the view and its initial snapshot", async () => {
    mockEventFind.mockResolvedValue({ kind: "LEAGUE_SEASON" });
    const props = await render("matchday,standings", "e1");
    expect(tokens(props)).toEqual(["matchday", "standings"]);
    expect(mockMatchDay).toHaveBeenCalledWith("t1");
    expect(props.initialSnapshots.matchday).toEqual({ variant: "matchday" });
  });

  test("another tournament: the token is dropped", async () => {
    mockEventFind.mockResolvedValue({ kind: "STANDARD" });
    const props = await render("matchday,standings", "e1");
    expect(tokens(props)).toEqual(["standings"]);
    expect(mockMatchDay).not.toHaveBeenCalled();
  });

  test("only the match day asked for outside a league: the default views", async () => {
    const props = await render("matchday", null);
    expect(tokens(props)).toEqual(["standings", "pairings", "latest"]);
  });

  test("an individual tournament, or a team tournament outside an event, reads no event", async () => {
    await render("standings,pairings", "e1", "SWISS");
    await render("standings,pairings", null);
    expect(mockEventFind).not.toHaveBeenCalled();
  });
});

describe("kiosk page: a 1-against-1 match has no table", () => {
  test("the match in place of every table, once", async () => {
    expect(tokens(await render("standings,pairings,crosstable,latest", null, "KNOCKOUT", true))).toEqual(["ko-bracket", "pairings", "latest"]);
    expect(tokens(await render("pairings", null, "KNOCKOUT", true))).toEqual(["pairings"]);
  });

  test("an ordinary knockout keeps the views asked for", async () => {
    expect(tokens(await render("standings,ko-bracket", null, "KNOCKOUT"))).toEqual(["standings", "ko-bracket"]);
  });
});

describe("kiosk page: the header round (review m2)", () => {
  test("a league division: the round the match-day view shows, not the highest paired round", async () => {
    mockEventFind.mockResolvedValue({ kind: "LEAGUE_SEASON" });
    // A league round robin writes its whole schedule as PAIRED: the highest paired round is the last one.
    mockRoundFind.mockResolvedValue({ roundNumber: 7 });
    mockMatchDayRound.mockResolvedValue(3);
    const props = await render("standings", "e1");
    expect(mockMatchDayRound).toHaveBeenCalledWith("t1");
    expect(props.tournament.currentRoundNumber).toBe(3);
  });

  test("any other tournament: the highest paired round, as before", async () => {
    mockEventFind.mockResolvedValue({ kind: "STANDARD" });
    mockRoundFind.mockResolvedValue({ roundNumber: 7 });
    const props = await render("standings", "e1");
    expect(mockMatchDayRound).not.toHaveBeenCalled();
    expect(props.tournament.currentRoundNumber).toBe(7);
  });
});
