import type {
  PairingData,
  ResultEntry,
  TeamPairingData,
  BoardResultEntry,
} from "../drivers/tournament-driver";

/** Filter out byes (no black player) */
function realPairings(pairings: PairingData[]): PairingData[] {
  return pairings.filter((p) => p.blackPlayerId !== null);
}

export function allWhiteWins(pairings: PairingData[]): ResultEntry[] {
  return realPairings(pairings).map((p) => ({
    pairingId: p.id,
    result: "WHITE_WIN",
  }));
}

export function allBlackWins(pairings: PairingData[]): ResultEntry[] {
  return realPairings(pairings).map((p) => ({
    pairingId: p.id,
    result: "BLACK_WIN",
  }));
}

export function allDraws(pairings: PairingData[]): ResultEntry[] {
  return realPairings(pairings).map((p) => ({
    pairingId: p.id,
    result: "DRAW",
  }));
}

/**
 * Multi-game KO winner mapping: for each `koBracketSlot`, identify the
 * slot's "slot-A" player (= white of the game with the smallest
 * `koMatchNumber`) and award them the win in every game of that slot.
 *
 * Single-game KOs (gamesPerMatch=1): one pairing per slot, slot-A = its
 * white player, output is identical to `allWhiteWins`. Multi-game KOs
 * (gamesPerMatch >= 2): colors alternate per game within a slot, so
 * `allWhiteWins` would give game 1 to slot A and game 2 to slot B —
 * aggregating to a draw and tripping the route's
 * `koMatchTiedNeedsResolution` 400. This helper instead aggregates the
 * match into a decisive slot-A win regardless of how many games the
 * match runs.
 */
export function slotAWinsAllGames(pairings: PairingData[]): ResultEntry[] {
  const real = realPairings(pairings);
  const bySlot = new Map<number, { firstMatchNum: number; winnerId: string }>();
  for (const p of real) {
    const slot = (p as Record<string, unknown>).koBracketSlot as number | null;
    if (slot == null) continue;
    const matchNum =
      ((p as Record<string, unknown>).koMatchNumber as number | null) ?? 1;
    const cur = bySlot.get(slot);
    if (!cur || matchNum < cur.firstMatchNum) {
      bySlot.set(slot, { firstMatchNum: matchNum, winnerId: p.whitePlayerId });
    }
  }
  return real.map((p) => {
    const slot = (p as Record<string, unknown>).koBracketSlot as number | null;
    const winnerId = slot != null ? bySlot.get(slot)?.winnerId : undefined;
    if (!winnerId) {
      throw new Error(
        `slotAWinsAllGames: no slot/winner mapping for pairing ${p.id}`,
      );
    }
    return {
      pairingId: p.id,
      result: p.whitePlayerId === winnerId ? "WHITE_WIN" : "BLACK_WIN",
    };
  });
}

/**
 * Result entries that make a specific player win every real pairing in the
 * round. Use when you can't rely on slot/color conventions — e.g. in a KO
 * double-elim grand final where opponent-history balancing (commit 2627049)
 * may swap who's white, so `allWhiteWins` no longer reliably advances the
 * higher-seeded player. Callers identify the intended winner by id (e.g.
 * the WB champion they've been tracking through prior WB rounds).
 */
export function resultsForWinner(
  pairings: PairingData[],
  winnerId: string,
): ResultEntry[] {
  return realPairings(pairings).map((p) => {
    if (p.whitePlayerId !== winnerId && p.blackPlayerId !== winnerId) {
      throw new Error(
        `resultsForWinner: winnerId=${winnerId} not in pairing ${p.id} ` +
          `(white=${p.whitePlayerId}, black=${p.blackPlayerId})`,
      );
    }
    return {
      pairingId: p.id,
      result: p.whitePlayerId === winnerId ? "WHITE_WIN" : "BLACK_WIN",
    };
  });
}

export function alternatingResults(pairings: PairingData[]): ResultEntry[] {
  const results = ["WHITE_WIN", "BLACK_WIN", "DRAW"];
  return realPairings(pairings).map((p, i) => ({
    pairingId: p.id,
    result: results[i % 3],
  }));
}

/** Simple seeded PRNG (mulberry32) for reproducible results */
function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededRandom(
  pairings: PairingData[],
  seed: number
): ResultEntry[] {
  const rng = mulberry32(seed);
  const results = ["WHITE_WIN", "BLACK_WIN", "DRAW"];
  return realPairings(pairings).map((p) => ({
    pairingId: p.id,
    result: results[Math.floor(rng() * 3)],
  }));
}

/** Extract all board results from team pairings */
export function teamAlternatingResults(
  teamPairings: TeamPairingData[]
): BoardResultEntry[] {
  const results = ["WHITE_WIN", "BLACK_WIN", "DRAW"];
  let i = 0;
  const boardResults: BoardResultEntry[] = [];

  for (const tp of teamPairings) {
    if (!tp.awayTeam) continue; // skip byes
    for (const bp of tp.boardPairings) {
      if (bp.blackPlayerId === null) continue;
      boardResults.push({
        boardPairingId: bp.id,
        result: results[i % 3],
      });
      i++;
    }
  }
  return boardResults;
}

export function teamSeededRandom(
  teamPairings: TeamPairingData[],
  seed: number
): BoardResultEntry[] {
  const rng = mulberry32(seed);
  const results = ["WHITE_WIN", "BLACK_WIN", "DRAW"];
  const boardResults: BoardResultEntry[] = [];

  for (const tp of teamPairings) {
    if (!tp.awayTeam) continue;
    for (const bp of tp.boardPairings) {
      if (bp.blackPlayerId === null) continue;
      boardResults.push({
        boardPairingId: bp.id,
        result: results[Math.floor(rng() * 3)],
      });
    }
  }
  return boardResults;
}
