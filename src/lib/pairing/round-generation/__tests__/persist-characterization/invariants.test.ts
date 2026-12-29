/**
 * The intents every round-creating transaction must keep, checked on the
 * recorded write log of EVERY variant (variants.ts) — docs/plans/
 * entropy-refactoring-round-2.md, Issue 2, step 0. They replace the source
 * scans that pinned how the generator modules were spelled
 * (tournament-step-coverage, accepted-overrides-in-round-tx,
 * pairing-system-stamp, the line pins of entrants-check and the generator
 * part of rating-snapshot-routes): the logs hold whatever file the code
 * lives in.
 *
 * Each variant runs three times: as it is, with an accepted block that
 * changes nothing but writes its BLOCK_OVERRIDDEN entry (where
 * `writeAcceptedOverrides` runs), and with Chess960 on (one position per
 * round: where the stamp runs); a variant that creates round 1 runs a fourth
 * time, forced over an unsorted start (`withForcedStart`). Where a generator
 * does NOT do what the others do, the test names it in a table marked
 * `MARKED PIN (entropy round 2, differences to verify)` instead of skipping
 * it: the move onto `persistGeneratedRound` kept each one, and the review's
 * verdicts are in the plan's "Differences to verify".
 */
import { beforeAll, describe, expect, test, vi } from "vitest";

vi.mock("next/server", async () => (await import("./mocks")).nextServerMock());
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/audit", async () => (await import("./mocks")).auditMock());
vi.mock("@/lib/notify/round-published", async () => (await import("./mocks")).roundPublishedMock());
vi.mock("@/lib/pairing/engine", async () => (await import("./mocks")).engineMock());
vi.mock("@/lib/chess960/draw", async () => (await import("./mocks")).drawMock());
vi.mock("@/lib/row-id", async (importOriginal) =>
  (await import("./mocks")).rowIdMock(await importOriginal<Record<string, unknown>>()),
);

import { TOURNAMENT_TYPES } from "@/lib/tournament-types";
import { writesOutsideTransaction } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import type { StartingOrderOverride } from "@/lib/pairing/round-generation/context";
import { generate, withForcedStart, type Recording } from "./harness";
import { PROBE_BLOCK, VARIANTS, pipeline, recordVariant, type Variant } from "./variants";

// ─── reading a log ──────────────────────────────────────────────────

const BEGIN = "db.$transaction:begin";
const COMMIT = "db.$transaction:commit";
const TOURNAMENT_LOCK = 'tx.$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE';
const PARTICIPANT_REREAD = 'tx.player.findMany {"select":["active","id"]';
const PREDECESSOR_REREAD = 'tx.$queryRaw SELECT "id" FROM "Round" WHERE "id" = ?';
const RATING_SNAPSHOT = 'tx.$executeRaw UPDATE "Player" SET "ratingNationalAtStart"';
const STATUS_REREAD = 'tx.$queryRaw SELECT "status" FROM "Tournament" WHERE "id" = ?';
const OVERRIDE_ENTRY = "logAudit BLOCK_OVERRIDDEN (tx)";
const PLAYER_RECHECK = "tx.pairing.count ";
const TEAM_RECHECK = "tx.teamPairing.count ";
const ROW_WRITES = ["tx.pairing.createMany ", "tx.teamPairing.createMany ", "tx.boardPairing.createMany "];

/** The JSON argument of a log line. */
function argOf(line: string): Record<string, unknown> {
  return JSON.parse(line.slice(line.indexOf(" ") + 1)) as Record<string, unknown>;
}

function dataOf(line: string): Record<string, unknown> {
  return argOf(line).data as Record<string, unknown>;
}

/** A statement that creates a round: a new row, or a PENDING placeholder turned PAIRED. */
function isRoundCreation(line: string): boolean {
  return line.startsWith("tx.round.create ") || (line.startsWith("tx.round.update ") && dataOf(line).status === "PAIRED");
}

/** The round id a creation line writes (the world names a new round `round-<number>`). */
function createdRoundId(line: string): string {
  if (line.startsWith("tx.round.create ")) return `round-${dataOf(line).roundNumber}`;
  return (argOf(line).where as { id: string }).id;
}

const first = (log: readonly string[], prefix: string) => log.findIndex((l) => l.startsWith(prefix));
const last = (log: readonly string[], pred: (l: string) => boolean) => log.reduce((at, l, i) => (pred(l) ? i : at), -1);
const count = (log: readonly string[], prefix: string) => log.filter((l) => l.startsWith(prefix)).length;

