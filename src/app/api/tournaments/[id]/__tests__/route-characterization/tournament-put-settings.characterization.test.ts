/**
 * Characterization of the settings update of PUT /api/tournaments/[id] (the
 * body without `action`), before Issue 3 moves its rules to
 * src/lib/tournament-settings/ (docs/plans/entropy-refactoring-round-2.md):
 * the test-copy rule, the type-change refusal, rounds below the existing
 * ones, the FIDE-mode transition rules and blocked actions, the knockout
 * bracket lock, the Chess960 lock, the settings transaction (audit, stage and
 * status sync, FIDE audit / revoke), the arbiter alias, a duplicate slug.
 *
 * Type variants: the rules read the type only in three places — the FIDE
 * enable rule (SWISS only; the form schema refuses every other type first, so
 * one individual and one team type stand for the six), the knockout bracket
 * lock (KNOCKOUT and KNOCKOUT_TEAM run it; SWISS stands for the five types
 * that skip it) and the rounds sync (syncSingleStageRounds skips a bracket
 * stage, syncTournamentStatus a knockout type: SWISS / SWISS_TEAM / WAM for
 * the sync, KNOCKOUT for the skip; ROUND_ROBIN and RR_TEAM take the SWISS
 * path line for line). Everything else is type-blind: SWISS.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());
vi.mock("@/lib/images/service", async (orig) =>
  (await import("./harness")).recordedModule(await orig(), ["deleteAllTournamentImages"]),
);

import { characterize, linesOf, recorder, resetWorld, world } from "./harness";
import { PARAMS, PUT_URL, seedTournament, type TournamentSeed } from "./tournament-fixtures";
import { PUT } from "../../route";

const put = (body: unknown, url = PUT_URL) => characterize(PUT, { method: "PUT", url, body, params: PARAMS });

beforeEach(() => {
  resetWorld();
  // revokeFideMode stamps `new Date()` into its audit entry.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(seed: TournamentSeed = {}) {
  return seedTournament(seed);
}

/** The writes of a refused request: none at all. */
function expectNothingWritten(log: string[]) {
  expect(log).toEqual([]);
}

