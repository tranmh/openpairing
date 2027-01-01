import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import type {
  TournamentDriver,
  RoundData,
  PairingData,
  ResultEntry,
} from "../../../drivers/tournament-driver";

interface PairingShape extends PairingData {
  koBracketSlot: number | null;
  koMatchNumber: number | null;
}

interface RoundMeta extends RoundData {
  koBracketType?: string | null;
  koTiebreakStage?: string | null;
  koGamesPerMatch?: number | null;
  koParentRoundNumber?: number | null;
}

async function generate(
  driver: TournamentDriver,
  tid: string,
): Promise<RoundData> {
  const created = await driver.generateRound(tid);
  return driver.getRound(tid, created.roundNumber);
}

async function dispatch(
  driver: TournamentDriver,
  tid: string,
): Promise<{ status: number; rounds: RoundMeta[] }> {
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds`);
  if (res.status === 200) return { status: 200, rounds: [] };
  if (res.status !== 201) {
    return { status: res.status, rounds: [] };
  }
  const list = Array.isArray(res.body)
    ? (res.body as Array<{ roundNumber: number }>)
    : [res.body as { roundNumber: number }];
  const rounds: RoundMeta[] = [];
  for (const r of list) {
    rounds.push((await driver.getRound(tid, r.roundNumber)) as RoundMeta);
  }
  return { status: 201, rounds };
}

/** Every round there is, in order. */
async function loadRounds(driver: TournamentDriver, tid: string): Promise<RoundMeta[]> {
  const rounds: RoundMeta[] = [];
  for (;;) {
    const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/${rounds.length + 1}`);
    if (res.status !== 200) return rounds;
    rounds.push(res.body as RoundMeta);
  }
}

function realPairings(round: RoundData): PairingShape[] {
  return ((round.pairings ?? []) as unknown as PairingShape[]).filter(
    (p) => p.blackPlayerId,
  );
}

/**
 * Make every match in the round end 1-1 (one white-win + one black-win
 * per slot), so per-player aggregation lands at a tie regardless of who
 * was white in which game.
 */
function tiedResults(pairings: PairingShape[]): ResultEntry[] {
  const bySlot = new Map<number, PairingShape[]>();
  for (const p of pairings) {
    const slot = p.koBracketSlot ?? 0;
    if (!bySlot.has(slot)) bySlot.set(slot, []);
    bySlot.get(slot)!.push(p);
  }
  const out: ResultEntry[] = [];
  for (const [, games] of bySlot) {
    games.sort((a, b) => (a.koMatchNumber ?? 0) - (b.koMatchNumber ?? 0));
    // 2-game match → game 1 WHITE_WIN, game 2 WHITE_WIN. Game 1 white
    // becomes game 2 black (alternating), so per-player score is 1-1
    // for both players regardless of anchor.
    out.push({ pairingId: games[0].id, result: "WHITE_WIN" });
    if (games[1]) out.push({ pairingId: games[1].id, result: "WHITE_WIN" });
  }
  return out;
}

test.describe("DOUBLE_ELIMINATION — FIDE_FULL tiebreak cascade", () => {
  test("RAPID → BLITZ → ARMAGEDDON chain resolves a deadlocked W-R1", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({
        bracketFormat: "DOUBLE_ELIMINATION",
        gamesPerMatch: 2,
      })
      .withRounds(4)
      .build();
    config.koTiebreakPolicy = "FIDE_FULL";
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    // ── W-R1 (2 matches, 2 games each = 4 rows). Both end 1-1.
    const r1 = await generate(driver, tournament.id);
    const r1Real = realPairings(r1);
    expect(r1Real).toHaveLength(4);
    await driver.submitResults(tournament.id, 1, tiedResults(r1Real));

    // ── The level matches got their RAPID games without a click, and no
    // loser-bracket round exists before the upper round is decided.
    const tiebreak = async (stage: string) => (await loadRounds(driver, tournament.id)).find((r) => r.koTiebreakStage === stage);
    const rapid = await tiebreak("RAPID");
    expect(rapid).toBeDefined();
    expect(rapid!.koParentRoundNumber).toBe(1);
    // Rapid round should still cover both tied matches (2 slots × 2 games).
    expect(realPairings(rapid!)).toHaveLength(4);

    // Tie the rapid round 1-1 too.
    await driver.submitResults(
      tournament.id,
      rapid!.roundNumber,
      tiedResults(realPairings(rapid!)),
    );

    // ── BLITZ follows.
    const blitz = await tiebreak("BLITZ");
    expect(blitz).toBeDefined();
    expect(blitz!.koParentRoundNumber).toBe(rapid!.roundNumber);
    expect(realPairings(blitz!)).toHaveLength(4);

    await driver.submitResults(
      tournament.id,
      blitz!.roundNumber,
      tiedResults(realPairings(blitz!)),
    );

    // ── ARMAGEDDON follows. Single game per match, draw-odds
    // mean a draw counts as a black win — but to keep this test purely
    // about chain structure, give a decisive WHITE_WIN.
    const armageddon = await tiebreak("ARMAGEDDON");
    expect(armageddon).toBeDefined();
    expect(armageddon!.koParentRoundNumber).toBe(blitz!.roundNumber);
    const armageddonReal = realPairings(armageddon!);
    expect(armageddonReal).toHaveLength(2); // 2 slots × 1 game.
    await driver.submitResults(
      tournament.id,
      armageddon!.roundNumber,
      armageddonReal.map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })),
    );

    // ── Next round: chain must converge — caller now sees W-R2 + L-R1
    // (the classical advancement, sourced from the resolved chain).
    const res = await dispatch(driver, tournament.id);
    expect(res.status).toBe(201);
    const wR2 = res.rounds.find(
      (r) => r.koBracketType === "WINNER" && r.koTiebreakStage == null,
    );
    const lR1 = res.rounds.find(
      (r) => r.koBracketType === "LOSER" && r.koTiebreakStage == null,
    );
    expect(wR2).toBeDefined();
    expect(lR1).toBeDefined();
    // 4 players → W-R2 has 1 slot × 2 games per match = 2 pairings.
    expect(realPairings(wR2!)).toHaveLength(2);
    expect(new Set(realPairings(wR2!).map((p) => p.koBracketSlot)).size).toBe(1);
    // 2 droppers from W-R1 → L-R1 has 1 slot × 2 games = 2 pairings.
    expect(realPairings(lR1!)).toHaveLength(2);
    expect(new Set(realPairings(lR1!).map((p) => p.koBracketSlot)).size).toBe(1);
  });
});