// ─── the recordings ─────────────────────────────────────────────────

const plain = new Map<string, Recording>();
const withOverride = new Map<string, Recording>();
const with960 = new Map<string, Recording>();
/** The round-1 variants, forced over an unsorted start (`withForcedStart`). */
const forcedStart = new Map<string, Recording>();

const FORCED_START: StartingOrderOverride = {
  criterion: "NATIONAL_RATING",
  fideRatingType: "FIDE_STANDARD",
  fideRelevant: false,
  violations: { players: true },
};

beforeAll(async () => {
  for (const v of VARIANTS) {
    const recorded = await recordVariant(v);
    plain.set(v.name, recorded.plain);
    withOverride.set(v.name, recorded.acceptedBlock);
    with960.set(v.name, recorded.chess960);
    if (v.tx !== null && v.roundOne) forcedStart.set(v.name, await withForcedStart(FORCED_START, v.run));
  }
});

const creating = VARIANTS.filter((v) => v.tx !== null);
const decided = VARIANTS.filter((v) => v.tx === null);
const rows = (vs: readonly Variant[]) => vs.map((v) => [v.name, v] as const);

// ─── coverage ───────────────────────────────────────────────────────

/** Every round-creating `db.$transaction` of src/lib/pairing/round-generation/ at step 0. */
const TRANSACTIONS = [
  "swiss.ts#1",
  "swiss-team.ts#1",
  "round-robin.ts#1",
  "round-robin.ts#2",
  "rr-team.ts#1",
  "rr-team.ts#2",
  "wam.ts#1",
  "knockout-individual.ts#1",
  "knockout-individual.ts#2",
  "knockout-individual.ts#3",
  "knockout-double-elim.ts#1",
  "knockout-team.ts#1",
  "manual.ts#1",
  "placement.ts#1",
  "playoff-round-robin.ts#1",
];

describe("coverage", () => {
  test("every round-creating transaction is driven by at least one variant", () => {
    expect([...new Set(creating.map((v) => v.tx))].sort()).toEqual([...TRANSACTIONS].sort());
  });

  test("every tournament type has a variant", () => {
    expect([...new Set(VARIANTS.map((v) => v.type))].sort()).toEqual([...TOURNAMENT_TYPES].sort());
  });
});

// ─── the round-creating transactions ────────────────────────────────

