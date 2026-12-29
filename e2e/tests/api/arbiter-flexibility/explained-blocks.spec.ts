import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import {
  allWhiteWins,
  teamAlternatingResults,
} from "../../../data/result-generators";
import {
  runTeamTournament,
  runTournament,
  submitBoardResultsForRounds,
  submitResultsForRounds,
} from "../../../helpers/tournament-runner";
import {
  blockCodes,
  expectBlocked,
  expectBlockPayload,
  forceComplete,
  postRound,
  readiness,
  type BlockedBody,
} from "../../../helpers/blocks";
import type {
  RoundData,
  TournamentDriver,
} from "../../../drivers/tournament-driver";

/**
 * Explained blocks on round generation (docs/plans/arbiter-flexibility.md,
 * "Shared mechanism" + "Phase 1"):
 *
 *   POST /api/tournaments/{id}/rounds refuses with 409
 *     { error, code, block: { code, reason, consequence, overridable, ack, workarounds[] } }
 *   An overridable (class i) block is accepted with `?ack=CODE` (repeatable /
 *   comma-separated) or `{ acknowledge: [CODE] }`; class ii blocks never are.
 *   GET …/rounds/next/readiness lists every prelude block without writing.
 *   PATCH …/rounds/{n} { action: "forceComplete" } completes a stuck round.
 *
 * Scenario × type coverage, and why a type is left out:
 *
 * - "completed tournament → acknowledge → round generated": SWISS, SWISS_TEAM.
 *   Only these two have a round budget the arbiter owns. ROUND_ROBIN / RR_TEAM
 *   / WAM: their completed tournament answers SCHEDULE_ALREADY_GENERATED
 *   (class ii wins over the class-i TOURNAMENT_COMPLETED) — asserted in the
 *   next scenario. KNOCKOUT / KNOCKOUT_TEAM: a finished bracket has no next
 *   round to accept (a champion exists); the bracket itself ends the event.
 * - "rounds limit → acknowledge → round generated": SWISS, SWISS_TEAM (limit
 *   reached while the tournament is NOT completed: played out, then reopened
 *   by hand via `setStatus`). ROUND_ROBIN, RR_TEAM, WAM: the round budget is
 *   the schedule's length, so the block is SCHEDULE_ALREADY_GENERATED (class
 *   ii, an ack does not lift it). KNOCKOUT / KNOCKOUT_TEAM: no round budget
 *   at all (the bracket derives its length — `roundsLimit` is null for them in
 *   src/lib/pairing/round-generation/generation-state.ts).
 * - "stuck round → forceComplete → next round": all seven types. KNOCKOUT in
 *   all three configurations (single elimination; double elimination with
 *   SINGLE_FINAL and with BRACKET_RESET — the grand-final mode does not
 *   matter for round 1, but the double-elimination dispatcher is a separate
 *   code path). KNOCKOUT_TEAM is single-elimination only (double elimination
 *   is refused for teams). For KO the forced 0–0 leaves a level match, so the
 *   next POST is KO_MATCH_TIED; it is resolved via resolve-tied-match before
 *   the round is generated. ROUND_ROBIN / RR_TEAM / WAM create the whole
 *   schedule at once: round 2 already exists, so there is no "next POST";
 *   the test asserts round 1 COMPLETED and that readiness no longer names
 *   round 1 as the incomplete one.
 * - forceComplete on a COMPLETED round → 400; an invalid forced result → 400;
 *   a custom forced result with `?ack=` in the query; unknown ack codes are
 *   ignored; the legacy `?force=1` still lifts PARTICIPANTS_NOT_SORTED;
 *   readiness is readable by a foreign arbiter (read access) who still cannot
 *   generate. These are type-independent mechanics — SWISS only.
 */

// ─── Wire shapes ──────────────────────────────────────────────────────────

interface TiedBody extends BlockedBody {
  roundNumber: number;
  tiedMatches: {
    slotNumber: number;
    whitePlayerId: string;
    blackPlayerId: string | null;
    bracketType?: string;
  }[];
}

// ─── Per-type setups ──────────────────────────────────────────────────────

interface TypeSetup {
  /** Test-title label (KNOCKOUT appears in three configurations). */
  label: string;
  type: string;
  team: boolean;
  /** ROUND_ROBIN / RR_TEAM / WAM: the first POST creates every round. */
  schedule: boolean;
  knockout: boolean;
  build: (rounds: number) => Record<string, unknown>;
  populate: (driver: TournamentDriver, tid: string) => Promise<void>;
}