describe("settings update — plain", () => {
  test("a renamed tournament: one transaction (before, update, TOURNAMENT_SETTINGS_UPDATED with before/after)", async () => {
    setup();
    const res = await put({ name: "Renamed" });
    expect(res.status).toBe(200);
    expect(linesOf(res.log, "logAudit")).toHaveLength(1);
    expect(res.log[res.log.length - 2]).toMatch(/^logAudit \(tx\) .*"before":\{.*"name":"Open".*"type":"TOURNAMENT_SETTINGS_UPDATED"/);
    expect(res.log[res.log.length - 2]).toMatch(/"after":\{.*"name":"Renamed"/);
    expect(res).toMatchSnapshot();
  });

  test("an omitted field keeps its value (only the named fields are written)", async () => {
    setup({ extra: { location: "Ulm", organizer: "Club" } });
    const res = await put({ location: null });
    expect(world.get("tournament", "t1")!.organizer).toBe("Club");
    expect(res).toMatchSnapshot();
  });

  test("a malformed body counts as {}: Zod 400 with details, nothing written", async () => {
    setup();
    const res = await put("{not json");
    expect(res.status).toBe(400);
    expectNothingWritten(res.log);
    expect(res).toMatchSnapshot();
  });

  test("a validation error of a sent field: 400 with details", async () => {
    setup();
    const res = await put({ rounds: 0 });
    expect(res.status).toBe(400);
    expect(res).toMatchSnapshot();
  });

  test("an event of another user: 403 eventNotOwned; the own event is attached", async () => {
    setup();
    const foreign = await put({ eventId: "e2" });
    expect(foreign).toMatchSnapshot();
    expect(foreign.status).toBe(403);
    const own = await put({ eventId: "e1" });
    expect(own.status).toBe(200);
    expect(world.get("tournament", "t1")!.eventId).toBe("e1");
  });
});

describe("settings update — test copy (a private draft outside every event)", () => {
  const copy = { isTestCopy: true, visibility: "DRAFT" };

  test("a body without visibility is written as DRAFT", async () => {
    setup({ extra: copy });
    const res = await put({ name: "Rehearsal" });
    expect(res.log.find((l) => l.startsWith("tx.tournament.update"))).toContain('"visibility":"DRAFT"');
    expect(res).toMatchSnapshot();
  });

  test("visibility PUBLISHED: 409 TEST_COPY_NOT_PUBLIC, nothing written", async () => {
    setup({ extra: copy });
    const res = await put({ visibility: "PUBLISHED" });
    expect(res.status).toBe(409);
    expectNothingWritten(res.log);
    expect(res).toMatchSnapshot();
  });

  test("visibility DRAFT sent: written", async () => {
    setup({ extra: copy });
    expect((await put({ visibility: "DRAFT", name: "R" })).status).toBe(200);
  });

  test("attaching an event: 409 TEST_COPY_NOT_PUBLIC; the event it already has is kept", async () => {
    setup({ extra: copy });
    const res = await put({ eventId: "e1", visibility: "DRAFT" });
    expect(res.status).toBe(409);
    expect(res).toMatchSnapshot();
    resetWorld();
    setup({ extra: { ...copy, eventId: "e1" } });
    expect((await put({ eventId: "e1", visibility: "DRAFT" })).status).toBe(200);
  });

  test("a real tournament: visibility omitted keeps the stored one", async () => {
    setup({ extra: { visibility: "DRAFT" } });
    const res = await put({ name: "X" });
    expect(world.get("tournament", "t1")!.visibility).toBe("DRAFT");
    expect(res.log.find((l) => l.startsWith("tx.tournament.update"))).not.toContain("visibility");
  });
});

describe("settings update — type change and rounds", () => {
  test("a different type: 400 typeChangeUseConvert, nothing written", async () => {
    setup({ type: "SWISS" });
    const res = await put({ type: "ROUND_ROBIN" });
    expect(res.status).toBe(400);
    expectNothingWritten(res.log);
    expect(res).toMatchSnapshot();
  });

  test("rounds below the latest existing round: 409 ROUNDS_BELOW_EXISTING with rounds and latest", async () => {
    setup({ rounds: 7, roundsList: [4] });
    const res = await put({ rounds: 3 });
    expect(res.status).toBe(409);
    expectNothingWritten(res.log);
    expect(res).toMatchSnapshot();
  });

  test("decision 2026-12-13: a PENDING placeholder is no existing round for that block", async () => {
    setup({ rounds: 7, roundsList: [2, { n: 4, status: "PENDING", pairingSystem: null }] });
    const res = await put({ rounds: 3 });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.rounds).toBe(3);
    // Review F6: the empty placeholder above the new count goes in the same
    // transaction.
    expect(world.get("round", "r4")).toBeUndefined();
    // The latest round that is not a placeholder still decides.
    expect((await put({ rounds: 1 })).status).toBe(409);
  });

  // Review F6: a PENDING round that holds rows (an approved bye request, an
  // exclusion) above the new count would be orphaned: refused, explained,
  // naming the round and what hangs on it. Pre-check and re-check.
  const exclusion = (id: string, roundId: string, playerId = "p1") => ({ id, roundId, playerId, status: "APPROVED", requestedBy: "PLAYER" });

  test("a PENDING round above the new count that holds a bye request: 409 ROUNDS_BELOW_PENDING_ROUND naming it, nothing written", async () => {
    setup({ rounds: 7, players: 4, roundsList: [2, { n: 6, status: "PENDING", pairingSystem: null }, { n: 7, status: "PENDING", pairingSystem: null }] });
    world.seed("excludedRound", [exclusion("x1", "r7")]);
    const res = await put({ rounds: 5 });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "ROUNDS_BELOW_PENDING_ROUND",
      block: { code: "ROUNDS_BELOW_PENDING_ROUND", workarounds: [{ id: "openPairings" }] },
    });
    expect(res.log.some((l) => /\.(update|delete|deleteMany|create) /.test(l))).toBe(false);
    expect(world.get("tournament", "t1")!.rounds).toBe(7);
    expect(world.rows("round").map((r) => r.roundNumber)).toEqual([1, 2, 6, 7]);
  });

  test("a bye request created while the update waits on the round locks: the re-check refuses, rolled back", async () => {
    setup({ rounds: 7, players: 4, roundsList: [2, { n: 7, status: "PENDING", pairingSystem: null }] });
    world.onSql(/^SELECT "id" FROM "Round" WHERE "tournamentId" = \? ORDER BY "roundNumber" FOR UPDATE$/, () => {
      world.seed("excludedRound", [exclusion("x1", "r7")]);
      return undefined;
    });
    const res = await put({ rounds: 5 });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("ROUNDS_BELOW_PENDING_ROUND");
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(world.get("tournament", "t1")!.rounds).toBe(7);
    expect(world.get("round", "r7")).toBeDefined();
  });

  test("empty placeholders above the new count are deleted in the settings transaction; one at or below it stays", async () => {
    setup({ rounds: 7, roundsList: [2, { n: 5, status: "PENDING", pairingSystem: null }, { n: 6, status: "PENDING", pairingSystem: null }] });
    const res = await put({ rounds: 5 });
    expect(res.status).toBe(200);
    expect(world.rows("round").map((r) => r.roundNumber)).toEqual([1, 2, 5]);
    const begin = res.log.indexOf("db.$transaction:begin");
    const deletes = res.log.filter((l) => /round\.deleteMany /.test(l));
    expect(deletes).toHaveLength(1);
    expect(res.log.indexOf(deletes[0])).toBeGreaterThan(begin);
  });

  test.each(["SWISS", "SWISS_TEAM", "WAM"])(
    "%s: rounds lowered to the played count — the stage follows, the status completes (auto audit in tx)",
    async (type) => {
      setup({ type, rounds: 7, roundsList: [3], players: 8, teams: type === "SWISS_TEAM" ? 4 : 0 });
      const res = await put({ rounds: 3 });
      expect(res.status).toBe(200);
      expect(world.get("stage", "s0")!.rounds).toBe(3);
      expect(world.get("tournament", "t1")!.status).toBe("COMPLETED");
      expect((res.body as { status: string }).status).toBe("COMPLETED");
      expect(res).toMatchSnapshot();
    },
  );

  test("rounds raised after the last round completed the tournament: reopened", async () => {
    setup({ rounds: 3, status: "COMPLETED", roundsList: [3] });
    const res = await put({ rounds: 5 });
    expect(world.get("tournament", "t1")!.status).toBe("IN_PROGRESS");
    expect(res).toMatchSnapshot();
  });

  test("KNOCKOUT: a changed round count syncs neither the bracket stage nor the status", async () => {
    setup({ type: "KNOCKOUT", rounds: 3, roundsList: [1] });
    const res = await put({ rounds: 4 });
    expect(world.get("stage", "s0")!.rounds).toBe(3);
    expect(res).toMatchSnapshot();
  });

  test("a two-stage pipeline: no stage write, the status from the stage statuses", async () => {
    setup({
      rounds: 5,
      roundsList: [2],
      stages: [
        { id: "s0", index: 0, name: "Prelim", pairingSystem: "SWISS", status: "COMPLETED", rounds: 2 },
        { id: "s1", index: 1, name: "Final", pairingSystem: "KNOCKOUT", status: "PENDING", rounds: 3 },
      ],
    });
    const res = await put({ rounds: 6 });
    expect(res).toMatchSnapshot();
  });

  test("an unchanged round count leaves stage and status alone", async () => {
    setup({ rounds: 5, status: "COMPLETED", roundsList: [2] });
    const res = await put({ rounds: 5, name: "Same" });
    expect(world.get("tournament", "t1")!.status).toBe("COMPLETED");
    // Only the in-transaction re-read of the locks' round facts (the rounds
    // that are not PENDING): no stage or status sync.
    expect(linesOf(res.log, "tx.stage", "tx.round")).toEqual([
      'tx.round.aggregate {"_count":{"_all":true},"_max":{"roundNumber":true},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}',
    ]);
  });
});

