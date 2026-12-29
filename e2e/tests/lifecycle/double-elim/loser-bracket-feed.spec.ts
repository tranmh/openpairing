import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type {
  TournamentDriver,
  RoundData,
  PairingData,
} from "../../../drivers/tournament-driver";

interface RoundMeta extends RoundData {
  koBracketType?: string | null;
  koTiebreakStage?: string | null;
  koRoundIndex?: number | null;
}

async function dispatch(
  driver: TournamentDriver,
  tid: string,
): Promise<RoundMeta[]> {
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds`);
  if (res.status === 200) return [];
  if (res.status !== 201) {
    throw new Error(`generate failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const list = Array.isArray(res.body)
    ? (res.body as Array<{ roundNumber: number }>)
    : [res.body as { roundNumber: number }];
  const rounds: RoundMeta[] = [];
  for (const r of list) rounds.push((await driver.getRound(tid, r.roundNumber)) as RoundMeta);
  return rounds;
}

function realPairings(round: RoundData): PairingData[] {
  return (round.pairings ?? []).filter((p) => p.blackPlayerId);
}

test.describe("DOUBLE_ELIMINATION — loser-bracket interleaving (16 players)", () => {
  test("losers from W-R(n) feed L-R at the right depth and never produce immediate rematches", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout({
        bracketFormat: "DOUBLE_ELIMINATION",
        gamesPerMatch: 1,
      })
      .withRounds(8)
      .build();
    config.koTiebreakPolicy = "ARMAGEDDON";
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(16));

    // Keep a per-round transcript so we can audit interleaving.
    type Snapshot = {
      bracket: "WINNER" | "LOSER" | "GRAND_FINAL";
      roundNumber: number;
      slots: { slot: number; whiteId: string; blackId: string | null }[];
    };
    const transcript: Snapshot[] = [];

    function snapshot(round: RoundMeta) {
      transcript.push({
        bracket: round.koBracketType as Snapshot["bracket"],
        roundNumber: round.roundNumber,
        slots: realPairings(round).map((p) => ({
          slot: (p as Record<string, unknown>).koBracketSlot as number,
          whiteId: p.whitePlayerId,
          blackId: p.blackPlayerId,
        })),
      });
    }

    // ── W-R1: 8 matches.
    const r1Created = await driver.generateRound(tournament.id);
    const r1 = (await driver.getRound(
      tournament.id,
      r1Created.roundNumber,
    )) as RoundMeta;
    expect(realPairings(r1)).toHaveLength(8);
    snapshot(r1);
    const wR1Losers = realPairings(r1).map((p) => p.blackPlayerId!);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));

    // Iterate dispatch loop, recording each created round and feeding
    // allWhiteWins until the tournament completes.
    let safety = 12;
    while (safety-- > 0) {
      const next = await dispatch(driver, tournament.id);
      if (next.length === 0) break;
      for (const r of next) {
        snapshot(r);
        if (realPairings(r).length > 0) {
          await driver.submitResults(
            tournament.id,
            r.roundNumber,
            allWhiteWins(r.pairings!),
          );
        }
      }
    }
    expect(safety).toBeGreaterThan(0);

    // ── Audit: the FIRST L-bracket round must contain exactly the
    // 8 losers from W-R1 (no winners merged in yet — that's L-R2). With
    // 16 players this is L-R0 in koRoundIndex terms (the "intake").
    const lR1 = transcript.find((s) => s.bracket === "LOSER");
    expect(lR1).toBeDefined();
    const lR1Players = new Set<string>();
    for (const slot of lR1!.slots) {
      lR1Players.add(slot.whiteId);
      if (slot.blackId) lR1Players.add(slot.blackId);
    }
    for (const id of wR1Losers) {
      expect(lR1Players.has(id)).toBe(true);
    }
    // L-R1 has 4 matches (8 droppers / 2).
    expect(lR1!.slots).toHaveLength(4);

    // ── No immediate rematches: in any L-bracket round, the same pair
    // (a, b) that played in the previous round must not face each other
    // again. Check by walking pairs of consecutive LOSER rounds.
    const loserRounds = transcript.filter((s) => s.bracket === "LOSER");
    for (let i = 1; i < loserRounds.length; i++) {
      const prev = loserRounds[i - 1];
      const cur = loserRounds[i];
      for (const slotPrev of prev.slots) {
        for (const slotCur of cur.slots) {
          const pair1 = new Set([slotPrev.whiteId, slotPrev.blackId].filter(Boolean));
          const pair2 = new Set([slotCur.whiteId, slotCur.blackId].filter(Boolean));
          // Disallow exact same pair re-meeting one round later.
          if (pair1.size === 2 && pair2.size === 2) {
            const sameSet =
              [...pair1].every((p) => pair2.has(p as string));
            expect(sameSet).toBe(false);
          }
        }
      }
    }

    // ── Tournament completed.
    const t = await driver.getTournament(tournament.id);
    expect(t.status).toBe("COMPLETED");
  });
});