describe.each(rows(creating))("%s", (name, v) => {
  const rec = () => plain.get(name)!;

  test("one transaction, committed, answered 201", () => {
    const log = rec().log;
    expect(count(log, BEGIN)).toBe(1);
    expect(count(log, COMMIT)).toBe(1);
    expect(rec().status).toBe(201);
  });

  // Replaces the source scan pairing-system-stamp.test.ts (deleted): every round a
  // generator creates records the system that paired it, a reused
  // placeholder and the round made by hand included.
  test("every created round is stamped with the active stage's pairing system", () => {
    const creations = rec().log.filter(isRoundCreation);
    expect(creations.length).toBeGreaterThan(0);
    for (const line of creations) expect(dataOf(line).pairingSystem).toBe(rec().stageSystem);
  });

  // Replaces the source scan tournament-step-coverage.test.ts (deleted): every
  // round-creating transaction takes the Tournament row at its Tournament
  // step (markStageActive, called with generationTarget: it re-reads the
  // participants for round 1, the predecessor round later), after the round
  // rows (global lock order, src/lib/rounds/lock.ts).
  test("the Tournament step (markStageActive, with its re-checks) comes after the round rows", () => {
    const log = rec().log;
    const lock = first(log, TOURNAMENT_LOCK);
    expect(lock).toBeGreaterThan(first(log, BEGIN));
    expect(lock).toBeLessThan(first(log, COMMIT));
    expect(count(log, TOURNAMENT_LOCK)).toBe(1);
    // generationTarget: round 1 re-reads the participants, a later round its predecessor.
    if (v.roundOne) expect(first(log, PARTICIPANT_REREAD)).toBeGreaterThan(lock);
    else expect(first(log, PREDECESSOR_REREAD)).toBeGreaterThan(lock);
    // Round rows, rows under them and the Player snapshot before the Tournament row.
    const before = last(log, (l) => isRoundCreation(l) || ROW_WRITES.some((w) => l.startsWith(w)) || l.startsWith(RATING_SNAPSHOT));
    expect(before).toBeGreaterThan(-1);
    expect(before).toBeLessThan(lock);
  });

  // Replaces the source scan accepted-overrides-in-round-tx.test.ts (deleted): accepted
  // blocks commit with the round, one writeAcceptedOverrides per
  // round-creating transaction, none up front in a transaction of their own.
  test("accepted blocks are written inside the transaction, after the round rows, before the Tournament step", () => {
    const log = withOverride.get(name)!.log;
    // One entry more than the variant's own accepted blocks write.
    expect(count(log, OVERRIDE_ENTRY)).toBe(count(rec().log, OVERRIDE_ENTRY) + 1);
    expect(log.some((l) => l.startsWith(OVERRIDE_ENTRY) && l.includes(PROBE_BLOCK))).toBe(true);
    const entries = log.map((l, i) => ({ l, i })).filter(({ l }) => l.startsWith(OVERRIDE_ENTRY));
    for (const { i } of entries) {
      expect(i).toBeGreaterThan(last(log, isRoundCreation));
      expect(i).toBeLessThan(first(log, TOURNAMENT_LOCK));
    }
    expect(log.filter((l) => l.startsWith("logAudit BLOCK_OVERRIDDEN (no tx)"))).toEqual([]);
  });

  // Replaces the generator half of the source scan rating-snapshot-routes.test.ts
  // (the route half stays there, src/app/api/tournaments/[id]/__tests__/): the
  // rating snapshot is taken in the transaction of round 1, by every
  // generator, never outside it.
  test("the rating snapshot: round 1 only, inside the transaction, before the first round row", () => {
    const log = rec().log;
    expect(count(log, "db.$executeRaw")).toBe(0);
    if (!v.roundOne) {
      expect(count(log, RATING_SNAPSHOT)).toBe(0);
      return;
    }
    expect(count(log, RATING_SNAPSHOT)).toBe(1);
    const snapshot = first(log, RATING_SNAPSHOT);
    expect(snapshot).toBeGreaterThan(first(log, BEGIN));
    expect(snapshot).toBeLessThan(log.findIndex(isRoundCreation));
  });

  // Replaces tournament-step-coverage.test.ts (deleted) too: the Chess960 stamp of the new
  // rounds comes after the Tournament step (the race tests' stamp point is
  // reached with the Tournament row held).
  test("Chess960: every created round gets its position after the Tournament step, inside the transaction", () => {
    const log = with960.get(name)!.log;
    const lock = first(log, TOURNAMENT_LOCK);
    const commit = first(log, COMMIT);
    const created = log.filter(isRoundCreation).map(createdRoundId);
    const stamped = log
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => l.startsWith("tx.round.updateMany ") && (dataOf(l) as { chess960Sp?: number }).chess960Sp === 518);
    expect(stamped.map(({ l }) => (argOf(l).where as { id: string }).id)).toEqual(created);
    for (const { i } of stamped) {
      expect(i).toBeGreaterThan(lock);
      expect(i).toBeLessThan(commit);
    }
  });

  test("nothing is written outside the transaction (the ROUND_GENERATED entry aside)", () => {
    expect(writesOutsideTransaction(rec().log)).toEqual([]);
    const auditsOutside = rec().log.filter((l) => l.startsWith("logAudit ") && l.includes(" (no tx) "));
    for (const line of auditsOutside) expect(line.startsWith("logAudit ROUND_GENERATED (no tx) ")).toBe(true);
  });
});

// ─── round 1: SETUP → IN_PROGRESS ───────────────────────────────────