async function addTeams(
  driver: TournamentDriver,
  tid: string,
  teamCount: number,
  boards: number,
): Promise<void> {
  await driver.addPlayersBulk(tid, generatePlayers(teamCount * boards));
  const players = (await driver.getPlayers(tid)).sort(
    (a, b) => a.startingRank - b.startingRank,
  );
  for (const setup of generateTeams(teamCount, boards, players)) {
    const team = await driver.createTeam(tid, {
      name: setup.name,
      shortName: setup.shortName,
    });
    await driver.assignMembers(tid, team.id, setup.memberAssignments);
  }
}

/** KO ties must stop at the arbiter (409 KO_MATCH_TIED), not auto-schedule a playoff. */
const KO_MANUAL = { koTiebreakPolicy: "MANUAL" };

const SWISS: TypeSetup = {
  label: "SWISS",
  type: "SWISS",
  team: false,
  schedule: false,
  knockout: false,
  build: (rounds) => new TournamentBuilder().swiss().withRounds(rounds).build(),
  populate: async (driver, tid) => {
    await driver.addPlayersBulk(tid, generatePlayers(6));
  },
};

const SWISS_TEAM: TypeSetup = {
  label: "SWISS_TEAM",
  type: "SWISS_TEAM",
  team: true,
  schedule: false,
  knockout: false,
  build: (rounds) => new TournamentBuilder().swissTeam(2).withRounds(rounds).build(),
  populate: (driver, tid) => addTeams(driver, tid, 4, 2),
};

const ROUND_ROBIN: TypeSetup = {
  label: "ROUND_ROBIN",
  type: "ROUND_ROBIN",
  team: false,
  schedule: true,
  knockout: false,
  // 4 players → 3 rounds, all generated at once.
  build: () => new TournamentBuilder().roundRobin("standard").withRounds(3).build(),
  populate: async (driver, tid) => {
    await driver.addPlayersBulk(tid, generatePlayers(4));
  },
};

const RR_TEAM: TypeSetup = {
  label: "RR_TEAM",
  type: "RR_TEAM",
  team: true,
  schedule: true,
  knockout: false,
  // 4 teams × 2 boards → 3 rounds, all generated at once.
  build: () => new TournamentBuilder().rrTeam(2).withRounds(3).build(),
  populate: (driver, tid) => addTeams(driver, tid, 4, 2),
};

const WAM: TypeSetup = {
  label: "WAM",
  type: "WAM",
  team: false,
  schedule: true,
  knockout: false,
  // Two groups of 4 → 3 group rounds, all generated at once.
  build: () => new TournamentBuilder().wam().withRounds(3).build(),
  populate: async (driver, tid) => {
    await driver.addPlayersBulk(
      tid,
      generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }),
    );
  },
};

const KNOCKOUT_SE: TypeSetup = {
  label: "KNOCKOUT (single elimination)",
  type: "KNOCKOUT",
  team: false,
  schedule: false,
  knockout: true,
  build: () => ({ ...new TournamentBuilder().knockout().build(), ...KO_MANUAL }),
  populate: async (driver, tid) => {
    await driver.addPlayersBulk(tid, generatePlayers(4));
  },
};

function knockoutDoubleElim(grandFinalMode: "SINGLE_FINAL" | "BRACKET_RESET"): TypeSetup {
  return {
    label: `KNOCKOUT (double elimination, ${grandFinalMode})`,
    type: "KNOCKOUT",
    team: false,
    schedule: false,
    knockout: true,
    build: () => ({
      ...new TournamentBuilder()
        .knockout({ bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode })
        .build(),
      ...KO_MANUAL,
    }),
    populate: async (driver, tid) => {
      await driver.addPlayersBulk(tid, generatePlayers(4));
    },
  };
}

const KNOCKOUT_TEAM: TypeSetup = {
  label: "KNOCKOUT_TEAM",
  type: "KNOCKOUT_TEAM",
  team: true,
  schedule: false,
  knockout: true,
  build: () => ({ ...new TournamentBuilder().knockoutTeam(2).build(), ...KO_MANUAL }),
  populate: (driver, tid) => addTeams(driver, tid, 4, 2),
};

