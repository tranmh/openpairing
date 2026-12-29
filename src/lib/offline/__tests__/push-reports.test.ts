import { describe, expect, it, vi } from "vitest";
import { applyPushedReports, changedResultMatchIds, type ServerReport } from "../push-apply";
import { relinkTeamOfficials } from "@/lib/backup-restore";

/**
 * Team leagues, Phase 5, offline: the match report of a pushed division
 * (`applyPushedReports`) and the officials given back after a same-tournament
 * restore (`relinkTeamOfficials`).
 */

const now = new Date("2026-12-20T18:00:00Z");
const confirmedAt = new Date("2026-12-19T12:00:00Z");

function server(id: string, boards: { id: string; result: string; officialResult?: string | null }[], over: Partial<ServerReport> = {}): ServerReport {
  return {
    id,
    reportStatus: "CONFIRMED",
    reportedById: "cap-a",
    reportedSide: "HOME",
    reportedAt: confirmedAt,
    reportLate: true,
    confirmedById: "cap-b",
    confirmedAt,
    approvedById: null,
    approvedAt: null,
    boardPairings: boards.map((b) => ({ id: b.id, result: b.result, officialResult: b.officialResult ?? null })),
    ...over,
  } as ServerReport;
}

describe("applyPushedReports", () => {
  it("review M6: outside league mode every pushed match is OPEN, nobody named — never APPROVED", () => {
    const plan = {
      teamPairing: [{ id: "m1", awayTeamId: "t2", reportStatus: "APPROVED", approvedById: "x" } as Record<string, unknown>],
      boardPairing: [{ id: "b1", teamPairingId: "m1", result: "DRAW" }],
    };
    const approvals = applyPushedReports(plan, [server("m1", [{ id: "b1", result: "WHITE_WIN" }])], { userId: "director", now, lineupDivision: false });
    expect(approvals).toEqual([]);
    expect(plan.teamPairing[0]).toMatchObject({ reportStatus: "OPEN", approvedById: null, reportedById: null, confirmedById: null, reportLate: false });
  });

  it("review m15: an approval made offline without a board change arrives APPROVED by the pushing director and is returned", () => {
    const plan = {
      teamPairing: [{ id: "m1", roundId: "r1", homeTeamId: "t1", awayTeamId: "t2", homeScore: 1, awayScore: 0, reportStatus: "APPROVED" } as Record<string, unknown>],
      boardPairing: [{ id: "b1", teamPairingId: "m1", result: "WHITE_WIN", officialResult: null }],
    };
    const approvals = applyPushedReports(plan, [server("m1", [{ id: "b1", result: "WHITE_WIN" }], { reportStatus: "DISPUTED" })], { userId: "director", now, lineupDivision: true });
    expect(plan.teamPairing[0]).toMatchObject({ reportStatus: "APPROVED", approvedById: "director", approvedAt: now, reportedById: "cap-a", confirmedById: "cap-b" });
    expect(approvals).toEqual([{ id: "m1", roundId: "r1", homeTeamId: "t1", awayTeamId: "t2", homeScore: 1, awayScore: 0, before: "DISPUTED" }]);
  });

  it("review m15: an unchanged match the laptop still has as the server's status is not approved by the push", () => {
    const plan = {
      teamPairing: [{ id: "m1", awayTeamId: "t2", reportStatus: "ENTERED" } as Record<string, unknown>],
      boardPairing: [{ id: "b1", teamPairingId: "m1", result: "WHITE_WIN", officialResult: null }],
    };
    const approvals = applyPushedReports(plan, [server("m1", [{ id: "b1", result: "WHITE_WIN" }], { reportStatus: "ENTERED", confirmedById: null, confirmedAt: null })], { userId: "director", now, lineupDivision: true });
    expect(approvals).toEqual([]);
    expect(plan.teamPairing[0]).toMatchObject({ reportStatus: "ENTERED", approvedById: null });
  });

  it("a match the push leaves unchanged keeps the server's report", () => {
    const plan = {
      teamPairing: [{ id: "m1", awayTeamId: "t2", reportStatus: "OPEN", reportedById: "laptop-user" }],
      boardPairing: [{ id: "b1", teamPairingId: "m1", result: "WHITE_WIN", officialResult: null }],
    };
    applyPushedReports(plan, [server("m1", [{ id: "b1", result: "WHITE_WIN" }])], { userId: "director", now, lineupDivision: true });
    expect(plan.teamPairing[0]).toMatchObject({ reportStatus: "CONFIRMED", reportedById: "cap-a", confirmedById: "cap-b", approvedById: null });
  });

  it("a match the arbiter changed offline arrives APPROVED by the pushing director, the online history kept", () => {
    const plan = {
      teamPairing: [{ id: "m1", awayTeamId: "t2" } as Record<string, unknown>],
      boardPairing: [{ id: "b1", teamPairingId: "m1", result: "DRAW" }],
    };
    applyPushedReports(plan, [server("m1", [{ id: "b1", result: "WHITE_WIN" }])], { userId: "director", now, lineupDivision: true });
    expect(plan.teamPairing[0]).toMatchObject({
      reportStatus: "APPROVED",
      approvedById: "director",
      approvedAt: now,
      reportedById: "cap-a",
      confirmedById: "cap-b",
      reportLate: true,
    });
  });

  it("a match entered offline only (no server report) arrives APPROVED; an official score changed offline counts as a change", () => {
    const plan = {
      teamPairing: [
        { id: "new", awayTeamId: "t2" } as Record<string, unknown>,
        { id: "m2", awayTeamId: "t4" } as Record<string, unknown>,
      ],
      boardPairing: [
        { id: "b9", teamPairingId: "new", result: "BLACK_WIN" },
        { id: "b2", teamPairingId: "m2", result: "WHITE_WIN", officialResult: "BLACK_WIN" },
      ],
    };
    applyPushedReports(plan, [server("m2", [{ id: "b2", result: "WHITE_WIN" }], { reportStatus: "APPROVED", approvedById: "online-director", approvedAt: confirmedAt })], {
      userId: "director",
      now,
      lineupDivision: true,
    });
    expect(plan.teamPairing[0]).toMatchObject({ reportStatus: "APPROVED", approvedById: "director", reportedById: null });
    expect(plan.teamPairing[1]).toMatchObject({ reportStatus: "APPROVED", approvedById: "director", approvedAt: now });
  });

  it("a changed match with an open board goes back to OPEN, nobody named; a bye too", () => {
    const plan = {
      teamPairing: [
        { id: "m1", awayTeamId: "t2" } as Record<string, unknown>,
        { id: "bye", awayTeamId: null } as Record<string, unknown>,
      ],
      boardPairing: [{ id: "b1", teamPairingId: "m1", result: "NOT_PLAYED" }],
    };
    applyPushedReports(plan, [server("m1", [{ id: "b1", result: "WHITE_WIN" }])], { userId: "director", now, lineupDivision: true });
    expect(plan.teamPairing[0]).toMatchObject({ reportStatus: "OPEN", reportedById: null, confirmedById: null, approvedById: null, reportLate: false });
    expect(plan.teamPairing[1]).toMatchObject({ reportStatus: "OPEN", approvedById: null });
  });
});