describe("round 1 moves the tournament from SETUP to IN_PROGRESS", () => {
  // MARKED PIN (entropy round 2, differences to verify): every generator
  // writes SETUP → IN_PROGRESS itself, before its Tournament step, although
  // `markStageActive` re-reads the status after the lock and writes it when
  // it is still SETUP. In these logs the re-read always finds IN_PROGRESS:
  // the generator's own write is the one that happens.
  test.each(rows(creating.filter((v) => v.roundOne)))("%s", (name) => {
    const log = plain.get(name)!.log;
    const lock = first(log, TOURNAMENT_LOCK);
    const writes = log
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => l.startsWith("tx.tournament.update ") && dataOf(l).status === "IN_PROGRESS");
    expect(writes).toHaveLength(1);
    expect(writes[0].i).toBeLessThan(lock);
    expect(first(log, STATUS_REREAD)).toBeGreaterThan(lock);
  });

  // MARKED PIN (entropy round 2, differences to verify): the schedule
  // generators write `status: "IN_PROGRESS"` whatever the status was; the
  // playoff round robin of a running pipeline does it on a later round.
  test("a later round writes the status only in the playoff round robin", () => {
    const later = creating.filter((v) => !v.roundOne);
    // An accepted TOURNAMENT_COMPLETED reopens the tournament itself (its
    // TOURNAMENT_STATUS_CHANGED entry follows): that is the override's write.
    const generatorWrites = (log: readonly string[]) =>
      log.some(
        (l, i) =>
          l.startsWith("tx.tournament.update ") &&
          dataOf(l).status === "IN_PROGRESS" &&
          !log[i + 1]?.includes('"via":"BLOCK_OVERRIDDEN"'),
      );
    const writing = later.filter((v) => generatorWrites(plain.get(v.name)!.log));
    expect(writing.map((v) => v.tx)).toEqual(["playoff-round-robin.ts#1"]);
  });
});

// ─── the withdrawn-entrant re-check ─────────────────────────────────

/**
 * MARKED PIN (entropy round 2, differences to verify): which transactions
 * re-check the withdrawn entrants of the new round after the Tournament row
 * lock. `players` = `refuseWithdrawnInNewRound` (Pairing rows), `teams` =
 * `refuseWithdrawnTeamsInNewRounds` (TeamPairing rows), `none` = no re-check
 * (individual round robin, WAM, every individual knockout transaction,
 * placement, playoff round robin; a knockout-team round after the first).
 * The round made by hand re-checks Pairing rows for every system, team
 * systems included (their rounds start empty).
 */
function expectedRecheck(v: Variant): "players" | "teams" | "none" {
  switch (v.tx) {
    case "swiss.ts#1":
    case "manual.ts#1":
      return "players";
    case "swiss-team.ts#1":
    case "rr-team.ts#1":
    case "rr-team.ts#2":
      return "teams";
    case "knockout-team.ts#1":
      return v.roundOne ? "teams" : "none";
    default:
      return "none";
  }
}

describe.each(rows(creating))("withdrawn re-check: %s", (name, v) => {
  test(`re-checks ${expectedRecheck(v)} right after the Tournament step`, () => {
    const log = plain.get(name)!.log;
    const players = first(log, PLAYER_RECHECK);
    const teams = first(log, TEAM_RECHECK);
    const kind = expectedRecheck(v);
    expect(players > -1).toBe(kind === "players");
    expect(teams > -1).toBe(kind === "teams");
    if (kind === "none") return;
    // After the whole Tournament step (markStageActive's last statement), before the commit.
    const check = Math.max(players, teams);
    expect(check).toBeGreaterThan(first(log, TOURNAMENT_LOCK));
    expect(log.slice(check + 1).filter((l) => l.startsWith("tx.$queryRaw ") || l.startsWith("tx.stage.update "))).toEqual([]);
    expect(check).toBeLessThan(first(log, COMMIT));
    // On the rounds it created.
    const created = log.filter(isRoundCreation).map(createdRoundId);
    const where = argOf(log[check]).where as { roundId: string | { in: string[] } };
    if (kind === "players") expect([where.roundId]).toEqual(created);
    else expect(where.roundId).toEqual({ in: created });
  });
});

// ─── after the commit: notification and audit ───────────────────────

/**
 * Every round-creating transaction notifies (pairing published) every round
 * it created and writes one ROUND_GENERATED entry after its commit. Team
 * rounds have no Pairing rows: their notification mails nobody.
 */
describe.each(rows(creating))("after the commit: %s", (name) => {
  test("notifies every created round, one ROUND_GENERATED entry", () => {
    const log = plain.get(name)!.log;
    const commit = first(log, COMMIT);
    const created = log.filter(isRoundCreation).map(createdRoundId);
    const notified = log
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => l.startsWith("notifyRoundPublished "));
    const audited = log
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => l.startsWith("logAudit ROUND_GENERATED "));
    expect(notified.map(({ l }) => (argOf(l) as unknown as string[])[0])).toEqual(created);
    expect(audited).toHaveLength(1);
    expect(audited[0].l.startsWith("logAudit ROUND_GENERATED (no tx) ")).toBe(true);
    for (const { i } of [...notified, ...audited]) expect(i).toBeGreaterThan(commit);
  });
});