async function createTournamentOf(
  driver: TournamentDriver,
  setup: TypeSetup,
  rounds: number,
): Promise<string> {
  const tournament = await driver.createTournament(setup.build(rounds));
  expect(tournament.type).toBe(setup.type);
  await setup.populate(driver, tournament.id);
  return tournament.id;
}

// ─── Request helpers ──────────────────────────────────────────────────────

/** Every started (non-PENDING) round of the tournament, ascending. */
async function listRounds(
  driver: TournamentDriver,
  tid: string,
): Promise<{ roundNumber: number; status: string }[]> {
  const t = await driver.getTournament(tid);
  const rounds = (t.roundsList ?? []) as { roundNumber: number; status: string }[];
  return rounds
    .filter((r) => r.status !== "PENDING")
    .sort((a, b) => a.roundNumber - b.roundNumber);
}

// ─── Assertions ───────────────────────────────────────────────────────────

/** The round number a PREVIOUS_ROUND_INCOMPLETE block names (via its workaround params). */
function incompleteRoundOf(block: BlockedBody): number | undefined {
  const w = block.block.workarounds.find((x) => x.id === "forceCompleteRound");
  const n = w?.params?.roundNumber;
  return typeof n === "number" ? n : undefined;
}

// ─── Result helpers ───────────────────────────────────────────────────────

/** Complete every planned round of a Swiss-family tournament, generating each. */
async function playPlannedRounds(
  driver: TournamentDriver,
  tid: string,
  setup: TypeSetup,
  rounds: number,
): Promise<void> {
  if (setup.team) {
    await runTeamTournament(driver, tid, rounds, teamAlternatingResults);
  } else {
    await runTournament(driver, tid, rounds, allWhiteWins);
  }
}

/** Enter one result in round `round` and return the id of the game that got it. */
async function enterOneResult(
  driver: TournamentDriver,
  tid: string,
  setup: TypeSetup,
  round: RoundData,
): Promise<string> {
  if (setup.team) {
    const board = (round.teamPairings ?? [])
      .filter((tp) => tp.awayTeam)
      .flatMap((tp) => tp.boardPairings)
      .filter((bp) => bp.blackPlayerId !== null)
      .sort((a, b) => a.boardNumber - b.boardNumber)[0];
    expect(board, "round has a real board").toBeDefined();
    await driver.submitBoardResults(tid, round.roundNumber, [
      { boardPairingId: board.id, result: "WHITE_WIN" },
    ]);
    return board.id;
  }
  const game = (round.pairings ?? [])
    .filter((p) => p.blackPlayerId !== null)
    .sort((a, b) => a.boardNumber - b.boardNumber)[0];
  expect(game, "round has a real game").toBeDefined();
  await driver.submitResults(tid, round.roundNumber, [
    { pairingId: game.id, result: "WHITE_WIN" },
  ]);
  return game.id;
}

