import type { GeneratedPairing, GeneratedBye, PairingPlayer, PairingOutput } from "./types";

/**
 * Build the set of TRF pairing numbers for withdrawn players. Mirrors the
 * `i + 1` indexing used by buildIdMap/buildReverseIdMap in trf-writer.ts —
 * keep these two in lockstep.
 */
export function collectWithdrawnPairingNumbers(
  players: readonly PairingPlayer[]
): Set<number> {
  const result = new Set<number>();
  players.forEach((p, i) => {
    if (p.withdrawn) result.add(i + 1);
  });
  return result;
}

/**
 * Parse the `-p` output format used by both bbpPairings and JaVaFo.
 *
 * Format:
 *   <number of boards>
 *   <white pairing number> <black pairing number>
 *   ...
 *
 * A pairing number of 0 means a bye.
 * A player not listed in any pairing line gets the bye — EXCEPT those in
 * `withdrawnPairingNumbers`. The TRF emits "Z" (absent) for withdrawn
 * players (and players with a requested bye) so the engine omits them from
 * its output; without this filter the fallback credits each withdrawn player
 * with a full-point bye, which then ends up persisted as a real Pairing row.
 *
 * At most one pairing-allocated bye per round (FIDE C.04.1 Art. 3: "Should
 * the number of participants to be paired be odd, one participant is not
 * paired"; TRF16: `U` "at most once for round"). An answer that would leave
 * more than one active player without an opponent — a truncated or broken
 * engine file — is refused as an engine failure (the round generation's
 * explained ENGINE_FAILED block), never published as several byes.
 */
export function parsePairingOutput(
  output: string,
  reverseIdMap: Map<number, string>,
  playerCount: number,
  withdrawnPairingNumbers?: ReadonlySet<number>
): PairingOutput {
  const lines = output.trim().split("\n").filter((l) => l.trim());
  if (lines.length === 0) {
    throw new Error("Failed to parse pairing output: empty output");
  }

  const pairings: GeneratedPairing[] = [];
  const byes: GeneratedBye[] = [];
  const pairedPlayers = new Set<number>();

  // First line is the number of boards; pairing lines follow
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].trim().split(/\s+/);
    if (parts.length < 2) continue;

    const whiteNum = parseInt(parts[0], 10);
    const blackNum = parseInt(parts[1], 10);

    if (isNaN(whiteNum) || isNaN(blackNum)) continue;

    // 0 means bye
    if (blackNum === 0) {
      const playerId = reverseIdMap.get(whiteNum);
      if (playerId) {
        byes.push({ player: playerId });
        pairedPlayers.add(whiteNum);
      }
      continue;
    }
    if (whiteNum === 0) {
      const playerId = reverseIdMap.get(blackNum);
      if (playerId) {
        byes.push({ player: playerId });
        pairedPlayers.add(blackNum);
      }
      continue;
    }

    const whiteId = reverseIdMap.get(whiteNum);
    const blackId = reverseIdMap.get(blackNum);

    if (whiteId && blackId) {
      pairings.push({ white: whiteId, black: blackId });
      pairedPlayers.add(whiteNum);
      pairedPlayers.add(blackNum);
    }
  }

  // A zero-board output while ≥2 active players await pairing means the
  // engine could not produce a legal pairing under the absolute criteria
  // (C.04.1.b no-rematch can make a round genuinely unpairable, e.g. after
  // withdrawals in a small field). bbpPairings exits 1 in that state, but
  // JaVaFo prints "Pairing impossible … intervene manually" to stderr only
  // and still writes a 0-board output file with exit 0 — without this guard
  // the fallback below would silently credit every active player with a
  // full-point bye and persist that as a real round.
  if (pairings.length === 0 && byes.length === 0) {
    const active = playerCount - (withdrawnPairingNumbers?.size ?? 0);
    if (active >= 2) {
      throw new Error(
        `Pairing impossible: engine returned no pairings for ${active} active players (arbiter intervention required)`
      );
    }
  }

  // A player not in a pairing line gets the bye, skipping withdrawn players.
  for (let n = 1; n <= playerCount; n++) {
    if (pairedPlayers.has(n)) continue;
    if (withdrawnPairingNumbers?.has(n)) continue;
    const playerId = reverseIdMap.get(n);
    if (playerId) {
      byes.push({ player: playerId });
    }
  }

  // C.04.1 Art. 3: one bye at most. More means the engine's answer is
  // incomplete (or names a second bye) — refuse it rather than invent byes.
  if (byes.length > 1) {
    throw new Error(
      `Pairing incomplete: the engine's answer leaves ${byes.length} players without an opponent, but a round has at most one pairing-allocated bye (arbiter intervention required)`
    );
  }

  return { pairings, byes };
}
