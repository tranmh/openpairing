/**
 * Rematch detection for manual pairing.
 *
 * Manual pairing intentionally lets an arbiter pair any two players — including
 * opponents who have already met — because the arbiter may have no other choice
 * (e.g. only a few active players remain in a late round, all of whom have
 * played each other). These helpers surface a *non-blocking* warning so the
 * arbiter pairs rematches knowingly; they never reject a pairing.
 *
 * Opponent history is color-agnostic: A-vs-B and B-vs-A in earlier rounds both
 * count as "they have met". Byes (no black player) are not opponents. This is
 * intentional — do not make it color-aware here. The round currently under
 * edit must instead be excluded from the *input* rounds before it reaches
 * `buildOpponentHistory` (see `?excludeRound` on
 * `GET /api/tournaments/[id]/opponent-history`); otherwise a plain color swap
 * within that round would match its own pre-edit row and produce a false
 * "already played" warning even though the two players have never actually
 * met in a *different* round.
 */

/** A prior round's pairings, as needed to derive who has met whom. */
export interface RoundPairings {
  roundNumber: number;
  pairings: { whitePlayerId: string; blackPlayerId: string | null }[];
}

/** playerId → (opponentId → sorted round numbers they met). */
export type OpponentHistory = Map<string, Map<string, number[]>>;

/** A current pairing under consideration. */
export interface CurrentPairing {
  whitePlayerId: string;
  blackPlayerId: string | null;
}

/** A current pairing that repeats an earlier opponent. */
export interface Rematch {
  whiteId: string;
  blackId: string;
  /** Earlier round numbers in which the two players met, ascending. */
  rounds: number[];
}

function record(history: OpponentHistory, a: string, b: string, round: number): void {
  let opponents = history.get(a);
  if (!opponents) {
    opponents = new Map();
    history.set(a, opponents);
  }
  const rounds = opponents.get(b);
  if (rounds) {
    if (!rounds.includes(round)) rounds.push(round);
  } else {
    opponents.set(b, [round]);
  }
}

/**
 * Build a color-agnostic opponent-history map from prior rounds. Bye rows
 * (null or "" black id) contribute no opponents.
 */
export function buildOpponentHistory(rounds: RoundPairings[]): OpponentHistory {
  const history: OpponentHistory = new Map();
  for (const round of rounds) {
    for (const p of round.pairings) {
      const white = p.whitePlayerId;
      const black = p.blackPlayerId;
      if (!white || !black) continue;
      record(history, white, black, round.roundNumber);
      record(history, black, white, round.roundNumber);
    }
  }
  // Keep round lists ascending for stable, readable warnings.
  for (const opponents of history.values()) {
    for (const rounds of opponents.values()) rounds.sort((x, y) => x - y);
  }
  return history;
}

/**
 * Return the subset of `pairings` whose two players have already met. Byes are
 * skipped. Order follows the input pairing order.
 */
export function findRematches(
  pairings: CurrentPairing[],
  history: OpponentHistory,
): Rematch[] {
  const out: Rematch[] = [];
  for (const p of pairings) {
    const white = p.whitePlayerId;
    const black = p.blackPlayerId;
    if (!white || !black) continue;
    const rounds = history.get(white)?.get(black);
    if (rounds && rounds.length > 0) {
      out.push({ whiteId: white, blackId: black, rounds: [...rounds] });
    }
  }
  return out;
}

/** JSON-safe shape for transport over the API. */
export type SerializedOpponentHistory = Record<string, Record<string, number[]>>;

export function serializeOpponentHistory(
  history: OpponentHistory,
): SerializedOpponentHistory {
  const obj: SerializedOpponentHistory = {};
  for (const [player, opponents] of history) {
    obj[player] = Object.fromEntries(opponents);
  }
  return obj;
}

export function deserializeOpponentHistory(
  obj: SerializedOpponentHistory,
): OpponentHistory {
  const history: OpponentHistory = new Map();
  for (const [player, opponents] of Object.entries(obj ?? {})) {
    history.set(player, new Map(Object.entries(opponents)));
  }
  return history;
}