/** id → result of every real game (team: every real board) of a round. */
function gameResults(setup: TypeSetup, round: RoundData): Map<string, string> {
  const out = new Map<string, string>();
  if (setup.team) {
    for (const tp of round.teamPairings ?? []) {
      if (!tp.awayTeam) continue;
      for (const bp of tp.boardPairings) {
        if (bp.blackPlayerId !== null) out.set(bp.id, bp.result);
      }
    }
  } else {
    for (const p of round.pairings ?? []) {
      if (p.blackPlayerId !== null) out.set(p.id, p.result);
    }
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════════════

test.describe("Explained blocks — completed tournament", () => {
  for (const setup of [SWISS, SWISS_TEAM]) {
    test(`${setup.label}: completed tournament → acknowledge → round generated`, async ({
      driver,
    }) => {
      const tid = await createTournamentOf(driver, setup, 2);
      await playPlannedRounds(driver, tid, setup, 2);
      const played = await driver.getTournament(tid);
      expect(played.status).toBe("COMPLETED");
      expect(played.rounds).toBe(2);

      // Readiness names both blocks, in the prelude's guard order.
      const before = await readiness(driver, tid);
      expect(before.ready).toBe(false);
      expect(before.nextRoundNumber).toBe(3);
      expect(before.pairingSystem).toBe(setup.type);
      expect(before.pairingSystemLabel).toBeTruthy();
      expect(blockCodes(before)).toEqual(["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"]);
      expectBlockPayload(before.blocks[0].block, "TOURNAMENT_COMPLETED", true);
      expectBlockPayload(before.blocks[1].block, "ROUNDS_LIMIT_REACHED", true);

      // POST answers the first open class-i block.
      const first = expectBlocked(await postRound(driver, tid), "TOURNAMENT_COMPLETED", true);
      expect(first.block.reason).toBe(before.blocks[0].block.reason);

      // Acknowledging only the first one surfaces the second, and the refused
      // request changed nothing (overrides apply only when the round is made).
      const second = expectBlocked(
        await postRound(driver, tid, { ack: ["TOURNAMENT_COMPLETED"] }),
        "ROUNDS_LIMIT_REACHED",
        true,
      );
      expect(second.block.consequence).toContain("3");
      const unchanged = await driver.getTournament(tid);
      expect(unchanged.status).toBe("COMPLETED");
      expect(unchanged.rounds).toBe(2);

      // Both acknowledgements at once: query string for individual Swiss,
      // JSON body for the team variant (both spellings are accepted).
      const generated = setup.team
        ? await postRound(driver, tid, {
            body: { acknowledge: ["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"] },
          })
        : await postRound(driver, tid, { ack: ["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"] });
      expect(generated.status, JSON.stringify(generated.body)).toBe(201);

      const reopened = await driver.getTournament(tid);
      expect(reopened.status).toBe("IN_PROGRESS");
      expect(reopened.rounds).toBe(3);
      const round3 = await driver.getRound(tid, 3);
      expect(round3.roundNumber).toBe(3);
      expect(gameResults(setup, round3).size).toBeGreaterThan(0);

      // Afterwards the tournament is no longer "completed"; the next blocker is
      // simply the fresh round 3 waiting for its results.
      const after = await readiness(driver, tid);
      expect(after.nextRoundNumber).toBe(4);
      expect(blockCodes(after)).not.toContain("TOURNAMENT_COMPLETED");
      const incomplete = after.blocks.find((b) => b.block.code === "PREVIOUS_ROUND_INCOMPLETE");
      expect(incomplete).toBeDefined();
      expect(incompleteRoundOf(incomplete!)).toBe(3);
    });
  }
});

test.describe("Explained blocks — round budget", () => {
  for (const setup of [SWISS, SWISS_TEAM]) {
    test(`${setup.label}: rounds limit (tournament not completed) → acknowledge → round generated`, async ({
      driver,
    }) => {
      const tid = await createTournamentOf(driver, setup, 2);
      await playPlannedRounds(driver, tid, setup, 2);
      expect((await driver.getTournament(tid)).status).toBe("COMPLETED");

      // Reopen by hand: the round budget is used up but the tournament runs.
      const reopen = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
        action: "setStatus",
        status: "IN_PROGRESS",
      });
      expect(reopen.status, JSON.stringify(reopen.body)).toBe(200);
      expect((await driver.getTournament(tid)).status).toBe("IN_PROGRESS");

      const before = await readiness(driver, tid);
      expect(before.ready).toBe(false);
      expect(before.nextRoundNumber).toBe(3);
      expect(blockCodes(before)).toEqual(["ROUNDS_LIMIT_REACHED"]);

      const blocked = expectBlocked(await postRound(driver, tid), "ROUNDS_LIMIT_REACHED", true);
      expect(blocked.block.consequence).toContain("3");
      expect(blocked.block.workarounds.map((w) => w.id)).toContain("openSettings");

      // Unknown ack codes are dropped: still refused, nothing changed.
      expectBlocked(
        await postRound(driver, tid, { query: "ack=NOT_A_BLOCK_CODE&ack=FORCE_EVERYTHING" }),
        "ROUNDS_LIMIT_REACHED",
        true,
      );
      expect((await driver.getTournament(tid)).rounds).toBe(2);

      // Acknowledged: the budget grows by one and round 3 is paired. (Body
      // spelling for individual, query spelling for teams — the opposite of
      // the completed-tournament case, so both cover both.)
      const generated = setup.team
        ? await postRound(driver, tid, { ack: ["ROUNDS_LIMIT_REACHED"] })
        : await postRound(driver, tid, { body: { acknowledge: ["ROUNDS_LIMIT_REACHED"] } });
      expect(generated.status, JSON.stringify(generated.body)).toBe(201);

      const after = await driver.getTournament(tid);
      expect(after.rounds).toBe(3);
      expect(after.status).toBe("IN_PROGRESS");
      expect((await driver.getRound(tid, 3)).roundNumber).toBe(3);
    });
  }

  for (const setup of [ROUND_ROBIN, RR_TEAM, WAM]) {
    test(`${setup.label}: schedule already generated is class ii — an ack does not lift it`, async ({
      driver,
    }) => {
      const tid = await createTournamentOf(driver, setup, 3);
      const created = await postRound(driver, tid);
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const rounds = await listRounds(driver, tid);
      expect(rounds.length).toBeGreaterThanOrEqual(2);

      if (setup.team) {
        await submitBoardResultsForRounds(driver, tid, rounds.length, teamAlternatingResults);
      } else {
        await submitResultsForRounds(driver, tid, rounds.length, allWhiteWins);
      }
      expect((await driver.getTournament(tid)).status).toBe("COMPLETED");

      // Round budget is the schedule's length: no ROUNDS_LIMIT_REACHED, only
      // the schedule block next to the (class-i) completed tournament.
      const before = await readiness(driver, tid);
      expect(before.ready).toBe(false);
      expect(before.pairingSystem).toBe(setup.type);
      expect(blockCodes(before)).toEqual(["TOURNAMENT_COMPLETED", "SCHEDULE_ALREADY_GENERATED"]);

      // Class ii wins over an unacknowledged class i.
      const blocked = expectBlocked(await postRound(driver, tid), "SCHEDULE_ALREADY_GENERATED", false);
      const settings = blocked.block.workarounds.find((w) => w.id === "openSettings");
      expect(settings).toBeDefined();
      expect(settings!.kind).toBe("link");
      expect(settings!.href).toBe(`/tournaments/${tid}/edit`);

      // Acknowledging everything (including the class-ii code) changes nothing.
      expectBlocked(
        await postRound(driver, tid, {
          ack: ["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED", "SCHEDULE_ALREADY_GENERATED"],
        }),
        "SCHEDULE_ALREADY_GENERATED",
        false,
      );
      expect((await driver.getTournament(tid)).status).toBe("COMPLETED");
      expect(await listRounds(driver, tid)).toHaveLength(rounds.length);
    });
  }
});

