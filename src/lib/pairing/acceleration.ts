import type { PairingPlayer, PastGame } from "./types";

/**
 * The FIDE Baku acceleration method (C.04.7 "FIDE-approved Accelerated
 * Systems", in force from 1 February 2026; before that C.04.5.1), the one
 * definition the engine TRF (`trf-writer.ts`: TRF26 `250` lines, JaVaFo `XXA`)
 * and the subgroup pass (`subgroup-preference.ts`) share:
 *
 * - Art. 1.2: group GA is "the first half of the participants, rounded up to
 *   the nearest even number" — 2 × ⌈n / 4⌉;
 * - Art. 1.3: with late entries "the last GA-participant shall be the same
 *   participant as in the previous round" — GA is fixed by round 1;
 * - Art. 1.4.1: the accelerated rounds are the first half (rounded up) of the
 *   tournament — ⌈R / 2⌉;
 * - Art. 1.4.2 / 1.4.3: GA gets the points of a win (1) as virtual points
 *   before the first half (rounded up) of the accelerated rounds, halved (½)
 *   for the remaining ones; GB and every later round get nothing.
 *   Example 1 of Art. 1.4.4: nine rounds → 1 point in rounds 1–3, ½ in 4–5.
 *
 * The virtual points count for the pairing only, never in the standings.
 */

/** Number of accelerated rounds: the first half of the tournament, rounded up. */
export function bakuAcceleratedRounds(totalRounds: number): number {
  return totalRounds > 0 ? Math.ceil(totalRounds / 2) : 0;
}

/** The accelerated rounds that carry a full virtual point (the first half, rounded up). */
export function bakuFullPointRounds(totalRounds: number): number {
  return Math.ceil(bakuAcceleratedRounds(totalRounds) / 2);
}

/** Virtual points of a GA participant in `round` (1, ½ or 0). */
export function bakuVirtualPoints(totalRounds: number, round: number): number {
  if (round < 1) return 0;
  if (round <= bakuFullPointRounds(totalRounds)) return 1;
  if (round <= bakuAcceleratedRounds(totalRounds)) return 0.5;
  return 0;
}

/**
 * Size of GA for `participants` players: 2 × ⌈n / 4⌉. 0 when GA would hold
 * everybody (n ≤ 2): with GB empty nobody is accelerated.
 */
export function bakuGroupASize(participants: number): number {
  const size = 2 * Math.ceil(Math.max(0, participants) / 4);
  return size < participants ? size : 0;
}

/**
 * GA as the pairing numbers 1..k of the engine input (`players` in starting
 * order, index + 1 = pairing number): k is the pairing number of the last GA
 * participant. GA is fixed by the participants of round 1 — the players with
 * a row in round 1 of the history (a game, a forfeit or a bye), or, while
 * round 1 itself is paired, `roundOneParticipantIds` (else the players not
 * marked withdrawn). A player placed above the last GA participant later
 * (a late entry) is in GA; one placed below is not (Art. 1.3).
 */
export function bakuGroupAEnd(
  players: readonly Pick<PairingPlayer, "id" | "withdrawn">[],
  gameHistory: readonly (readonly PastGame[])[],
  roundOneParticipantIds?: ReadonlySet<string>,
): number {
  let inRoundOne: (id: string) => boolean;
  const firstRound = gameHistory[0];
  if (firstRound && firstRound.length > 0) {
    const ids = new Set<string>();
    for (const game of firstRound) {
      ids.add(game.white);
      if (game.black) ids.add(game.black);
    }
    inRoundOne = (id) => ids.has(id);
  } else if (roundOneParticipantIds) {
    inRoundOne = (id) => roundOneParticipantIds.has(id);
  } else {
    const active = new Set(players.filter((p) => !p.withdrawn).map((p) => p.id));
    inRoundOne = (id) => active.has(id);
  }
  const participantNumbers: number[] = [];
  players.forEach((p, i) => {
    if (inRoundOne(p.id)) participantNumbers.push(i + 1);
  });
  const size = bakuGroupASize(participantNumbers.length);
  return size > 0 ? participantNumbers[size - 1] : 0;
}
