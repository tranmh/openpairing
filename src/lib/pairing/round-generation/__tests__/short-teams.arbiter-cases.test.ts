/**
 * Arbiter cases for teams short of boards (final review, finding 12;
 * src/lib/pairing/round-generation/short-teams.ts): a team whose active
 * members cannot staff every board is paired anyway (each missing board lost
 * by forfeit); a Swiss / round-robin team without any active player is not
 * paired; a knockout team keeps its slot and loses every board. The readiness
 * GET names them as notices — they never block.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

const teamFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { team: { findMany: (...a: unknown[]) => teamFindMany(...a) } },
}));

import { isAcknowledged } from "@/lib/blocks/acks";
import { BLOCKS } from "@/lib/blocks/definitions";
import {
  loadShortTeamNotices,
  shortTeamNotices,
  shortTeamReport,
  type RosterTeam,
} from "../short-teams";

/** A team with members on the given boards; `w` marks a withdrawn player. */
function team(id: string, boards: (number | `${number}w`)[], opts: { active?: boolean; name?: string } = {}): RosterTeam {
  return {
    id,
    name: opts.name ?? id,
    active: opts.active ?? true,
    members: boards.map((b) =>
      typeof b === "number"
        ? { boardNumber: b, player: { active: true } }
        : { boardNumber: Number(b.slice(0, -1)), player: { active: false } },
    ),
  };
}

describe("shortTeamReport — Swiss team and team round robin", () => {
  test.each(["SWISS_TEAM", "RR_TEAM"] as const)("%s: a full team of 4 boards is not reported", (system) => {
    expect(shortTeamReport([team("A", [1, 2, 3, 4])], 4, system)).toEqual({ short: [], empty: [] });
  });

  test("three players for four boards: short by one", () => {
    expect(shortTeamReport([team("A", [1, 2, 3])], 4, "SWISS_TEAM").short).toEqual([{ id: "A", name: "A", missingBoards: 1 }]);
  });

  test("a withdrawn board-2 player with a reserve on board 5: the reserve moves up, nothing missing", () => {
    expect(shortTeamReport([team("A", [1, "2w", 3, 4, 5])], 4, "SWISS_TEAM")).toEqual({ short: [], empty: [] });
  });

  test("two withdrawn players and one reserve: short by one", () => {
    expect(shortTeamReport([team("A", [1, "2w", "3w", 4, 5])], 4, "RR_TEAM").short[0].missingBoards).toBe(1);
  });

  test("a single active player of an 8-board team: short by seven, still paired", () => {
    const report = shortTeamReport([team("A", ["1w", "2w", "3w", 4, "5w", "6w", "7w", "8w"])], 8, "SWISS_TEAM");
    expect(report.short).toEqual([{ id: "A", name: "A", missingBoards: 7 }]);
    expect(report.empty).toEqual([]);
  });

  test("every member withdrawn: not paired (empty), not counted as short", () => {
    const report = shortTeamReport([team("A", ["1w", "2w", "3w", "4w"])], 4, "SWISS_TEAM");
    expect(report).toEqual({ short: [], empty: [{ id: "A", name: "A" }] });
  });

  test("a team without any member at all: empty", () => {
    expect(shortTeamReport([team("A", [])], 4, "RR_TEAM").empty).toEqual([{ id: "A", name: "A" }]);
  });

  test("a withdrawn team is never reported, whatever its roster", () => {
    expect(shortTeamReport([team("A", [], { active: false }), team("B", [1], { active: false })], 4, "SWISS_TEAM")).toEqual({
      short: [],
      empty: [],
    });
  });

  test("more members than boards are never 'short'", () => {
    expect(shortTeamReport([team("A", [1, 2, 3, 4, 5, 6, 7, 8])], 4, "RR_TEAM").short).toEqual([]);
  });

  test("gaps in the board numbers do not matter: three active members are three seats", () => {
    expect(shortTeamReport([team("A", [1, 5, 9])], 4, "SWISS_TEAM").short[0].missingBoards).toBe(1);
  });

  test("a one-board team competition: one active player is enough", () => {
    expect(shortTeamReport([team("A", [1]), team("B", ["1w", 2])], 1, "SWISS_TEAM")).toEqual({ short: [], empty: [] });
  });

  test("teams are reported in the order given (the readiness reads by starting rank)", () => {
    const report = shortTeamReport([team("C", [1]), team("A", [1, 2]), team("B", [])], 4, "SWISS_TEAM");
    expect(report.short.map((t) => t.id)).toEqual(["C", "A"]);
    expect(report.empty.map((t) => t.id)).toEqual(["B"]);
  });
});