test.describe("Explained blocks — stuck round → forceComplete → next round", () => {
  const SETUPS: TypeSetup[] = [
    SWISS,
    SWISS_TEAM,
    KNOCKOUT_SE,
    knockoutDoubleElim("SINGLE_FINAL"),
    knockoutDoubleElim("BRACKET_RESET"),
    KNOCKOUT_TEAM,
    ROUND_ROBIN,
    RR_TEAM,
    WAM,
  ];

  for (const setup of SETUPS) {
    test(`${setup.label}: one result missing → PREVIOUS_ROUND_INCOMPLETE → forceComplete`, async ({
      driver,
    }) => {
      const tid = await createTournamentOf(driver, setup, 3);
      const created = await postRound(driver, tid);
      expect(created.status, JSON.stringify(created.body)).toBe(201);

      const round1 = await driver.getRound(tid, 1);
      const enteredId = await enterOneResult(driver, tid, setup, round1);
      const openIds = [...gameResults(setup, round1).entries()]
        .filter(([id, result]) => id !== enteredId && result === "NOT_PLAYED")
        .map(([id]) => id);
      expect(openIds.length).toBeGreaterThan(0);
      const lastRound = (await listRounds(driver, tid)).at(-1)!.roundNumber;

      // ── Readiness and POST agree: class ii, with the two workarounds ──
      const before = await readiness(driver, tid);
      expect(before.ready).toBe(false);
      expect(before.pairingSystem).toBe(setup.type);
      const listed = before.blocks.find((b) => b.block.code === "PREVIOUS_ROUND_INCOMPLETE");
      expect(listed, JSON.stringify(before.blocks)).toBeDefined();

      const blocked = expectBlocked(await postRound(driver, tid), "PREVIOUS_ROUND_INCOMPLETE", false);
      // Phase 2: a round made by hand is a way out too (it may be created over the open round).
      expect(blocked.block.workarounds.map((w) => w.id)).toEqual([
        "enterResults",
        "forceCompleteRound",
        "pairManually",
      ]);
      for (const w of blocked.block.workarounds) {
        expect(w.kind).toBe("action");
        if (w.id !== "pairManually") expect(typeof w.params?.roundNumber).toBe("number");
      }
      const named = incompleteRoundOf(blocked)!;
      if (setup.schedule) {
        // Every scheduled round is PAIRED, so any of them is "not completed".
        expect(named).toBeGreaterThanOrEqual(1);
        expect(named).toBeLessThanOrEqual(lastRound);
      } else {
        expect(named).toBe(1);
        expect(incompleteRoundOf(listed!)).toBe(1);
      }

      // Not overridable: acknowledging it is ignored.
      expectBlocked(
        await postRound(driver, tid, { ack: ["PREVIOUS_ROUND_INCOMPLETE"] }),
        "PREVIOUS_ROUND_INCOMPLETE",
        false,
      );

      // ── forceComplete without the acknowledgement: explained, nothing written ──
      const refused = expectBlocked(
        await forceComplete(driver, tid, 1),
        "FORCE_COMPLETE_ROUND",
        true,
      );
      expect(refused.block.reason).toContain("1");
      const stillOpen = await driver.getRound(tid, 1);
      expect(stillOpen.status).not.toBe("COMPLETED");
      for (const id of openIds) {
        expect(gameResults(setup, stillOpen).get(id)).toBe("NOT_PLAYED");
      }

      // ── With the acknowledgement: open games get DOUBLE_FORFEIT ──
      const forced = await forceComplete(driver, tid, 1, {
        acknowledge: ["FORCE_COMPLETE_ROUND"],
      });
      expect(forced.status, JSON.stringify(forced.body)).toBe(200);
      expect((forced.body as RoundData).status).toBe("COMPLETED");

      const completed = await driver.getRound(tid, 1);
      expect(completed.status).toBe("COMPLETED");
      const results = gameResults(setup, completed);
      expect(results.get(enteredId)).toBe("WHITE_WIN");
      for (const id of openIds) expect(results.get(id)).toBe("DOUBLE_FORFEIT");

      // ── Readiness no longer names round 1 ──
      const after = await readiness(driver, tid);
      const stillIncomplete = after.blocks
        .filter((b) => b.block.code === "PREVIOUS_ROUND_INCOMPLETE")
        .map(incompleteRoundOf);
      expect(stillIncomplete).not.toContain(1);

      if (setup.schedule) {
        // The schedule already holds round 2; it is untouched and playable.
        expect((await driver.getRound(tid, 2)).status).toBe("PAIRED");
        expect(after.ready).toBe(false);
        return;
      }

      expect(after.nextRoundNumber).toBe(2);
      if (setup.knockout) {
        // The forced 0–0 leaves a level match: readiness names the knockout
        // generator's own refusal before the POST meets it (altbach-day FINDING-09).
        expect(after.ready).toBe(false);
        expect(after.blocks.map((b) => b.block.code)).toEqual(["KO_MATCH_TIED"]);
      } else {
        expect(after.ready).toBe(true);
        expect(after.blocks).toEqual([]);
      }

      let next = await postRound(driver, tid);
      if (setup.knockout) {
        // The forced 0–0 leaves a level match the arbiter must decide.
        const tied = expectBlocked(next, "KO_MATCH_TIED", false) as TiedBody;
        expect(tied.roundNumber).toBe(1);
        expect(tied.tiedMatches).toHaveLength(1);
        expect(tied.block.workarounds.map((w) => w.id)).toEqual(["resolveTiedMatch", "pairManually"]);
        expect(tied.block.workarounds[0].params?.roundNumber).toBe(1);

        const match = tied.tiedMatches[0];
        const resolved = await driver.rawRequest(
          "POST",
          `/api/tournaments/${tid}/rounds/${tied.roundNumber}/resolve-tied-match`,
          { slotNumber: match.slotNumber, winnerId: match.whitePlayerId },
        );
        expect(resolved.status, JSON.stringify(resolved.body)).toBe(200);
        next = await postRound(driver, tid);
      }
      expect(next.status, JSON.stringify(next.body)).toBe(201);
      expect((await driver.getRound(tid, 2)).roundNumber).toBe(2);
    });
  }
});

