/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import { redactForPublic, type RawAuditEvent } from "@/lib/audit/redact";

/**
 * Team leagues, final review B1: the public audit feed (anonymous) must not
 * publish what every other public surface holds back — a captain report's
 * board results and raw report status, a dispute's claimed results, the
 * director's internal remark, a captain's postponement reason, the user ids
 * of the officials' invitations, the open blocks of a captain's lineup.
 */
function ev(over: Partial<RawAuditEvent> & Pick<RawAuditEvent, "type" | "payload">): RawAuditEvent {
  return {
    id: "e1",
    tournamentId: "t1",
    severity: "NOTICE",
    actorKind: "USER",
    actorUserId: "u1",
    actorLabel: null,
    actor: null,
    entityType: "teamPairing",
    entityId: "m1",
    createdAt: new Date("2026-12-19T10:00:00Z"),
    ...over,
  };
}

describe("redactForPublic — captain report trail rows", () => {
  for (const [type, step] of [
    ["RESULT_ENTERED", "entered"],
    ["RESULT_OVERRIDDEN", "corrected"],
    ["DISPUTE_OPENED", "disputed"],
    ["RESULT_SUBMISSION_DECIDED", "confirmed"],
  ] as const) {
    test(`${type} (${step}): no board results, no claimed results, no report status`, () => {
      const out = redactForPublic(
        ev({
          type,
          payload: {
            before: { reportStatus: "OPEN" },
            after: { reportStatus: "ENTERED" },
            meta: {
              report: step,
              roundNumber: 2,
              side: "HOME",
              late: true,
              via: "resultEntry",
              boards: [{ boardPairingId: "b1", result: "WHITE_WINS", claimedResult: "BLACK_WINS", officialResult: "DRAW" }],
            },
          },
        }),
      );
      const json = JSON.stringify(out.payload);
      expect(json).not.toContain("WHITE_WINS");
      expect(json).not.toContain("BLACK_WINS");
      expect(json).not.toContain("DRAW");
      expect(json).not.toContain("reportStatus");
      expect(json).not.toContain("ENTERED");
      expect(json).not.toContain("b1");
      expect(out.payload).toEqual({ meta: { report: "reported", roundNumber: 2 } });
    });
  }

  test("an approval and an official score keep their step name, never the boards", () => {
    for (const step of ["approved", "official"]) {
      const out = redactForPublic(
        ev({ type: "RESULT_SUBMISSION_DECIDED", payload: { after: { reportStatus: "APPROVED" }, meta: { report: step, roundNumber: 1, boards: [{ boardPairingId: "b1", officialResult: "DRAW" }] } } }),
      );
      expect(out.payload).toEqual({ meta: { report: step, roundNumber: 1 } });
    }
  });
});

describe("redactForPublic — results of a division that holds captain results back", () => {
  const teamEntry = ev({
    type: "RESULT_ENTERED",
    entityType: "round",
    entityId: "2",
    payload: { meta: { roundNumber: 2, boardCount: 1, overrideCount: 0, teamPlay: true, changes: [{ boardPairingId: "b1", from: null, to: "WHITE_WINS" }] } },
  });
  const disputeResolved = ev({
    type: "DISPUTE_RESOLVED",
    entityType: "dispute",
    entityId: "d1",
    payload: { before: { status: "OPEN" }, after: { status: "RESOLVED", finalResult: "BLACK_WINS" }, meta: { resolution: "Board 1 was 0-1" } },
  });

  test("held: the director's board changes and a dispute's final result stay out", () => {
    const entered = redactForPublic(teamEntry, { holdLeagueResults: true });
    expect(JSON.stringify(entered)).not.toContain("WHITE_WINS");
    expect(entered.payload.meta).toEqual({ roundNumber: 2, boardCount: 1, overrideCount: 0, teamPlay: true });
    const resolved = redactForPublic(disputeResolved, { holdLeagueResults: true });
    expect(JSON.stringify(resolved)).not.toContain("BLACK_WINS");
    expect(JSON.stringify(resolved)).not.toContain("Board 1");
    expect(resolved.payload).toEqual({ before: { status: "OPEN" }, after: { status: "RESOLVED" }, meta: {} });
  });

  test("not held (every other tournament): unchanged", () => {
    expect(redactForPublic(teamEntry).payload).toEqual(teamEntry.payload);
    expect(redactForPublic(disputeResolved).payload).toEqual(disputeResolved.payload);
  });
});