describe("applyPushedReports / changedResultMatchIds: a team's withdrawal (league WTO port, phase 5, SVW WTO § 8 (2))", () => {
  const opts = { userId: "director", now, lineupDivision: true };
  const openServer = (id: string, over: Partial<ServerReport> = {}) =>
    server(id, [], { reportStatus: "OPEN", reportedById: null, reportedSide: null, reportedAt: null, reportLate: false, confirmedById: null, confirmedAt: null, homeScore: 0, awayScore: 0, withdrawalForfeit: false, ...over });

  it("a boardless forfeit rest written offline arrives APPROVED by rule — nobody named, no trail, no approval push", () => {
    const plan = {
      teamPairing: [{ id: "m1", awayTeamId: "t2", homeScore: 4, awayScore: 0, withdrawalForfeit: true, reportStatus: "APPROVED" } as Record<string, unknown>],
      boardPairing: [] as Record<string, unknown>[],
    };
    const srv = [openServer("m1")];
    expect(changedResultMatchIds(plan, srv)).toEqual(["m1"]);
    expect(applyPushedReports(plan, srv, opts)).toEqual([]);
    expect(plan.teamPairing[0]).toMatchObject({ reportStatus: "APPROVED", approvedById: null, approvedAt: now, reportedById: null, confirmedById: null });
  });

  it("a reinstatement offline (score back to 0–0, flag off) reopens the server's by-rule report", () => {
    const plan = {
      teamPairing: [{ id: "m1", awayTeamId: "t2", homeScore: 0, awayScore: 0, withdrawalForfeit: false, reportStatus: "OPEN" } as Record<string, unknown>],
      boardPairing: [] as Record<string, unknown>[],
    };
    const srv = [openServer("m1", { reportStatus: "APPROVED", approvedAt: confirmedAt, homeScore: 4, withdrawalForfeit: true })];
    expect(changedResultMatchIds(plan, srv)).toEqual(["m1"]);
    applyPushedReports(plan, srv, opts);
    expect(plan.teamPairing[0]).toMatchObject({ reportStatus: "OPEN", approvedById: null, approvedAt: null });
  });

  it("a forfeit rest the server wrote before the checkout comes back unchanged: the server's report, nothing judged", () => {
    const plan = {
      teamPairing: [{ id: "m1", awayTeamId: "t2", homeScore: 4, awayScore: 0, withdrawalForfeit: true, reportStatus: "APPROVED" } as Record<string, unknown>],
      boardPairing: [] as Record<string, unknown>[],
    };
    const srv = [openServer("m1", { reportStatus: "APPROVED", approvedAt: confirmedAt, homeScore: 4, withdrawalForfeit: true })];
    expect(changedResultMatchIds(plan, srv)).toEqual([]);
    expect(applyPushedReports(plan, srv, opts)).toEqual([]);
    expect(plan.teamPairing[0]).toMatchObject({ reportStatus: "APPROVED", approvedById: null, approvedAt: confirmedAt });
  });

  it("the flag alone is a change; a boardless match without the flag stays OPEN", () => {
    const plan = {
      teamPairing: [
        { id: "m1", awayTeamId: "t2", homeScore: 1, awayScore: 0, withdrawalForfeit: true, reportStatus: "APPROVED" } as Record<string, unknown>,
        { id: "m2", awayTeamId: "t4", homeScore: 2, awayScore: 0, reportStatus: "APPROVED" } as Record<string, unknown>,
      ],
      boardPairing: [{ id: "b1", teamPairingId: "m1", result: "WHITE_WIN_FORFEIT", withdrawalForfeit: true }] as Record<string, unknown>[],
    };
    const srv = [
      server_("m1", [{ id: "b1", result: "WHITE_WIN_FORFEIT" }]),
      openServer("m2"),
    ];
    expect(changedResultMatchIds(plan, srv).sort()).toEqual(["m1", "m2"]);
    const approvals = applyPushedReports(plan, srv, opts);
    // With boards: the pushing director's approval (the documented push rule).
    expect(approvals.map((a) => a.id)).toEqual(["m1"]);
    expect(plan.teamPairing[1]).toMatchObject({ reportStatus: "OPEN", approvedById: null });
  });

  it("changedResultMatchIds: a new match counts, an unchanged one and a bye do not", () => {
    const plan = {
      teamPairing: [
        { id: "same", awayTeamId: "t2" },
        { id: "new", awayTeamId: "t4" },
        { id: "bye", awayTeamId: null },
      ] as Record<string, unknown>[],
      boardPairing: [
        { id: "b1", teamPairingId: "same", result: "DRAW", officialResult: null },
        { id: "b2", teamPairingId: "new", result: "DRAW" },
      ] as Record<string, unknown>[],
    };
    expect(changedResultMatchIds(plan, [server_("same", [{ id: "b1", result: "DRAW" }])])).toEqual(["new"]);
  });
});