describe("a forced unsorted round-1 start", () => {
  // Every variant that creates round 1 (all seven types, the round made by
  // hand, a round-robin stage start), run again with the prelude's
  // `startingOrderOverride` set: the generator's own ROUND_GENERATED entry
  // carries it and marks it recorded, so the rounds POST has nothing left to
  // record for it.
  test.each(rows(creating.filter((v) => v.roundOne)))("%s: recorded by its own ROUND_GENERATED entry", (name) => {
    const rec = forcedStart.get(name)!;
    expect(rec.status).toBe(201);
    expect(rec.startingOrderRecorded).toBe(true);
    const entries = rec.log.filter((l) => l.startsWith("logAudit ROUND_GENERATED "));
    expect(entries).toHaveLength(1);
    expect(entries[0].startsWith("logAudit ROUND_GENERATED (no tx) ")).toBe(true);
    const [{ meta }] = JSON.parse(entries[0].slice("logAudit ROUND_GENERATED (no tx) ".length)) as [{ meta: Record<string, unknown> }];
    // Two variants state an override of their own (the Swiss one FIDE-relevant).
    expect(meta.startingOrderOverride).toMatchObject({
      criterion: FORCED_START.criterion,
      violations: FORCED_START.violations,
    });
  });

  // The two generators that persist with `startingOrder: false` (placement,
  // playoff round robin) are stage generators that follow a qualifying stage.
  // They create round 1 only when every round of that stage was deleted after
  // its transition (each reopened, then deleted latest first: no guard of the
  // rounds DELETE or of the generation refuses it). Then the override stays
  // unrecorded: the rounds POST's fallback (auditStartingOrderOverride) is
  // the only record of it.
  test.each([
    ["placement", "PLACEMENT_BRACKET", false],
    ["playoff round robin", "ROUND_ROBIN", true],
  ] as const)("%s creating round 1 leaves it to the rounds POST's fallback", async (_, system, playoff) => {
    const world = pipeline(system, playoff);
    world.rounds.length = 0;
    const rec = await withForcedStart(FORCED_START, () =>
      generate(world, { nextRoundNumber: 1, stageIndex: 1, isMultiStage: true }),
    );
    expect(rec.status).toBe(201);
    expect(rec.log.some((l) => l.startsWith("tx.round.create ") && dataOf(l).roundNumber === 1)).toBe(true);
    expect(rec.startingOrderRecorded).toBe(false);
    const entries = rec.log.filter((l) => l.startsWith("logAudit ROUND_GENERATED "));
    expect(entries).toHaveLength(1);
    expect(entries[0]).not.toContain("startingOrderOverride");
  });

  test("rides on the generator's ROUND_GENERATED entry (Swiss)", () => {
    const rec = plain.get("swiss: round 1 forced over an unsorted start (the override rides on ROUND_GENERATED)")!;
    expect(rec.startingOrderRecorded).toBe(true);
  });

  // The knockout first round records it too, so the rounds POST writes no
  // fallback entry (auditStartingOrderOverride): one row.
  test("rides on the generator's ROUND_GENERATED entry (knockout first round)", () => {
    const rec = plain.get("knockout: first round forced over an unsorted start (the override rides on ROUND_GENERATED)")!;
    expect(rec.startingOrderRecorded).toBe(true);
  });
});

// ─── the PENDING placeholder ────────────────────────────────────────

/**
 * Step P is the transaction's first statement (global lock order,
 * src/lib/CLAUDE.md): the lock of the placeholder the plan read (Swiss, the
 * round made by hand), or the delete of a leftover PENDING round of every
 * round number the transaction creates — a round never of the generator's
 * own (no generator creates a PENDING round), which otherwise failed the
 * unique round number (leftover-placeholder.test.ts).
 */
describe.each(rows(creating))("placeholder step first: %s", (name) => {
  test("locks the read placeholder, or discards the PENDING rounds of exactly the created numbers", () => {
    const log = plain.get(name)!.log;
    const firstStatement = log[first(log, BEGIN) + 1];
    if (firstStatement.startsWith('tx.$queryRaw SELECT "status" FROM "Round"')) return;
    expect(firstStatement.startsWith("tx.round.deleteMany ")).toBe(true);
    const where = argOf(firstStatement).where as { roundNumber: number | { in: number[] }; status: string };
    expect(where.status).toBe("PENDING");
    const discarded = typeof where.roundNumber === "number" ? [where.roundNumber] : where.roundNumber.in;
    const created = log.filter((l) => l.startsWith("tx.round.create ")).map((l) => dataOf(l).roundNumber);
    expect(discarded).toEqual(created);
  });
});