describe("settings update — FIDE mode transitions", () => {
  test("NONE → ACTIVE on a Dutch Swiss without rounds: written, FIDE_MODE_ENABLED after the settings audit, in tx", async () => {
    setup({ type: "SWISS", status: "SETUP" });
    const res = await put({ fideMode: "ACTIVE" });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.fideMode).toBe("ACTIVE");
    expect(linesOf(res.log, "logAudit").map((l) => l.match(/"type":"(\w+)"\}\]$/)?.[1])).toEqual([
      "TOURNAMENT_SETTINGS_UPDATED",
      "FIDE_MODE_ENABLED",
    ]);
    expect(res).toMatchSnapshot();
  });

  test.each([
    ["ROUND_ROBIN", {}],
    ["SWISS_TEAM", {}],
  ])("NONE → ACTIVE on %s: the form schema refuses first (400 validationFailed + details)", async (type) => {
    setup({ type, status: "SETUP", teams: type === "SWISS_TEAM" ? 4 : 0 });
    const res = await put({ fideMode: "ACTIVE" });
    expect(res.status).toBe(400);
    expectNothingWritten(res.log);
    expect(res).toMatchSnapshot();
  });

  test.each<[string, Record<string, unknown>, TournamentSeed]>([
    ["Burstein pairing", { pairingAlgorithm: "BURSTEIN" }, {}],
    ["Burstein stored", {}, { extra: { pairingAlgorithm: "BURSTEIN" } }],
    ["a round exists", {}, { roundsList: [1] }],
    ["club protection in the payload", { clubProtection: true }, {}],
    ["club protection stored", {}, { extra: { clubProtection: true } }],
    ["STANDARD acceleration", { accelerationType: "STANDARD" }, {}],
  ])("NONE → ACTIVE refused (%s): 400 fideModeEnableRequirements, nothing written", async (_name, body, seed) => {
    setup({ status: "SETUP", ...seed });
    const res = await put({ fideMode: "ACTIVE", ...body });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "tournamentApi.fideModeEnableRequirements" });
    expectNothingWritten(res.log);
  });

  test("decision 2026-12-13: NONE → ACTIVE with only a PENDING placeholder: written", async () => {
    setup({ status: "SETUP", roundsList: [{ n: 1, status: "PENDING", pairingSystem: null }] });
    const res = await put({ fideMode: "ACTIVE" });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.fideMode).toBe("ACTIVE");
  });

  test("BAKU acceleration is allowed with FIDE mode", async () => {
    setup({ status: "SETUP" });
    expect((await put({ fideMode: "ACTIVE", accelerationType: "BAKU" })).status).toBe(200);
  });

  test.each([
    ["REVOKED", "ACTIVE", "fideModeRevokedPermanent"],
    ["REVOKED", "NONE", "fideModeRevokedPermanent"],
    ["NONE", "REVOKED", "fideModeRevokedPermanent"],
    ["ACTIVE", "REVOKED", "fideModeRevokedPermanent"],
    ["ACTIVE", "NONE", "fideModeCannotDisable"],
  ])("%s → %s: 400 %s, nothing written", async (from, to, key) => {
    setup({ extra: { fideMode: from } });
    const res = await put({ fideMode: to });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: `tournamentApi.${key}` });
    expectNothingWritten(res.log);
    expect(res).toMatchSnapshot();
  });

  test("ACTIVE → ACTIVE with an unrelated change: written, no FIDE audit", async () => {
    setup({ extra: { fideMode: "ACTIVE" } });
    const res = await put({ fideMode: "ACTIVE", name: "Renamed" });
    expect(res.status).toBe(200);
    expect(linesOf(res.log, "logAudit")).toHaveLength(1);
  });
});