describe("redactForPublic — match facts, postponements, officials, lineups", () => {
  test("SCHEDULE_UPDATED of the match-facts PATCH: no director remark, no host club id", () => {
    const out = redactForPublic(
      ev({
        type: "SCHEDULE_UPDATED",
        payload: {
          before: { scheduledAt: "2026-12-01T18:00:00Z", clubRemark: "Entrance B", directorRemark: "Secret note", hostClubId: "club-1" },
          after: { scheduledAt: "2026-12-02T18:00:00Z", directorRemark: "Another secret" },
          meta: { matchFacts: "updated", roundNumber: 1 },
        },
      }),
    );
    const json = JSON.stringify(out);
    expect(json).not.toContain("Secret note");
    expect(json).not.toContain("Another secret");
    expect(json).not.toContain("club-1");
    expect(out.payload.before).toEqual({ scheduledAt: "2026-12-01T18:00:00Z", clubRemark: "Entrance B" });
  });

  test("SCHEDULE_UPDATED of a postponement request: no reason, no proposed date", () => {
    const out = redactForPublic(
      ev({
        type: "SCHEDULE_UPDATED",
        payload: { after: { postponementRequestId: "r1", proposedAt: "2026-12-24 18:00", reason: "Our board 1 is ill" }, meta: { postponement: "requested", roundNumber: 1 } },
      }),
    );
    const json = JSON.stringify(out);
    expect(json).not.toContain("ill");
    expect(json).not.toContain("2026-12-24");
  });

  test("TEAM_UPDATED of an officials change: no user or invitation ids", () => {
    const out = redactForPublic(
      ev({
        type: "TEAM_UPDATED",
        entityType: "team",
        payload: { meta: { official: "accepted", role: "CAPTAIN", inviteId: "inv-1", invitedById: "user-7", newAccount: true, officialId: "off-1", via: "director" } },
      }),
    );
    const json = JSON.stringify(out);
    for (const secret of ["inv-1", "user-7", "off-1", "newAccount"]) expect(json).not.toContain(secret);
  });

  test("TEAM_UPDATED of a participation confirmation (league WTO port, phase 3): the state only, no account", () => {
    const out = redactForPublic(
      ev({
        type: "TEAM_UPDATED",
        entityType: "team",
        actorUserId: "user-cap",
        payload: {
          before: { participationConfirmedAt: null },
          after: { participationConfirmedAt: "2026-09-01T10:00:00.000Z" },
          meta: { participation: "confirmed", by: "official" },
        },
      }),
    );
    const json = JSON.stringify(out);
    expect(json).not.toContain("user-cap");
    expect(json).toContain("confirmed");
  });

  test("TEAM_UPDATED of a team's clubs (joint team, phase 2): club ids, nothing personal", () => {
    const out = redactForPublic(
      ev({
        type: "TEAM_UPDATED",
        entityType: "team",
        actorUserId: "user-dir",
        payload: {
          before: { leagueClubId: "club-a", clubTeamNumber: 2, clubAdminsDelegated: false, secondLeagueClubId: null },
          after: { leagueClubId: "club-a", clubTeamNumber: 2, clubAdminsDelegated: false, secondLeagueClubId: "club-b" },
        },
      }),
    );
    const json = JSON.stringify(out);
    expect(json).not.toContain("user-dir");
    expect(json).toContain("club-b");
  });

  test("TEAM_UPDATED of a captain's lineup: no names, no open blocks (they name players)", () => {
    const out = redactForPublic(
      ev({
        type: "TEAM_UPDATED",
        entityType: "team",
        payload: {
          before: { lineup: null },
          after: { lineup: [{ board: 1, name: "Hidden Player" }] },
          meta: { lineup: "home", teamPairingId: "m1", openBlocks: [{ code: "LINEUP_ENTRY_NOT_APPROVED", params: { name: "Hidden Player" } }] },
        },
      }),
    );
    expect(JSON.stringify(out)).not.toContain("Hidden Player");
  });

  test("TEAM_UPDATED of a WARN lineup: its findings are the director's (league WTO port, phase 4)", () => {
    const out = redactForPublic(
      ev({
        type: "TEAM_UPDATED",
        entityType: "team",
        payload: {
          before: { lineup: null },
          after: { lineup: [{ board: 1, name: "Hidden Player" }] },
          meta: { lineup: "home", teamPairingId: "m1", findings: ["teamList", "sameDay"], byTeamOfficial: true },
        },
      }),
    );
    const json = JSON.stringify(out);
    expect(json).not.toContain("Hidden Player");
    expect(json).not.toContain("teamList");
    expect(json).not.toContain("findings");
  });
});