function server_(id: string, boards: { id: string; result: string; officialResult?: string | null }[], over: Partial<ServerReport> = {}): ServerReport {
  return server(id, boards, { withdrawalForfeit: false, homeScore: 0, awayScore: 0, ...over });
}

describe("relinkTeamOfficials", () => {
  it("gives each official back to the restored team of the same name; an ambiguous or missing name gets none", async () => {
    const createMany = vi.fn(async () => ({ count: 0 }));
    const at = new Date("2026-01-01T00:00:00Z");
    await relinkTeamOfficials(
      { teamOfficial: { createMany } } as never,
      [
        { userId: "u1", role: "CAPTAIN", createdById: "d", createdAt: at, team: { name: "SK Nord" } },
        { userId: "u2", role: "DEPUTY", createdById: null, createdAt: at, team: { name: "Twice" } },
        { userId: "u3", role: "MAIL_RECIPIENT", createdById: null, createdAt: at, team: { name: "Gone" } },
      ],
      [
        { id: "new-nord", name: "SK Nord" },
        { id: "t-a", name: "Twice" },
        { id: "t-b", name: "Twice" },
      ],
    );
    expect(createMany).toHaveBeenCalledWith({
      data: [{ teamId: "new-nord", userId: "u1", role: "CAPTAIN", createdById: "d", createdAt: at }],
      skipDuplicates: true,
    });
  });

  it("writes nothing without officials", async () => {
    const createMany = vi.fn();
    await relinkTeamOfficials({ teamOfficial: { createMany } } as never, [], [{ id: "t", name: "T" }]);
    expect(createMany).not.toHaveBeenCalled();
  });
});
