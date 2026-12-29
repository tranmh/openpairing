/**
 * The pure restore rules of team leagues (Phase 5 review m21 / M6), as a table
 * written from the decisions, not from the code: which restored team an
 * official or invitation belongs to, and what a restored match report becomes.
 */
import { matchRestoredTeam, restoredReportStatus, settlePlannedReports } from "@/lib/backup-restore";

const restored = [
  { id: "new-a", name: "Alpha", sourceId: "old-a" },
  { id: "new-b1", name: "Beta", sourceId: "old-b1" },
  { id: "new-b2", name: "Beta", sourceId: "old-b2" },
  { id: "new-c", name: "Gamma", sourceId: null },
];

describe("matchRestoredTeam", () => {
  test.each([
    ["the backed-up id wins over a changed name", { teamId: "old-a", name: "Alpha (renamed)" }, { teamId: "new-a" }],
    ["the id separates two teams of one name", { teamId: "old-b2", name: "Beta" }, { teamId: "new-b2" }],
    ["no id in the backup: the unique name", { teamId: "gone", name: "Gamma" }, { teamId: "new-c" }],
    ["no id, two teams of the name: ambiguous", { teamId: "gone", name: "Beta" }, { reason: "ambiguous" }],
    ["neither id nor name: missing", { teamId: "gone", name: "Delta" }, { reason: "missing" }],
    ["an official without a team id (older rows): by name", { teamId: null, name: "Alpha" }, { teamId: "new-a" }],
  ])("%s", (_label, before, expected) => {
    expect(matchRestoredTeam(before, restored)).toEqual(expected);
  });
});

describe("restoredReportStatus", () => {
  const played = [{ result: "WHITE_WIN" }, { result: "DRAW" }];
  test.each([
    ["OPEN stays", "OPEN", "away", played, "keep"],
    ["OPEN on a bye stays (nothing to reset)", "OPEN", null, [], "keep"],
    ["ENTERED on decided boards stays", "ENTERED", "away", played, "keep"],
    ["CONFIRMED on decided boards stays", "CONFIRMED", "away", played, "keep"],
    ["APPROVED on decided boards stays", "APPROVED", "away", played, "keep"],
    ["DISPUTED → entered (no disputes in a backup)", "DISPUTED", "away", played, "entered"],
    ["APPROVED without boards → open", "APPROVED", "away", [], "open"],
    ["ENTERED with an open board → open", "ENTERED", "away", [{ result: "WHITE_WIN" }, { result: "NOT_PLAYED" }], "open"],
    ["DISPUTED with an open board → open", "DISPUTED", "away", [{ result: "NOT_PLAYED" }], "open"],
    ["a report on a bye → open", "APPROVED", null, played, "open"],
  ])("%s", (_label, reportStatus, awayTeamId, boards, expected) => {
    expect(restoredReportStatus({ reportStatus, awayTeamId, boards })).toBe(expected);
  });
});

test("settlePlannedReports clears every who / when column of a reset and only the confirmation of a reopened dispute", () => {
  const stamps = { reportedById: "u1", reportedSide: "HOME", reportedAt: new Date(), reportLate: true, confirmedById: "u2", confirmedAt: new Date(), approvedById: "u3", approvedAt: new Date() };
  const plan = {
    teamPairing: [
      { id: "m1", awayTeamId: "b", reportStatus: "APPROVED", ...stamps },
      { id: "m2", awayTeamId: "b", reportStatus: "DISPUTED", ...stamps },
      { id: "m3", awayTeamId: "b", reportStatus: "CONFIRMED", ...stamps },
    ],
    boardPairing: [
      { teamPairingId: "m2", result: "DRAW" },
      { teamPairingId: "m3", result: "WHITE_WIN" },
    ],
  };
  expect(settlePlannedReports(plan as never)).toEqual({ reset: 1, disputesReopened: 1 });
  expect(plan.teamPairing[0]).toMatchObject({ reportStatus: "OPEN", reportedById: null, reportedSide: null, reportedAt: null, reportLate: false, confirmedById: null, approvedById: null });
  expect(plan.teamPairing[1]).toMatchObject({ reportStatus: "ENTERED", reportedById: "u1", reportedSide: "HOME", confirmedById: null, confirmedAt: null });
  expect(plan.teamPairing[2]).toMatchObject({ reportStatus: "CONFIRMED", confirmedById: "u2", approvedById: "u3" });
});
