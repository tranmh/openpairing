import type { Tournament as TrfTournament } from "@echecs/trf";
import { TournamentType } from "@/generated/prisma/client";

/** Cycles a round robin can have (OpenPairing plays 1..4). */
const MAX_CYCLES = 4;

export interface FormatDetection {
  type: "SWISS" | "ROUND_ROBIN";
  /**
   * Set when the file looks like a round robin by its round count but its
   * games are no complete round robin: imported as Swiss, the reason in
   * words (the transform turns it into a FORMAT_GUESSED warning).
   */
  doubt?: string;
}

/**
 * How often each pair of the field met (every game listed with an opponent,
 * forfeits included: a forfeited round-robin game is still that pair's game),
 * counted once per round however many of the two rows name it. `null` when a
 * game names an opponent outside the field.
 */
function meetings(trf: TrfTournament): Map<string, number> | null {
  const ids = new Set(trf.players.map((p) => p.pairingNumber));
  const games = new Set<string>();
  for (const p of trf.players) {
    for (const r of p.results ?? []) {
      if (r.opponentId == null || r.opponentId === 0) continue;
      if (!ids.has(r.opponentId) || r.opponentId === p.pairingNumber) return null;
      const lo = Math.min(p.pairingNumber, r.opponentId);
      const hi = Math.max(p.pairingNumber, r.opponentId);
      games.add(`${r.round}:${lo}-${hi}`);
    }
  }
  const count = new Map<string, number>();
  for (const g of games) {
    const pair = g.slice(g.indexOf(":") + 1);
    count.set(pair, (count.get(pair) ?? 0) + 1);
  }
  return count;
}

/**
 * The games form a complete round robin of `k` cycles (1..4): every pair of
 * the field met exactly `k` times.
 */
function completeCycles(trf: TrfTournament): number | null {
  const n = trf.players.length;
  const count = meetings(trf);
  if (!count) return null;
  const pairs = (n * (n - 1)) / 2;
  if (count.size !== pairs) return null;
  const k = count.values().next().value ?? 0;
  if (k < 1 || k > MAX_CYCLES) return null;
  for (const c of count.values()) if (c !== k) return null;
  return k;
}

/**
 * Swiss or round robin. An explicit tournament-type line (092) decides.
 * Otherwise the games decide: everybody met everybody the same number of
 * times (1..4 cycles) → ROUND_ROBIN; else SWISS. A file whose round count is
 * that of a round robin of its field but whose games are no complete round
 * robin (a round robin in progress, a withdrawal, or a Swiss with as many
 * rounds) is imported as Swiss with the reason in `doubt` (decision D8).
 */
export function detectTournamentFormatWithReason(trf: TrfTournament): FormatDetection {
  const explicit = trf.tournamentType?.trim();
  if (explicit) {
    if (/round[- ]?robin|berger/i.test(explicit)) return { type: TournamentType.ROUND_ROBIN };
    if (/swiss/i.test(explicit)) return { type: TournamentType.SWISS };
  }

  const n = trf.players.length;
  if (n <= 1) return { type: TournamentType.SWISS };

  if (completeCycles(trf) !== null) return { type: TournamentType.ROUND_ROBIN };

  const singleRR = n % 2 === 0 ? n - 1 : n;
  const declared = trf.rounds;
  const rrLike = declared > 0 && declared % singleRR === 0 && declared / singleRR <= MAX_CYCLES;
  if (rrLike) {
    return {
      type: TournamentType.SWISS,
      doubt:
        `The file declares ${declared} rounds for ${n} players, as many as a round robin, ` +
        `but its games are no complete round robin (not every pair met equally often); ` +
        `imported as Swiss. If it is a round robin, import it again with the type "Round robin".`,
    };
  }
  return { type: TournamentType.SWISS };
}

export function detectTournamentFormat(trf: TrfTournament): "SWISS" | "ROUND_ROBIN" {
  return detectTournamentFormatWithReason(trf).type;
}