describe("shortTeamReport — team knockout", () => {
  test("every member withdrawn: short by all boards (keeps the bracket slot), never empty", () => {
    const report = shortTeamReport([team("A", ["1w", "2w", "3w", "4w"])], 4, "KNOCKOUT_TEAM");
    expect(report).toEqual({ short: [{ id: "A", name: "A", missingBoards: 4 }], empty: [] });
  });

  test("a roster-less knockout team: short by every board", () => {
    expect(shortTeamReport([team("A", [])], 6, "KNOCKOUT_TEAM").short[0].missingBoards).toBe(6);
  });

  test("a full knockout team is not reported", () => {
    expect(shortTeamReport([team("A", [1, 2])], 2, "KNOCKOUT_TEAM")).toEqual({ short: [], empty: [] });
  });
});

describe("shortTeamNotices — what the readiness panel says", () => {
  test("nothing to report: no notice", () => {
    expect(shortTeamNotices({ short: [], empty: [] })).toEqual([]);
  });

  test("short teams are named with their missing boards, in one notice", () => {
    const [notice] = shortTeamNotices({
      short: [
        { id: "A", name: "SK Ötigheim", missingBoards: 1 },
        { id: "B", name: "SV Böblingen II", missingBoards: 3 },
      ],
      empty: [],
    });
    expect(notice.code).toBe("TEAM_SHORT_OF_BOARDS");
    expect(notice.params).toEqual({ teams: "SK Ötigheim (1), SV Böblingen II (3)" });
    expect(notice.error).toEqual({ ns: "blocks", key: "reason.TEAM_SHORT_OF_BOARDS", params: notice.params });
    expect(notice.extra).toEqual({
      teams: [
        { id: "A", name: "SK Ötigheim", missingBoards: 1 },
        { id: "B", name: "SV Böblingen II", missingBoards: 3 },
      ],
    });
  });

  test("short and empty teams: two notices, short first", () => {
    const notices = shortTeamNotices({ short: [{ id: "A", name: "A", missingBoards: 2 }], empty: [{ id: "B", name: "B" }, { id: "C", name: "C" }] });
    expect(notices.map((n) => n.code)).toEqual(["TEAM_SHORT_OF_BOARDS", "TEAM_NO_ACTIVE_PLAYERS"]);
    expect(notices[1].params).toEqual({ teams: "B, C" });
  });

  test("a team name with a comma or RTL text is passed through unchanged", () => {
    const [notice] = shortTeamNotices({ short: [], empty: [{ id: "X", name: "نادي الشطرنج, القاهرة" }] });
    expect(notice.params).toEqual({ teams: "نادي الشطرنج, القاهرة" });
  });

  test("the notices are class ii and never acceptable (they block nothing, there is nothing to accept)", () => {
    for (const code of ["TEAM_SHORT_OF_BOARDS", "TEAM_NO_ACTIVE_PLAYERS"] as const) {
      expect(isAcknowledged(code, new Set([code]))).toBe(false);
      expect(BLOCKS[code].workarounds).toEqual(["openTeams", "openPlayers"]);
    }
  });
});

describe("loadShortTeamNotices — which tournaments are read", () => {
  beforeEach(() => teamFindMany.mockReset());
  const t = (status: "IN_PROGRESS" | "COMPLETED" | "SETUP" = "IN_PROGRESS") => ({ id: "T1", status, boardCount: 4 });

  test.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "PLACEMENT_BRACKET"] as const)(
    "individual system %s: no read, no notice",
    async (system) => {
      expect(await loadShortTeamNotices(t(), system)).toEqual([]);
      expect(teamFindMany).not.toHaveBeenCalled();
    },
  );

  test("no stage system (all stages completed): nothing", async () => {
    expect(await loadShortTeamNotices(t(), null)).toEqual([]);
    expect(teamFindMany).not.toHaveBeenCalled();
  });

  test("a finished team tournament: nothing", async () => {
    expect(await loadShortTeamNotices(t("COMPLETED"), "SWISS_TEAM")).toEqual([]);
    expect(teamFindMany).not.toHaveBeenCalled();
  });

  test("a team tournament before round 1 reads the teams by starting rank and reports them", async () => {
    teamFindMany.mockResolvedValue([team("A", [1, 2, 3]), team("B", ["1w"])]);
    const notices = await loadShortTeamNotices(t("SETUP"), "RR_TEAM");
    expect(teamFindMany.mock.calls[0][0]).toMatchObject({ where: { tournamentId: "T1" }, orderBy: { startingRank: "asc" } });
    expect(notices.map((n) => n.code)).toEqual(["TEAM_SHORT_OF_BOARDS", "TEAM_NO_ACTIVE_PLAYERS"]);
  });

  test("a team knockout with an emptied team: a short notice only", async () => {
    teamFindMany.mockResolvedValue([team("A", ["1w", "2w", "3w", "4w"])]);
    const notices = await loadShortTeamNotices(t(), "KNOCKOUT_TEAM");
    expect(notices.map((n) => n.code)).toEqual(["TEAM_SHORT_OF_BOARDS"]);
    expect(notices[0].params).toEqual({ teams: "A (4)" });
  });
});
