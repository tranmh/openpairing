/**
 * The pure rules of src/lib/league/held-results.ts (team leagues, Phase 6
 * item 7): which boards and bracket matches a public view holds back.
 */
import {
  heldBoardsExclusion,
  heldFromPublic,
  holdBackBracketMatches,
  withoutHeldBoards,
} from "../held-results";

const HELD_VIEW = { publicView: true, releaseResults: false };
const RELEASED_VIEW = { publicView: true, releaseResults: true };
const DIRECTOR_VIEW = { publicView: false, releaseResults: true };

describe("heldFromPublic", () => {
  it.each([
    ["ENTERED", false, true],
    ["CONFIRMED", false, true],
    ["DISPUTED", false, true],
    ["APPROVED", false, false],
    ["OPEN", false, false],
    [null, false, false],
    ["CONFIRMED", true, false],
    // An unread flag (a row of older shape) releases.
    ["CONFIRMED", undefined, false],
  ] as const)("%s with the release flag %s: held = %s", (status, release, held) => {
    expect(heldFromPublic(status, release)).toBe(held);
  });
});

describe("withoutHeldBoards", () => {
  const boards = [
    { id: "b1", status: "CONFIRMED" },
    { id: "b2", status: "OPEN" },
    { id: "b3", status: "APPROVED" },
  ];
  const statusOf = (b: { status: string }) => b.status;

  it("a public view of a division holding results back drops the boards of awaiting reports", () => {
    expect(withoutHeldBoards(boards, statusOf, HELD_VIEW).map((b) => b.id)).toEqual(["b2", "b3"]);
  });

  it("the released view and the dashboard keep every board (the same array)", () => {
    expect(withoutHeldBoards(boards, statusOf, RELEASED_VIEW)).toBe(boards);
    expect(withoutHeldBoards(boards, statusOf, DIRECTOR_VIEW)).toBe(boards);
  });
});

describe("heldBoardsExclusion", () => {
  it("is null without a division holding results back (the caller's query stays as it was)", () => {
    expect(heldBoardsExclusion([])).toBeNull();
  });

  it("excludes the boards of awaiting reports in the named divisions", () => {
    expect(heldBoardsExclusion(["t1"])).toEqual({
      NOT: {
        teamPairing: {
          awayTeamId: { not: null },
          reportStatus: { in: ["ENTERED", "CONFIRMED", "DISPUTED"] },
          round: { tournamentId: { in: ["t1"] } },
        },
      },
    });
  });
});

describe("holdBackBracketMatches", () => {
  const rounds = [
    {
      roundNumber: 1,
      teamPairings: [
        { id: "held", awayTeamId: "b", homeScore: 2, awayScore: 0, reportStatus: "CONFIRMED", boardPairings: [{ result: "WHITE_WIN" }, { result: "BLACK_WIN" }] },
        { id: "shown", awayTeamId: "d", homeScore: 1.5, awayScore: 0.5, reportStatus: "APPROVED", boardPairings: [{ result: "DRAW" }, { result: "BLACK_WIN" }] },
        { id: "bye", awayTeamId: null, homeScore: 2, awayScore: 0, reportStatus: "CONFIRMED", boardPairings: [] },
        { id: "boardless", awayTeamId: "f", homeScore: 2, awayScore: 0, reportStatus: "DISPUTED", boardPairings: [] },
      ],
    },
  ];

  it("a held match is open: 0–0, every board NOT_PLAYED; a boardless one gets one open board", () => {
    const [round] = holdBackBracketMatches(rounds, HELD_VIEW);
    const byId = Object.fromEntries(round.teamPairings.map((m) => [m.id, m]));
    expect(byId.held).toMatchObject({ homeScore: 0, awayScore: 0, boardPairings: [{ result: "NOT_PLAYED" }, { result: "NOT_PLAYED" }] });
    expect(byId.boardless).toMatchObject({ homeScore: 0, awayScore: 0, boardPairings: [{ result: "NOT_PLAYED" }] });
    expect(byId.shown).toBe(rounds[0].teamPairings[1]);
    // A bye is no match: never held.
    expect(byId.bye).toBe(rounds[0].teamPairings[2]);
  });

  it("the released view and the dashboard get the rounds as read", () => {
    expect(holdBackBracketMatches(rounds, RELEASED_VIEW)).toBe(rounds);
    expect(holdBackBracketMatches(rounds, DIRECTOR_VIEW)).toBe(rounds);
  });
});

describe("the awaiting-approval status set (final review: one definition)", () => {
  it("is every report status but OPEN and APPROVED, and the rankings SQL list is built from it", async () => {
    const { MatchReportStatus } = await import("@/generated/prisma/enums");
    const { AWAITING_APPROVAL_SQL, AWAITING_APPROVAL_STATUSES, reportAwaitsApproval } = await import("../match-decided");
    expect([...AWAITING_APPROVAL_STATUSES].sort()).toEqual(Object.values(MatchReportStatus).filter((s) => s !== "OPEN" && s !== "APPROVED").sort());
    expect(AWAITING_APPROVAL_SQL).toBe("'ENTERED','CONFIRMED','DISPUTED'");
    for (const s of Object.values(MatchReportStatus)) expect(reportAwaitsApproval(s)).toBe((AWAITING_APPROVAL_STATUSES as readonly string[]).includes(s));
  });
});
