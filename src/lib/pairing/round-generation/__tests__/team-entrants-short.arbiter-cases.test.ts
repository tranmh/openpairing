/**
 * Arbiter cases for the teams of a team round: which teams are paired, the
 * readiness notices for teams short of boards or without any active player,
 * and the bye match of a team (Swiss team, team round robin) and of a
 * bracket slot (team knockout).
 *
 * Rules (short-teams.ts, team-entrants.ts doc comments): a team short of
 * boards is paired by all three systems, each missing board lost by forfeit;
 * a Swiss / round-robin team without any active player is not paired, a
 * knockout team keeps its slot and loses every board; withdrawn teams are
 * neither paired nor named; a finished tournament or an individual system
 * gets no notice. A team bye is worth `pointsForBye` × boards board points
 * (the standings' rule, src/lib/tiebreak/team-context.ts); a bracket bye
 * scores `matchPointsForBye` and writes no boards.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const findMany = vi.fn();
vi.mock("@/lib/db", () => ({ db: { team: { findMany: (...a: unknown[]) => findMany(...a) } } }));

import {
  loadShortTeamNotices,
  shortTeamNotices,
  shortTeamReport,
  type RosterTeam,
} from "../short-teams";
import {
  bracketTeamByeMatch,
  eligibleTeamEntrants,
  teamByeMatch,
  teamLineup,
  type TeamEntrant,
} from "../team-entrants";

const rosterTeam = (id: string, n: number, opts: { inactive?: number[]; active?: boolean; name?: string } = {}): RosterTeam => ({
  id,
  name: opts.name ?? `Team ${id}`,
  active: opts.active ?? true,
  members: Array.from({ length: n }, (_, i) => ({ boardNumber: i + 1, player: { active: !(opts.inactive ?? []).includes(i + 1) } })),
});

describe("shortTeamReport", () => {
  it("full teams: nothing to report", () => {
    expect(shortTeamReport([rosterTeam("a", 4), rosterTeam("b", 6)], 4, "SWISS_TEAM")).toEqual({ short: [], empty: [] });
  });

  it.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const)("%s: a team of 3 on 4 boards is short by 1", (system) => {
    expect(shortTeamReport([rosterTeam("a", 3)], 4, system).short).toEqual([{ id: "a", name: "Team a", missingBoards: 1 }]);
  });

  it("a withdrawn player without a reserve makes the team short", () => {
    expect(shortTeamReport([rosterTeam("a", 4, { inactive: [1] })], 4, "SWISS_TEAM").short[0].missingBoards).toBe(1);
  });

  it("a withdrawn player covered by a reserve: not short", () => {
    expect(shortTeamReport([rosterTeam("a", 5, { inactive: [1] })], 4, "SWISS_TEAM").short).toEqual([]);
  });

  it.each(["SWISS_TEAM", "RR_TEAM"] as const)("%s: a team with no active player is not paired (empty)", (system) => {
    expect(shortTeamReport([rosterTeam("a", 4, { inactive: [1, 2, 3, 4] })], 4, system)).toEqual({
      short: [],
      empty: [{ id: "a", name: "Team a" }],
    });
  });

  it("SWISS_TEAM: a team without any member is empty too", () => {
    expect(shortTeamReport([rosterTeam("a", 0)], 4, "SWISS_TEAM").empty).toEqual([{ id: "a", name: "Team a" }]);
  });

  it("KNOCKOUT_TEAM: a team with no active player keeps its slot and is short on every board", () => {
    expect(shortTeamReport([rosterTeam("a", 4, { inactive: [1, 2, 3, 4] })], 4, "KNOCKOUT_TEAM")).toEqual({
      short: [{ id: "a", name: "Team a", missingBoards: 4 }],
      empty: [],
    });
  });

  it("a withdrawn team is never named, however empty", () => {
    expect(shortTeamReport([rosterTeam("a", 0, { active: false }), rosterTeam("b", 1, { active: false })], 4, "SWISS_TEAM")).toEqual({
      short: [],
      empty: [],
    });
  });

  it("keeps the given team order and sorts short and empty apart", () => {
    const r = shortTeamReport(
      [rosterTeam("c", 2), rosterTeam("a", 0), rosterTeam("b", 3), rosterTeam("d", 4)],
      4,
      "RR_TEAM",
    );
    expect(r.short.map((t) => [t.id, t.missingBoards])).toEqual([
      ["c", 2],
      ["b", 1],
    ]);
    expect(r.empty.map((t) => t.id)).toEqual(["a"]);
  });

  it("one board per team: any active player is enough", () => {
    expect(shortTeamReport([rosterTeam("a", 3, { inactive: [1, 2] })], 1, "SWISS_TEAM")).toEqual({ short: [], empty: [] });
  });
});

describe("shortTeamNotices", () => {
  it("no short or empty team: no notice", () => {
    expect(shortTeamNotices({ short: [], empty: [] })).toEqual([]);
  });

  it("short teams are listed with their missing boards", () => {
    const [n] = shortTeamNotices({
      short: [
        { id: "a", name: "SV Müller", missingBoards: 1 },
        { id: "b", name: "SC Ost", missingBoards: 2 },
      ],
      empty: [],
    });
    expect(n.code).toBe("TEAM_SHORT_OF_BOARDS");
    expect(n.params).toEqual({ teams: "SV Müller (1), SC Ost (2)" });
    expect(n.error).toEqual({ ns: "blocks", key: "reason.TEAM_SHORT_OF_BOARDS", params: { teams: "SV Müller (1), SC Ost (2)" } });
    expect(n.extra).toEqual({ teams: [{ id: "a", name: "SV Müller", missingBoards: 1 }, { id: "b", name: "SC Ost", missingBoards: 2 }] });
  });

  it("empty teams are listed by name", () => {
    const [n] = shortTeamNotices({ short: [], empty: [{ id: "x", name: "Ghosts" }] });
    expect(n).toMatchObject({ code: "TEAM_NO_ACTIVE_PLAYERS", params: { teams: "Ghosts" } });
  });

  it("both kinds: short first, then empty", () => {
    const n = shortTeamNotices({ short: [{ id: "a", name: "A", missingBoards: 1 }], empty: [{ id: "b", name: "B" }] });
    expect(n.map((x) => x.code)).toEqual(["TEAM_SHORT_OF_BOARDS", "TEAM_NO_ACTIVE_PLAYERS"]);
  });
});

describe("loadShortTeamNotices", () => {
  beforeEach(() => findMany.mockReset());
  const t = (status: "SETUP" | "IN_PROGRESS" | "COMPLETED") => ({ id: "tour", status, boardCount: 4 });

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "PLACEMENT_BRACKET"] as const)("%s: an individual system reads nothing", async (system) => {
    expect(await loadShortTeamNotices(t("IN_PROGRESS"), system)).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("no system known: nothing", async () => {
    expect(await loadShortTeamNotices(t("IN_PROGRESS"), null)).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("a finished tournament: no notice", async () => {
    expect(await loadShortTeamNotices(t("COMPLETED"), "SWISS_TEAM")).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("reads the tournament's teams in starting-rank order and names the short one", async () => {
    findMany.mockResolvedValue([rosterTeam("a", 4), rosterTeam("b", 2, { name: "Bayern" })]);
    const notices = await loadShortTeamNotices(t("SETUP"), "RR_TEAM");
    expect(findMany.mock.calls[0][0]).toMatchObject({ where: { tournamentId: "tour" }, orderBy: { startingRank: "asc" } });
    expect(notices.map((n) => n.params)).toEqual([{ teams: "Bayern (2)" }]);
  });
});

// ---- team-entrants ---------------------------------------------------------

const member = (id: string, boardNumber: number, active = true) => ({
  boardNumber,
  player: { id, active, ratingNational: 0, ratingInternational: 0, ratingNationalAtStart: null, ratingInternationalAtStart: null },
});
const entrant = (id: string, members: ReturnType<typeof member>[], active = true) =>
  ({ id, active, members }) as unknown as TeamEntrant;

describe("eligibleTeamEntrants", () => {
  it("a team of one active player on 4 boards is still paired", () => {
    expect(eligibleTeamEntrants([entrant("t", [member("a", 1)])]).map((t) => t.id)).toEqual(["t"]);
  });

  it("a team whose only active player is a reserve is paired", () => {
    expect(eligibleTeamEntrants([entrant("t", [member("a", 1, false), member("r", 9)])])).toHaveLength(1);
  });

  it("a team without members is not paired", () => {
    expect(eligibleTeamEntrants([entrant("t", [])])).toEqual([]);
  });

  it("a withdrawn team with a full roster is not paired", () => {
    expect(eligibleTeamEntrants([entrant("t", [member("a", 1), member("b", 2)], false)])).toEqual([]);
  });

  it("keeps the starting-rank order of the input", () => {
    const teams = [entrant("t3", [member("a", 1)]), entrant("t1", []), entrant("t2", [member("b", 1)])];
    expect(eligibleTeamEntrants(teams).map((t) => t.id)).toEqual(["t3", "t2"]);
  });

  it("every team withdrawn: nobody to pair", () => {
    expect(eligibleTeamEntrants([entrant("a", [member("x", 1)], false), entrant("b", [member("y", 1)], false)])).toEqual([]);
  });
});

describe("teamLineup", () => {
  it("keeps every member, withdrawn ones flagged, in the loaded order", () => {
    expect(teamLineup(entrant("t", [member("b", 2), member("a", 1, false)]))).toEqual([
      { playerId: "b", boardNumber: 2, active: true },
      { playerId: "a", boardNumber: 1, active: false },
    ]);
  });
});

describe("teamByeMatch", () => {
  const lineup = (n: number, inactive: number[] = []) =>
    Array.from({ length: n }, (_, i) => ({ playerId: `p${i + 1}`, boardNumber: i + 1, active: !inactive.includes(i + 1) }));

  it("a full bye on 4 boards: 4–0, a BYE board for each player", () => {
    const m = teamByeMatch("T", lineup(4), { boardCount: 4, pointsForBye: 1 }, "BYE");
    expect(m.homeScore).toBe(4);
    expect(m.awayScore).toBe(0);
    expect(m.awayTeamId).toBeNull();
    expect(m.boards.map((b) => [b.boardNumber, b.whitePlayerId, b.blackPlayerId, b.result, b.whiteIsHome])).toEqual([
      [1, "p1", null, "BYE", true],
      [2, "p2", null, "BYE", true],
      [3, "p3", null, "BYE", true],
      [4, "p4", null, "BYE", true],
    ]);
  });

  it("a half-point bye on 6 boards: 3 board points", () => {
    expect(teamByeMatch("T", lineup(6), { boardCount: 6, pointsForBye: 0.5 }, "HALF_POINT_BYE").homeScore).toBe(3);
  });

  it("a zero-point bye: 0–0", () => {
    const m = teamByeMatch("T", lineup(4), { boardCount: 4, pointsForBye: 0 }, "ZERO_POINT_BYE");
    expect([m.homeScore, m.awayScore]).toEqual([0, 0]);
  });

  it("a short team's bye is worth the full bye (standings rule), boards only for its players", () => {
    const m = teamByeMatch("T", lineup(4, [2, 4]), { boardCount: 4, pointsForBye: 1 }, "BYE");
    expect(m.homeScore).toBe(4);
    expect(m.boards.map((b) => [b.boardNumber, b.whitePlayerId])).toEqual([
      [1, "p1"],
      [2, "p3"],
    ]);
  });

  it("reserves beyond the board count get no bye board", () => {
    expect(teamByeMatch("T", lineup(7), { boardCount: 4, pointsForBye: 1 }, "BYE").boards).toHaveLength(4);
  });

  it("the pre-filled round's flag is carried", () => {
    expect(teamByeMatch("T", lineup(1), { boardCount: 1, pointsForBye: 1 }, "BYE", { isManual: false }).isManual).toBe(false);
  });

  it("without the flag no isManual key is written", () => {
    expect("isManual" in teamByeMatch("T", lineup(1), { boardCount: 1, pointsForBye: 1 }, "BYE")).toBe(false);
  });
});

describe("bracketTeamByeMatch (team knockout)", () => {
  it("advances the team with the bye's match points and no boards", () => {
    expect(bracketTeamByeMatch("T", { matchPointsForBye: 2 }, { koBracketSlot: 3, koMatchNumber: 1 })).toEqual({
      homeTeamId: "T",
      awayTeamId: null,
      homeScore: 2,
      koBracketSlot: 3,
      koMatchNumber: 1,
      boards: [],
    });
  });

  it("writes no away score", () => {
    expect("awayScore" in bracketTeamByeMatch("T", { matchPointsForBye: 0 }, { koBracketSlot: 1, koMatchNumber: 1 })).toBe(false);
  });
});