describe("settings update — blocked actions while FIDE mode is ACTIVE", () => {
  const cases: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ["CLUB_PROTECTION", { clubProtection: true }, {}],
    ["CLUB_PROTECTION", { clubProtection: true, clubProtectionUntilRound: 3 }, {}],
    ["ACCELERATION_STANDARD", { accelerationType: "STANDARD" }, {}],
    ["PAIRING_ALGORITHM_CHANGE", { pairingAlgorithm: "BURSTEIN" }, {}],
    ["PAIRING_ENGINE_CHANGE", { pairingEngine: "JAVAFO" }, {}],
    // The first matching rule wins.
    ["CLUB_PROTECTION", { clubProtection: true, accelerationType: "STANDARD", pairingEngine: "JAVAFO" }, {}],
    ["ACCELERATION_STANDARD", { accelerationType: "STANDARD", pairingAlgorithm: "BURSTEIN" }, {}],
    // A stored club-protection setting (the form re-sends it) also counts.
    ["CLUB_PROTECTION", { name: "X" }, { clubProtection: true }],
  ];

  test.each(cases)("%s %j without breakGlass: 409 FIDE_MODE_LOCKED, nothing written", async (action, body, extra) => {
    setup({ roundsList: [2], extra: { fideMode: "ACTIVE", ...extra } });
    const res = await put({ fideMode: "ACTIVE", ...body });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "FIDE_MODE_LOCKED" });
    expectNothingWritten(res.log);
    expect(res).toMatchSnapshot();
    void action;
  });

  test.each(cases)("%s %j with breakGlass: written without fideMode, then revoked in the same tx", async (action, body, extra) => {
    setup({ roundsList: [2], extra: { fideMode: "ACTIVE", ...extra } });
    const res = await put({ fideMode: "ACTIVE", breakGlass: true, ...body });
    expect(res.status).toBe(200);
    const update = res.log.find((l) => l.startsWith("tx.tournament.update"))!;
    expect(update).not.toContain('"fideMode":"ACTIVE"');
    expect(res.log.join("\n")).toContain(`"meta":{"action":"${action}","breakGlass":true}`);
    expect(world.get("tournament", "t1")!.fideMode).toBe("REVOKED");
    // The response shows the state after the revoke, not the row the
    // settings update returned before it.
    expect(res.body).toMatchObject({ fideMode: "REVOKED", fideModeRevokedAt: "<Date>" });
    expect(res).toMatchSnapshot();
  });

  test("an unchanged algorithm / engine is not a blocked action", async () => {
    setup({ roundsList: [2], extra: { fideMode: "ACTIVE" } });
    const res = await put({ fideMode: "ACTIVE", pairingAlgorithm: "DUTCH", pairingEngine: "BBP_PAIRINGS" });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.fideMode).toBe("ACTIVE");
  });

  test("breakGlass without a blocked change: no revoke", async () => {
    setup({ roundsList: [2], extra: { fideMode: "ACTIVE" } });
    const res = await put({ breakGlass: true, name: "Y" });
    expect(world.get("tournament", "t1")!.fideMode).toBe("ACTIVE");
    expect(res).toMatchSnapshot();
  });
});