test.describe("Explained blocks — forceComplete and acknowledgement edges (SWISS)", () => {
  test("forceComplete on a COMPLETED round answers 400, with or without the ack", async ({
    driver,
  }) => {
    const tid = await createTournamentOf(driver, SWISS, 3);
    await runTournament(driver, tid, 1, allWhiteWins);
    expect((await driver.getRound(tid, 1)).status).toBe("COMPLETED");

    const bare = await forceComplete(driver, tid, 1);
    expect(bare.status, JSON.stringify(bare.body)).toBe(400);
    expect(typeof (bare.body as { error?: unknown }).error).toBe("string");

    const acked = await forceComplete(driver, tid, 1, { acknowledge: ["FORCE_COMPLETE_ROUND"] });
    expect(acked.status, JSON.stringify(acked.body)).toBe(400);
  });

  test("forceComplete with a chosen result and the ack in the query string", async ({
    driver,
  }) => {
    const tid = await createTournamentOf(driver, SWISS, 3);
    await postRound(driver, tid);
    const round1 = await driver.getRound(tid, 1);
    const ids = [...gameResults(SWISS, round1).keys()];
    expect(ids.length).toBe(3);

    // An unknown forced result is a validation error, not a block.
    const invalid = await forceComplete(driver, tid, 1, {
      result: "WHITE_WIN",
      acknowledge: ["FORCE_COMPLETE_ROUND"],
    });
    expect(invalid.status, JSON.stringify(invalid.body)).toBe(400);

    // The 409 explains the chosen result in its consequence.
    const refused = expectBlocked(
      await forceComplete(driver, tid, 1, { result: "WHITE_WIN_FORFEIT" }),
      "FORCE_COMPLETE_ROUND",
      true,
    );
    expect(refused.block.consequence).toBeTruthy();

    const forced = await forceComplete(driver, tid, 1, {
      result: "WHITE_WIN_FORFEIT",
      ack: ["FORCE_COMPLETE_ROUND"],
    });
    expect(forced.status, JSON.stringify(forced.body)).toBe(200);
    const completed = await driver.getRound(tid, 1);
    expect(completed.status).toBe("COMPLETED");
    for (const result of gameResults(SWISS, completed).values()) {
      expect(result).toBe("WHITE_WIN_FORFEIT");
    }
  });

  test("unknown ack codes are ignored — the block still answers", async ({ driver }) => {
    const tid = await createTournamentOf(driver, SWISS, 1);
    await playPlannedRounds(driver, tid, SWISS, 1);
    expect((await driver.getTournament(tid)).status).toBe("COMPLETED");

    expectBlocked(
      await postRound(driver, tid, { ack: ["NOT_A_BLOCK_CODE", "FORCE_EVERYTHING"] }),
      "TOURNAMENT_COMPLETED",
      true,
    );
    expectBlocked(
      await postRound(driver, tid, { body: { acknowledge: ["NOT_A_BLOCK_CODE", 42, null] } }),
      "TOURNAMENT_COMPLETED",
      true,
    );
    const unchanged = await driver.getTournament(tid);
    expect(unchanged.status).toBe("COMPLETED");
    expect(unchanged.rounds).toBe(1);
  });

  test("legacy ?force=1 still acknowledges PARTICIPANTS_NOT_SORTED", async ({ driver }) => {
    const tournament = await driver.createTournament(SWISS.build(3));
    // generatePlayers() is rating-descending — reversed it is guaranteed unsorted.
    await driver.addPlayersBulk(tournament.id, generatePlayers(6).reverse());

    const blocked = expectBlocked(
      await postRound(driver, tournament.id),
      "PARTICIPANTS_NOT_SORTED",
      true,
    );
    // The sort-warning dialog's legacy fields stay at the top level.
    expect(blocked.violations).toBeDefined();
    expect(blocked.criterion).toBeDefined();

    const forced = await postRound(driver, tournament.id, { force: true });
    expect(forced.status, JSON.stringify(forced.body)).toBe(201);
    expect((forced.body as { roundNumber: number }).roundNumber).toBe(1);
  });

  test("readiness is a read: a foreign arbiter may view it but not generate", async ({
    driver,
    arbiterFactory,
  }) => {
    const tid = await createTournamentOf(driver, SWISS, 1);
    await playPlannedRounds(driver, tid, SWISS, 1);
    const owner = await readiness(driver, tid);

    const foreign = await arbiterFactory();
    const viewed = await readiness(foreign.driver, tid);
    expect(blockCodes(viewed)).toEqual(blockCodes(owner));
    expect(viewed.ready).toBe(false);

    const post = await postRound(foreign.driver, tid, {
      ack: ["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"],
    });
    expect(post.status).toBe(403);

    // Reading wrote nothing.
    const t = await driver.getTournament(tid);
    expect(t.status).toBe("COMPLETED");
    expect(t.rounds).toBe(1);
  });
});