describe("a PENDING placeholder of the new round", () => {
  test("Swiss locks and reuses it (its ExcludedRound rows stay)", () => {
    const log = plain.get("swiss: round 2 reuses the PENDING placeholder that carries an approved bye request")!.log;
    const txFirst = log[first(log, BEGIN) + 1];
    expect(txFirst).toBe('tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-pending"]');
    expect(log.some((l) => l.startsWith("tx.round.update ") && l.includes('"id":"round-pending"'))).toBe(true);
    expect(count(log, "tx.round.deleteMany ")).toBe(0);
  });

  test("the round made by hand locks and reuses it too", () => {
    const log = plain.get("manual: Swiss round 2 reuses the PENDING placeholder with an approved bye request")!.log;
    expect(log[first(log, BEGIN) + 1]).toBe(
      'tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-pending"]',
    );
    expect(count(log, "tx.round.deleteMany ")).toBe(0);
  });

  // MARKED PIN (entropy round 2, differences to verify): Swiss team deletes
  // the placeholder (and with it, cascade, its ExcludedRound rows) and
  // creates a new round.
  test("Swiss team deletes it and creates a new round", () => {
    const log = plain.get("swiss-team: round 2 deletes the PENDING placeholder (its exclusions with it)")!.log;
    expect(log[first(log, BEGIN) + 1]).toBe(
      'tx.round.deleteMany {"where":{"roundNumber":2,"status":"PENDING","tournamentId":"t1"}}',
    );
    expect(log.some((l) => l.startsWith("tx.round.create "))).toBe(true);
  });
});

// ─── the decided bracket: no transaction ────────────────────────────

describe.each(rows(decided))("%s", (name) => {
  // MARKED PIN (entropy round 2, differences to verify): a decided bracket
  // completes the tournament and its stage with two statements outside any
  // transaction, and drops the accepted blocks (no round, nothing written).
  test("completes tournament and stage outside a transaction; accepted blocks are not written", () => {
    const rec = plain.get(name)!;
    expect(rec.status).toBe(200);
    expect(count(rec.log, BEGIN)).toBe(0);
    expect(writesOutsideTransaction(rec.log)).toEqual([
      // The completion clock is stamped in the status write (Tournament.completedAt).
      'db.tournament.update {"data":{"completedAt":"<Date>","status":"COMPLETED"},"where":{"id":"t1"}}',
      'db.stage.update {"data":{"status":"COMPLETED"},"where":{"id":"stage-0"}}',
    ]);
    expect(rec.log.filter((l) => l.startsWith("notifyRoundPublished ") || l.startsWith("logAudit "))).toEqual([]);
    expect(withOverride.get(name)!.log.filter((l) => l.startsWith("logAudit BLOCK_OVERRIDDEN"))).toEqual([]);
  });
});

// ─── the random round-robin seed order ──────────────────────────────

describe("random seed order", () => {
  /** Entrant positions per board of every round (`p2` / `t2` → 2, a bye → 0). */
  function schedule(log: readonly string[]): number[][] {
    const index = (id: unknown) => (id === null ? 0 : Number(String(id).slice(1)));
    return log
      .filter((l) => l.startsWith("tx.pairing.createMany ") || l.startsWith("tx.teamPairing.createMany "))
      .map((l) =>
        (dataOf(l) as unknown as Record<string, unknown>[]).map((row) =>
          "homeTeamId" in row ? [index(row.homeTeamId), index(row.awayTeamId)] : [index(row.whitePlayerId), index(row.blackPlayerId)],
        ).flat(),
      );
  }

  // Both draw with shuffleInPlace (rr-team's inline Fisher-Yates of step 0
  // went in 153d371a): from the same Math.random values, the same schedule.
  test("rr-team and round-robin draw the same order from the same Math.random values", () => {
    const individual = schedule(plain.get("round-robin: random seed order (Math.random drawn by shuffleInPlace)")!.log);
    const team = schedule(plain.get("rr-team: random seed order (Math.random drawn by shuffleInPlace)")!.log);
    expect(individual.length).toBe(3);
    expect(team).toEqual(individual);
  });
});
