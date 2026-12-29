import type { MatchLineupsJson } from "@/lib/league/lineup-route";
import { choicesOf, draftEntries, draftViolations, openCrossTeamViolations, settingsOf, submitEntries, violationBoards, type LineupSideJson } from "../lineup-logic";
import { loadLineups, submitLineup, withdrawLineup } from "../lineup-api";
import { fakeApi } from "@/test/fake-api";

const squadEntry = (rank: number, extra: object = {}) => ({
  id: `e${rank}`,
  rank,
  name: `S${rank}`,
  // Regulars of the team (club team 1): its list in rank order (SVW WTO § 12 (1)).
  teamNumber: 1,
  reserveTeamNumber: null,
  reserveRank: null,
  isGuest: false,
  status: "APPROVED" as const,
  validFrom: null,
  validUntil: null,
  appearances: { byTeam: {}, total: 0, forfeits: 0 },
  ...extra,
});

const sideJson = (extra: Partial<LineupSideJson> = {}): LineupSideJson =>
  ({
    team: { id: "t1", name: "Club A", clubTeamNumber: 1 },
    squadSource: "live",
    squad: [squadEntry(1), squadEntry(2), squadEntry(3, { status: "PENDING" })],
    players: [{ id: "p9", name: "Outsider" }],
    lineup: null,
    violations: [],
    ...extra,
  }) as unknown as LineupSideJson;

const json = (home: LineupSideJson, rules: string[] = ["boardOrder", "emptyNotLast", "notApproved", "notInSquad", "duplicate", "lockIn"]) =>
  ({
    boardCount: 3,
    matchDate: null,
    rules,
    settings: { minPlayers: null, forfeitCap: null, guestQuota: null, lockInAppearances: 2 },
    home,
    away: null,
  }) as unknown as MatchLineupsJson;

describe("lineup-logic", () => {
  test("choices from a stored lineup, and back to the request body", () => {
    const s = sideJson({
      lineup: { entries: [{ board: 1, squadEntryId: "e1", playerId: "x" }, { board: 3, squadEntryId: null, playerId: "p9" }], acceptedRules: [], submittedAt: "" },
    } as never);
    const choices = choicesOf(s, 3);
    expect(choices).toEqual(["s:e1", "", "p:p9"]);
    expect(submitEntries(choices)).toEqual([
      { board: 1, squadEntryId: "e1" },
      { board: 3, playerId: "p9" },
    ]);
    expect(draftEntries(s, choices).map((e) => [e.board, e.name, e.rank])).toEqual([
      [1, "S1", 1],
      [3, "Outsider", null],
    ]);
  });

  test("the draft's single-team violations; cross-team rules are left to the server", () => {
    const j = json(sideJson());
    expect(settingsOf(j).enabled.boardOrder).toBe(true);
    expect(settingsOf(j).enabled.tooHigh).toBe(false);
    const v = draftViolations(j, "home", ["s:e2", "", "s:e3"]);
    expect(v.map((x) => [x.rule, x.board])).toEqual([
      ["emptyNotLast", 2],
      ["notApproved", 3],
    ]);
    expect(draftViolations(j, "home", ["s:e2", "s:e1", "p:p9"]).map((x) => x.rule)).toEqual(["boardOrder", "notInSquad"]);
    expect(draftViolations(j, "away", ["s:e1"])).toEqual([]);
  });

  test("the stored cross-team violations not yet accepted; the boards a violation names", () => {
    const s = sideJson({
      lineup: { entries: [], acceptedRules: ["sameDay"], submittedAt: "" },
      violations: [
        { rule: "sameDay", side: "home", board: 1 },
        { rule: "lockIn", side: "home", board: 2 },
        { rule: "boardOrder", side: "home", board: 2 },
      ],
    } as never);
    expect(openCrossTeamViolations(s).map((v) => v.rule)).toEqual(["lockIn"]);
    expect(violationBoards({ board: null, boards: [1, 3] })).toEqual([1, 3]);
    expect(violationBoards({ board: 2 })).toEqual([2]);
    expect(violationBoards({ board: null })).toEqual([]);
  });
});

describe("lineup-api", () => {
  test("URL, method and body of each request", async () => {
    const api = fakeApi();
    api.on("GET", "/api/tournaments/t/team-matches/m/lineups", { status: 200, body: {} });
    api.on("PUT", "/api/tournaments/t/team-matches/m/lineups/home", { status: 200, body: {} });
    api.on("DELETE", "/api/tournaments/t/team-matches/m/lineups/away", { status: 200, body: {} });
    expect((await loadLineups("t", "m")).ok).toBe(true);
    expect((await submitLineup("t", "m", "home", [{ board: 1, squadEntryId: "e1" }], ["LINEUP_BOARD_ORDER"])).ok).toBe(true);
    expect((await withdrawLineup("t", "m", "away")).ok).toBe(true);
    expect(api.sent("PUT", "/api/tournaments/t/team-matches/m/lineups/home")[0].body).toEqual({
      entries: [{ board: 1, squadEntryId: "e1" }],
      acknowledge: ["LINEUP_BOARD_ORDER"],
    });
    vi.unstubAllGlobals();
  });
});