describe("settings update — knockout bracket lock once a round exists", () => {
  const fields: [string, Record<string, unknown>][] = [
    ["koGamesPerMatch", { koGamesPerMatch: 2 }],
    ["koBracketFormat", { koBracketFormat: "DOUBLE_ELIMINATION" }],
    ["koSeedingMethod", { koSeedingMethod: "RANDOM" }],
  ];

  test.each(fields)("KNOCKOUT %s changed after round 1: 409 KO_BRACKET_LOCKED, nothing written", async (_f, body) => {
    setup({ type: "KNOCKOUT", rounds: 3, roundsList: [1] });
    const res = await put(body);
    expect(res.status).toBe(409);
    expectNothingWritten(res.log);
    expect(res).toMatchSnapshot();
  });

  test.each(fields)("KNOCKOUT %s changed before round 1: written", async (_f, body) => {
    setup({ type: "KNOCKOUT", rounds: 3, status: "SETUP" });
    const res = await put(body);
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test("decision 2026-12-13: KNOCKOUT and KNOCKOUT_TEAM: a PENDING placeholder alone does not lock the bracket", async () => {
    setup({ type: "KNOCKOUT", rounds: 3, roundsList: [{ n: 1, status: "PENDING", pairingSystem: null }] });
    expect((await put({ koGamesPerMatch: 2 })).status).toBe(200);
    expect(world.get("tournament", "t1")!.koGamesPerMatch).toBe(2);
    resetWorld();
    setup({ type: "KNOCKOUT_TEAM", rounds: 3, teams: 4, roundsList: [{ n: 1, status: "PENDING", pairingSystem: null }] });
    expect((await put({ koSeedingMethod: "RANDOM" })).status).toBe(200);
  });

  test("KNOCKOUT: the same values re-sent after round 1 are no change", async () => {
    setup({ type: "KNOCKOUT", rounds: 3, roundsList: [1] });
    const res = await put({ koGamesPerMatch: 1, koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING", name: "KO" });
    expect(res.status).toBe(200);
  });

  test.each([
    ["koGamesPerMatch", { koGamesPerMatch: 2 }],
    ["koSeedingMethod", { koSeedingMethod: "RANDOM" }],
  ])("KNOCKOUT_TEAM %s changed after round 1: 409 KO_BRACKET_LOCKED", async (_f, body) => {
    setup({ type: "KNOCKOUT_TEAM", rounds: 3, roundsList: [1], teams: 4 });
    const res = await put(body);
    expect(res.status).toBe(409);
    expect(res).toMatchSnapshot();
  });

  test("SWISS: the knockout fields are not locked (no bracket)", async () => {
    setup({ type: "SWISS", roundsList: [1] });
    const res = await put({ koGamesPerMatch: 2 });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });
});

describe("settings update — Chess960 lock once a round exists", () => {
  const fields: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ["chess960", { chess960: true }, {}],
    ["chess960Mode", { chess960Mode: "GAME" }, { chess960: true }],
    ["chess960Sp", { chess960Sp: 518 }, { chess960: true, chess960Mode: "TOURNAMENT" }],
    ["chess960Sp cleared", { chess960Sp: null }, { chess960: true, chess960Mode: "TOURNAMENT", chess960Sp: 518 }],
  ];

  test.each(fields)("%s changed after round 1: 409 CHESS960_LOCKED, nothing written", async (_f, body, extra) => {
    setup({ roundsList: [1], extra });
    const res = await put(body);
    expect(res.status).toBe(409);
    expectNothingWritten(res.log);
    expect(res).toMatchSnapshot();
  });

  test.each(fields)("%s changed before round 1: written", async (_f, body, extra) => {
    setup({ status: "SETUP", extra });
    expect((await put(body)).status).toBe(200);
  });

  test("decision 2026-12-13: a PENDING placeholder alone does not lock Chess960", async () => {
    setup({ status: "SETUP", roundsList: [{ n: 1, status: "PENDING", pairingSystem: null }] });
    expect((await put({ chess960: true })).status).toBe(200);
    expect(world.get("tournament", "t1")!.chess960).toBe(true);
  });

  test("the same Chess960 values re-sent after round 1: written", async () => {
    setup({ roundsList: [1], extra: { chess960: true, chess960Mode: "TOURNAMENT", chess960Sp: 518 } });
    expect((await put({ chess960: true, chess960Mode: "TOURNAMENT", chess960Sp: 518, name: "Z" })).status).toBe(200);
  });

  test("KNOCKOUT bracket lock answers before the Chess960 lock", async () => {
    setup({ type: "KNOCKOUT", rounds: 3, roundsList: [1] });
    const res = await put({ koGamesPerMatch: 2, chess960: true });
    expect((res.body as { code: string }).code).toBe("KO_BRACKET_LOCKED");
  });
});

// Review finding 5 (WAM knockout on stages): a WAM / Swiss / round robin
// with an appended knockout stage pairs its bracket by the tournament's
// koBracketFormat / koGamesPerMatch / koSeedingMethod too — locked once a
// bracket round exists, by the round's stage system, whatever the type.
describe("settings update — the bracket of an appended knockout stage", () => {
  function pipeline(type: "WAM" | "SWISS" | "ROUND_ROBIN", bracketRound: boolean) {
    setup({
      type,
      rounds: 5,
      roundsList: [3],
      stages: [
        { id: "s0", index: 0, name: "Stage", pairingSystem: type, status: "COMPLETED", rounds: 3 },
        { id: "s1", index: 1, name: "KO", pairingSystem: "KNOCKOUT", status: "ACTIVE", rounds: 2 },
      ],
      extra: { koBracketFormat: "SINGLE_ELIMINATION", koGamesPerMatch: 1, koSeedingMethod: "BY_RATING" },
    });
    if (bracketRound) {
      world.seed("round", [
        { id: "r4", tournamentId: "t1", stageId: "s1", roundNumber: 4, status: "PAIRED", pairingSystem: "KNOCKOUT", koRoundIndex: 0 },
      ]);
    }
  }

  test.each([
    ["WAM", { koBracketFormat: "DOUBLE_ELIMINATION" }],
    ["SWISS", { koGamesPerMatch: 2 }],
    ["ROUND_ROBIN", { koSeedingMethod: "RANDOM" }],
  ] as const)("%s with a bracket round: %o → 409 KO_BRACKET_LOCKED, nothing written", async (type, body) => {
    pipeline(type, true);
    const res = await put(body);
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("KO_BRACKET_LOCKED");
    expectNothingWritten(res.log);
  });

  test("WAM with its group rounds only (the bracket not paired yet): the bracket shape stays editable", async () => {
    pipeline("WAM", false);
    const res = await put({ koBracketFormat: "DOUBLE_ELIMINATION" });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.koBracketFormat).toBe("DOUBLE_ELIMINATION");
  });

  // Both merged decisions: an appended bracket's rounds lock its shape
  // (review finding 5), a PENDING placeholder locks nothing (decision
  // 2026-12-13, A11) — also one under the knockout stage.
  test("WAM with a PENDING placeholder under the knockout stage only: the bracket shape stays editable", async () => {
    pipeline("WAM", false);
    world.seed("round", [{ id: "r4", tournamentId: "t1", stageId: "s1", roundNumber: 4, status: "PENDING", pairingSystem: null }]);
    const res = await put({ koBracketFormat: "DOUBLE_ELIMINATION" });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.koBracketFormat).toBe("DOUBLE_ELIMINATION");
  });
});

describe("settings update — a round generated after the pre-check (re-checked in the transaction)", () => {
  /**
   * Round 1 committed by a generation between the request's round count and
   * its transaction: seeded just before the transaction's snapshot, so a
   * rollback of this request keeps it.
   */
  function roundOneMeanwhile(spec: { pairingSystem: string; status?: string }) {
    let seeded = false;
    recorder.transactionHooks({
      begin: () => {
        if (!seeded) {
          seeded = true;
          world.seed("round", [
            { id: "r1", tournamentId: "t1", stageId: "s0", roundNumber: 1, status: spec.status ?? "PAIRED", pairingSystem: spec.pairingSystem },
          ]);
        }
        world.begin();
      },
      commit: () => world.commit(),
      rollback: () => world.rollback(),
    });
  }

  test("KNOCKOUT bracket shape: 409 KO_BRACKET_LOCKED, rolled back", async () => {
    setup({ type: "KNOCKOUT", rounds: 3, status: "SETUP" });
    roundOneMeanwhile({ pairingSystem: "KNOCKOUT" });
    const res = await put({ koGamesPerMatch: 2 });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("KO_BRACKET_LOCKED");
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(world.get("tournament", "t1")!.koGamesPerMatch).not.toBe(2);
  });

  test("Chess960: 409 CHESS960_LOCKED, rolled back", async () => {
    setup({ status: "SETUP" });
    roundOneMeanwhile({ pairingSystem: "SWISS" });
    const res = await put({ chess960: true });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("CHESS960_LOCKED");
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(world.get("tournament", "t1")!.chess960).toBe(false);
  });

  test("FIDE mode enable: 400 fideModeEnableRequirements, rolled back", async () => {
    setup({ status: "SETUP" });
    roundOneMeanwhile({ pairingSystem: "SWISS" });
    const res = await put({ fideMode: "ACTIVE" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "tournamentApi.fideModeEnableRequirements" });
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(world.get("tournament", "t1")!.fideMode).toBe("NONE");
  });

  test("decision 2026-12-13: a PENDING placeholder created meanwhile does not count (as in the pre-check)", async () => {
    setup({ type: "KNOCKOUT", rounds: 3, status: "SETUP" });
    roundOneMeanwhile({ pairingSystem: "KNOCKOUT", status: "PENDING" });
    expect((await put({ koSeedingMethod: "RANDOM" })).status).toBe(200);
  });

  test("D17: a generation that replaced the PENDING round 1 by the paired round 1 (same count) is re-checked", async () => {
    setup({ status: "SETUP", roundsList: [{ n: 1, status: "PENDING", pairingSystem: null }] });
    let replaced = false;
    recorder.transactionHooks({
      begin: () => {
        if (!replaced) {
          replaced = true;
          const pending = world.rows("round").find((r) => r.roundNumber === 1)!;
          pending.status = "PAIRED";
          pending.pairingSystem = "SWISS";
        }
        world.begin();
      },
      commit: () => world.commit(),
      rollback: () => world.rollback(),
    });
    const res = await put({ chess960: true });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("CHESS960_LOCKED");
    expect(world.get("tournament", "t1")!.chess960).toBe(false);
  });

  test("an unrelated change is still written", async () => {
    setup({ type: "KNOCKOUT", rounds: 3, status: "SETUP" });
    roundOneMeanwhile({ pairingSystem: "KNOCKOUT" });
    const res = await put({ name: "Renamed" });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.name).toBe("Renamed");
  });
});

describe("settings update — arbiter alias (after the transaction)", () => {
  test("a new chief arbiter: an ArbiterAlias created after the commit", async () => {
    setup();
    const res = await put({ chiefArbiter: "Max Mustermann" });
    expect(res.log.at(-1)).toMatch(/^db\.arbiterAlias\.create /);
    expect(res).toMatchSnapshot();
  });

  test("a known alias with a new spelling: the raw name appended", async () => {
    setup();
    world.seed("arbiterAlias", [{ id: "a1", normalizedName: "max mustermann", rawNames: ["Max Mustermann"] }]);
    const res = await put({ chiefArbiter: "MAX  Mustermann" });
    expect(res).toMatchSnapshot();
  });

  test("a failing alias write does not fail the update", async () => {
    setup();
    world.failOn("db.arbiterAlias.create", () => new Error("boom"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const res = await put({ chiefArbiter: "Max Mustermann" });
    expect(res.status).toBe(200);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("settings update — duplicate publicSlug", () => {
  // A slug taken by another tournament fails the update's unique key inside
  // the transaction: rolled back and answered 409 (like me/profile's
  // slugTaken and the event PUT's slugAlreadyInUse), no admin alert.
  test("another tournament's slug: P2002 → rollback → 409 PUBLIC_SLUG_TAKEN, no alert", async () => {
    setup();
    world.seed("tournament", [{ id: "t2", name: "Other", publicSlug: "taken", createdById: "u2" }]);
    const res = await put({ publicSlug: "taken" });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "apiError.slugAlreadyInUse", code: "PUBLIC_SLUG_TAKEN" });
    expect(linesOf(res.log, "notifyAdmin")).toEqual([]);
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(world.get("tournament", "t1")!.publicSlug).toBe("open-2026");
  });
});
