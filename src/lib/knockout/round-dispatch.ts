import { advanceDoubleElimination, advancePlayers, createGrandFinalSlots } from "./advancement";
import { resolveTiedResults, withdrawnTieWalkovers } from "./manual-resolutions";
import type {
  KoBracketSlot,
  KoMatchResult,
  KoBracketType,
  KoGrandFinalMode,
} from "./types";

/** A "previous round" in double-elimination: just enough info to build the next round. */
export interface PrevDoubleElimRound {
  bracketType: Extract<KoBracketType, "WINNER" | "LOSER">;
  roundIndex: number;
  matchResults: KoMatchResult[];
  /**
   * Slots that came in as auto-advancing byes (no opponent in their slot).
   * For the WINNER bracket these get carried forward. For the LOSER bracket
   * they are similarly survivors who didn't lose this round.
   */
  byeSlots: { slotNumber: number; playerId: string }[];
}

/** A new round to create as part of double-elim advancement. */
export interface NewDoubleElimRound {
  bracketType: KoBracketType;
  /** 0-based index within its bracket. */
  roundIndex: number;
  /** Slots for the new pairings; never empty (caller skips empty rounds). */
  slots: KoBracketSlot[];
}

export interface DoubleElimDispatch {
  /** Rounds to create, in roundNumber-incrementing order (winner, then loser, then grand-final). */
  rounds: NewDoubleElimRound[];
  /** True when the grand-final round is being scheduled now. */
  grandFinal: boolean;
  /** True when only one player/team remains across both brackets — caller should COMPLETE the tournament. */
  tournamentComplete: boolean;
  /** Eliminated player ids (lost in loser bracket this round). */
  eliminated: string[];
  /**
   * W-bracket matches whose aggregate score ended tied. The route MUST
   * react (cascade into the next tiebreak stage, or 400 with a manual-
   * resolve hint) instead of silently dropping the players. Empty when
   * every W-bracket match was decisive.
   */
  winnerTiedMatches: KoMatchResult[];
  /** Same as winnerTiedMatches, for the L-bracket. */
  loserTiedMatches: KoMatchResult[];
}

/** What the bracket rows alone do not say: earlier loser-bracket byes, withdrawals. */
export interface DoubleElimDispatchOptions {
  /**
   * Loser-bracket byes per player so far (every LOSER round of the bracket).
   * An odd loser-bracket field gives its bye to a player with the fewest
   * (altbach-day FINDING-06: never the same player round after round).
   */
  loserByeCounts?: ReadonlyMap<string, number>;
  /**
   * Withdrawn players (altbach-day FINDING-07): not paired again. In the
   * winner bracket their slot stays empty, so the opponent advances by a bye
   * (a walkover) and the bracket keeps its shape; the loser bracket, which
   * has no fixed shape, is paired without them.
   */
  withdrawn?: ReadonlySet<string>;
  /**
   * Players who have played at least one loser-bracket game (a LOSER row
   * with two players, every LOSER round of the bracket). A bye holder of the
   * previous loser round who is not in it is a dropper still waiting for an
   * opponent of their level (the standard bracket: see `planDoubleElimRounds`).
   * Not given: every bye holder counts as a loser-bracket survivor.
   */
  loserBracketPlayers?: ReadonlySet<string>;
  /**
   * Half of the field started in the loser bracket (`split-start.ts`): it is
   * one round ahead, loser round i takes in the losers of winner round i - 1.
   */
  splitStart?: boolean;
  /**
   * Everybody who lost in the same winner round enters the loser bracket in
   * the same round (`Tournament.koDropTogether`). Off: a bracket begun before
   * this rule, where droppers enter one by one as survivors need opponents.
   */
  dropTogether?: boolean;
  /** `dropTogether`: per player the loser round they first appeared in; one value per group of droppers. */
  loserDropGroups?: ReadonlyMap<string, number>;
}

/**
 * Plan the next round(s) for a DOUBLE_ELIMINATION knockout from completed
 * round data. Pure: no DB / no IO.
 *
 * Wraps `advanceDoubleElimination` and adds the round-scheduling layer the
 * route needs: bye-advancer carry-forward, grand-final slot generation, and
 * tournament-complete detection.
 *
 * Winner bracket: match winners keep the bracket slot they won (a bye's slot
 * is in the same pair-index namespace), so the bye seeds meet the winners of
 * their neighbouring pairs (RISK-007). Loser bracket, the standard double
 * elimination: survivors (players who already won or rested in the loser
 * bracket) and droppers (fresh losers of the winner bracket, and droppers
 * still waiting: a bye row and no loser-bracket game yet). While there are
 * more survivors than droppers the survivors play each other and every
 * dropper waits with a bye row ("major" round); otherwise the survivors in
 * slot order meet as many droppers, the longest waiting first, and the rest
 * wait ("minor" round); with no survivors yet the droppers meet each other.
 * With `dropTogether` a group of droppers (the losers of one winner round)
 * enters whole: it waits until the survivors are no more than its players,
 * then survivor i meets dropper i, the droppers left over meet each other and
 * an odd one rests. Later groups wait behind it.
 *
 * So the loser of the winner-bracket final waits for the last loser-bracket
 * survivor and plays them in the loser-bracket final. An odd field gives the
 * bye to the player with the fewest loser-bracket byes so far.
 */
export function planDoubleElimRounds(
  prevWinnerIn: PrevDoubleElimRound,
  prevLoserIn: PrevDoubleElimRound | null,
  options: DoubleElimDispatchOptions = {},
): DoubleElimDispatch {
  // A level match with a withdrawn player is a walkover for the other one
  // (no tiebreak game with a withdrawn player; `withdrawnTieWalkovers`).
  const walkovers = (round: PrevDoubleElimRound): PrevDoubleElimRound => {
    const out = options.withdrawn;
    if (!out || out.size === 0) return round;
    const tied = round.matchResults.filter((m) => m.playerAScore === m.playerBScore);
    const entries = withdrawnTieWalkovers(tied, (m) => ({ slotNumber: m.slotNumber, aId: m.playerAId, bId: m.playerBId }), (id) => out.has(id));
    return entries.length === 0 ? round : { ...round, matchResults: resolveTiedResults(round.matchResults, entries) };
  };
  const prevWinner = walkovers(prevWinnerIn);
  const prevLoser = prevLoserIn && walkovers(prevLoserIn);
  if (prevWinner.bracketType !== "WINNER") {
    throw new Error("planDoubleElimRounds: prevWinner.bracketType must be WINNER");
  }
  if (prevLoser && prevLoser.bracketType !== "LOSER") {
    throw new Error("planDoubleElimRounds: prevLoser.bracketType must be LOSER");
  }

  // Surface tied matches so the route can either schedule a tiebreak
  // round (cascade) or 400 with a manual-resolve hint. Without this the
  // dispatcher would silently lose both players of every tied match.
  const winnerTiedMatches = prevWinner.matchResults.filter(
    (m) => m.playerAScore === m.playerBScore,
  );
  const loserTiedMatches = (prevLoser?.matchResults ?? []).filter(
    (m) => m.playerAScore === m.playerBScore,
  );

  // A winner round whose losers the loser bracket has taken in already (loser
  // round index >= winner round index: loser round i takes in the losers of
  // winner round i). It is the latest winner round only because no later one
  // was paired — the winner-bracket final was played, or a withdrawal left one
  // player in the winner bracket. Its losers must not drop a second time (they
  // would meet themselves in the loser bracket); its survivors sit idle.
  const winnerConsumed = prevLoser !== null && prevLoser.roundIndex - (options.splitStart ? 1 : 0) >= prevWinner.roundIndex;
  const winnerResults = winnerConsumed ? [] : prevWinner.matchResults;

  const advance = advanceDoubleElimination(
    winnerResults,
    prevLoser?.matchResults ?? [],
  );
  const withdrawn = options.withdrawn ?? new Set<string>();

  // Winner bracket: the match winners at the slot they won, the bye
  // advancers at theirs — one pair-index namespace, so sorting by slot is the
  // bracket order (renumber() below re-assigns 1..n). A withdrawn advancer's
  // slot stays empty: the neighbour gets a bye.
  const winnerAdvanceRaw = advancePlayers(prevWinner.matchResults);
  const winnerAdvance = winnerConsumed ? { ...winnerAdvanceRaw, losers: [] } : winnerAdvanceRaw;
  const winnerNextSlots = [
    ...winnerAdvance.winnersBySlot.map((w) => ({ slotNumber: w.slotNumber, playerId: w.winnerId, seed: 0 })),
    ...prevWinner.byeSlots.map((b) => ({ slotNumber: b.slotNumber, playerId: b.playerId, seed: 0 })),
  ].sort((a, b) => a.slotNumber - b.slotNumber);
  const winnerNextActive = winnerNextSlots.filter((s) => !withdrawn.has(s.playerId));

  // Loser bracket: the survivors (match winners and the bye holders who
  // played in the loser bracket, slot order) and the droppers (the waiting
  // ones in slot order, then the fresh ones in `dropOrder`), without the
  // withdrawn.
  const loserAdvance = prevLoser ? advancePlayers(prevLoser.matchResults) : null;
  const played = options.loserBracketPlayers;
  const isWaiting = (id: string) => played !== undefined && !played.has(id);
  const prevByes = prevLoser ? [...prevLoser.byeSlots].sort((a, b) => a.slotNumber - b.slotNumber) : [];
  const loserSurvivors = prevLoser
    ? [
        ...loserAdvance!.winnersBySlot.map((w) => ({ slot: w.slotNumber, id: w.winnerId })),
        ...prevByes.filter((b) => !isWaiting(b.playerId)).map((b) => ({ slot: b.slotNumber, id: b.playerId })),
      ]
        .sort((a, b) => a.slot - b.slot)
        .map((s) => s.id)
        .filter((id) => !withdrawn.has(id))
    : [];
  const freshDroppers =
    prevLoser && prevLoser.matchResults.length > 0 ? dropOrder(winnerAdvance.losers, prevWinner.roundIndex) : winnerAdvance.losers;
  const droppers = [
    ...prevByes.filter((b) => isWaiting(b.playerId)).map((b) => b.playerId),
    ...freshDroppers,
  ].filter((id) => !withdrawn.has(id));
  const toSlots = (ids: readonly (string | null)[]): KoBracketSlot[] =>
    ids.map((playerId, i) => ({ slotNumber: i + 1, playerId, seed: 0 }));
  let loserRoundSlots: KoBracketSlot[];
  if (options.dropTogether && loserSurvivors.length > 0) {
    loserRoundSlots = dropTogetherSlots(loserSurvivors, droppers, options);
  } else if (options.dropTogether && prevLoser) {
    // Every survivor withdrew: the waiting group meets among itself, and only it.
    const [entering, waiting] = nextGroup(droppers, options.loserDropGroups);
    loserRoundSlots = renumber([...padTrailingBye(byeLast(toSlots(entering), options.loserByeCounts)), ...waiting.flatMap((id) => toSlots([id, null]))]);
  } else if (loserSurvivors.length > droppers.length) {
    // Major round: the survivors play each other, every dropper waits (a bye
    // row each, so the stateless next dispatch still sees them).
    const major = padTrailingBye(byeLast(toSlots(loserSurvivors), options.loserByeCounts));
    loserRoundSlots = renumber([
      ...major,
      ...droppers.flatMap((id) => toSlots([id, null])),
    ]);
  } else if (loserSurvivors.length > 0) {
    // Minor round: survivor i meets dropper i (the longest waiting first);
    // the droppers left over wait for the next round.
    const interleaved: string[] = [];
    for (let i = 0; i < loserSurvivors.length; i++) interleaved.push(loserSurvivors[i], droppers[i]);
    loserRoundSlots = renumber([
      ...toSlots(interleaved),
      ...droppers.slice(loserSurvivors.length).flatMap((id) => toSlots([id, null])),
    ]);
  } else {
    // No survivors yet (the first loser round): the droppers meet each other.
    loserRoundSlots = padTrailingBye(renumber(byeLast(toSlots(droppers), options.loserByeCounts)));
  }
  const loserNextSlots = loserRoundSlots.filter((s): s is KoBracketSlot & { playerId: string } => s.playerId !== null);
  const loserByes = prevByes;

  const winnerNextIdx = prevWinner.roundIndex + 1;
  const loserNextIdx = prevLoser ? prevLoser.roundIndex + 1 : 0;

  if (advance.grandFinal) {
    const winnerChamp = winnerNextActive[0]?.playerId;
    const loserChampId = advance.nextLoserSlots[0]?.playerId ?? loserByes[0]?.playerId;
    const loserChamp = loserChampId && !withdrawn.has(loserChampId) ? loserChampId : undefined;
    if (!winnerChamp || !loserChamp) {
      // A grand-final participant withdrew (follow-up F-A7): the other wins
      // the title by walkover; both withdrawn, nobody does. The bracket is
      // decided either way — no grand final with an empty side.
      return {
        rounds: [],
        grandFinal: false,
        tournamentComplete: true,
        eliminated: advance.eliminated,
        winnerTiedMatches,
        loserTiedMatches,
      };
    }
    return {
      rounds: [
        {
          bracketType: "GRAND_FINAL",
          roundIndex: 0,
          slots: createGrandFinalSlots(winnerChamp, loserChamp),
        },
      ],
      grandFinal: true,
      tournamentComplete: false,
      eliminated: advance.eliminated,
      winnerTiedMatches,
      loserTiedMatches,
    };
  }

  // Hand-rolled grand-final detection covers the case where the W-bracket is
  // already at 1 (idle bye) and the L-bracket just produced its champion.
  // advanceDoubleElimination only flags grandFinal when there are no fresh
  // drops *and* both brackets reduce to 1 in the same step — but in our flow
  // the W-bracket may have completed earlier and now sit idle while L plays
  // out its final round.
  const winnerSurvivorCount = winnerNextActive.length;
  const loserSurvivorCount = loserNextSlots.length;
  const winnerIdleAtChampion =
    winnerResults.length === 0 && winnerNextActive.length === 1;
  if (
    !advance.grandFinal &&
    winnerIdleAtChampion &&
    loserSurvivorCount === 1
  ) {
    const winnerChamp = winnerNextActive[0]?.playerId;
    const loserChamp = loserNextSlots[0]?.playerId;
    if (!winnerChamp || !loserChamp) {
      throw new Error(
        "Hand-rolled grand-final detection: champion ids missing " +
          `(winnerNextSlots=${winnerNextSlots.length}, loserNextSlots=${loserNextSlots.length})`,
      );
    }
    return {
      rounds: [
        {
          bracketType: "GRAND_FINAL",
          roundIndex: 0,
          slots: createGrandFinalSlots(winnerChamp, loserChamp),
        },
      ],
      grandFinal: true,
      tournamentComplete: false,
      eliminated: advance.eliminated,
      winnerTiedMatches,
      loserTiedMatches,
    };
  }

  // Withdrawals can empty a side: one player left in the whole bracket wins it.
  if (
    (winnerSurvivorCount <= 1 && loserSurvivorCount === 0) ||
    (winnerSurvivorCount === 0 && loserSurvivorCount <= 1)
  ) {
    return {
      rounds: [],
      grandFinal: false,
      tournamentComplete: true,
      eliminated: advance.eliminated,
      winnerTiedMatches,
      loserTiedMatches,
    };
  }

  const rounds: NewDoubleElimRound[] = [];

  // The next winner round, also when a withdrawal leaves one player in it: the
  // walkover is a bye row (a round of byes only is created COMPLETED), so the
  // withdrawn player is out in that round (bracket-ranking.ts) and the next
  // dispatch does not read the previous winner round again.
  if (!winnerConsumed && winnerNextSlots.length >= 2 && winnerSurvivorCount >= 1) {
    rounds.push({
      bracketType: "WINNER",
      roundIndex: winnerNextIdx,
      slots: renumber(
        winnerNextSlots.map((s) => (withdrawn.has(s.playerId) ? { ...s, playerId: null } : s)),
      ),
    });
  }

  // A lone L-bracket survivor (>= 1, not >= 2) still needs a round: the
  // dispatcher is stateless, so a player absent from the latest LOSER
  // round's pairing rows no longer exists. Happens for 2^k+1 fields (3, 5,
  // 9, 17 players) whose first W-round drops a single loser, and for the
  // 2-player field. padTrailingBye turns the lone survivor into a bye row,
  // which the next dispatch picks up via byeSlots; it also keeps L-round
  // indices contiguous so the route's koTotalRounds-based winner-consumed
  // guard stays aligned with the intake schedule.
  if (loserSurvivorCount >= 1) {
    rounds.push({
      bracketType: "LOSER",
      roundIndex: loserNextIdx,
      slots: loserRoundSlots,
    });
  }

  return {
    rounds,
    grandFinal: false,
    tournamentComplete: false,
    eliminated: advance.eliminated,
    winnerTiedMatches,
    loserTiedMatches,
  };
}

/** The droppers who entered the wait first (one winner round's losers), and the others. */
function nextGroup(droppers: readonly string[], groups: ReadonlyMap<string, number> | undefined): [string[], string[]] {
  // Fresh losers have no loser round yet: the last group.
  const groupOf = (id: string) => groups?.get(id) ?? Infinity;
  const first = Math.min(...droppers.map(groupOf));
  return [droppers.filter((id) => groupOf(id) === first), droppers.filter((id) => groupOf(id) !== first)];
}

/** The next loser round when a group of droppers enters whole (`dropTogether`). */
function dropTogetherSlots(survivors: readonly string[], droppers: readonly string[], options: DoubleElimDispatchOptions): KoBracketSlot[] {
  const slots = (ids: readonly (string | null)[]): KoBracketSlot[] => ids.map((playerId, i) => ({ slotNumber: i + 1, playerId, seed: 0 }));
  const wait = (ids: readonly string[]) => ids.flatMap((id) => slots([id, null]));
  const [entering, waiting] = nextGroup(droppers, options.loserDropGroups);
  if (survivors.length > entering.length) {
    return renumber([...padTrailingBye(byeLast(slots(survivors), options.loserByeCounts)), ...wait(droppers)]);
  }
  const met = survivors.flatMap((id, i) => [id, entering[i]]);
  return renumber([...padTrailingBye(slots([...met, ...entering.slice(survivors.length)])), ...wait(waiting)]);
}

/**
 * Where the losers of a winner-bracket round (by its index, slot order) enter
 * the loser bracket, so that two players who met in the winner bracket meet
 * again as late as the bracket allows: the second round's losers from the far
 * end, the third round's with the halves changed over, the fourth round's as
 * they are. The first round's of a split start as they are, too: nobody who
 * started in the loser bracket has played them. (Simulated over all fields:
 * no rematch before the loser bracket's fifth round with 32 players, its
 * sixth with 64.)
 */
export function dropOrder(losers: readonly string[], winnerRoundIndex: number): string[] {
  switch (winnerRoundIndex % 4) {
    case 1:
      return [...losers].reverse();
    case 2: {
      const half = Math.ceil(losers.length / 2);
      return [...losers.slice(half), ...losers.slice(0, half)];
    }
    default:
      return [...losers];
  }
}

/**
 * An odd loser-bracket field: the trailing slot is the bye (`padTrailingBye`).
 * Moves the player with the fewest loser-bracket byes so far there — the last
 * of them in slot order, which keeps the plain order when nobody had one — so
 * no player sits out round after round (altbach-day FINDING-06).
 */
function byeLast(slots: KoBracketSlot[], byeCounts: ReadonlyMap<string, number> | undefined): KoBracketSlot[] {
  if (slots.length % 2 === 0 || slots.length < 3) return slots;
  const count = (s: KoBracketSlot) => (s.playerId ? (byeCounts?.get(s.playerId) ?? 0) : 0);
  let pick = slots.length - 1;
  for (let i = slots.length - 1; i >= 0; i--) {
    if (count(slots[i]) < count(slots[pick])) pick = i;
  }
  if (pick === slots.length - 1) return slots;
  return [...slots.slice(0, pick), ...slots.slice(pick + 1), slots[pick]];
}

/**
 * Who played a loser-bracket game, and each player's loser-bracket rests (a
 * bye row after their first loser-bracket game: an odd field's bye), from the
 * rows of every LOSER round. A bye row before the first game is a dropper
 * waiting for an opponent of their level, not a rest. With `dropTogether` a
 * whole group (the players who first appear in the same loser round) has
 * entered once one of it plays, the first round's group at once.
 */
export function loserBracketHistory(
  rows: readonly { roundNumber: number; white: string; black: string | null }[],
  /** Split start: a bye of the first loser round is a starter's rest (nobody waits there). */
  splitStart = false,
  dropTogether = false,
): { loserByeCounts: Map<string, number>; loserBracketPlayers: Set<string>; loserDropGroups: Map<string, number> } {
  const loserByeCounts = new Map<string, number>();
  const loserBracketPlayers = new Set<string>();
  const loserDropGroups = new Map<string, number>();
  const byRound = new Map<number, (typeof rows)[number][]>();
  for (const row of rows) byRound.set(row.roundNumber, [...(byRound.get(row.roundNumber) ?? []), row]);
  for (const roundNumber of [...byRound.keys()].sort((a, b) => a - b)) {
    const roundRows = byRound.get(roundNumber)!;
    if (dropTogether) {
      enterGroups(
        roundRows.map((row) => [row.white, row.black]),
        roundNumber,
        loserDropGroups,
        loserBracketPlayers,
      );
    } else if (splitStart && loserBracketPlayers.size === 0) for (const row of roundRows) loserBracketPlayers.add(row.white);
    for (const row of roundRows) {
      if (row.black === null && loserBracketPlayers.has(row.white)) {
        loserByeCounts.set(row.white, (loserByeCounts.get(row.white) ?? 0) + 1);
      }
    }
    for (const row of roundRows) if (row.black !== null) loserBracketPlayers.add(row.white).add(row.black);
  }
  return { loserByeCounts, loserBracketPlayers, loserDropGroups };
}

/**
 * `dropTogether`: read one loser round's rows into the groups (first
 * appearance) and the players who have entered. The first round's group enters
 * at once, a later one in the round its first member plays in.
 */
export function enterGroups(rows: readonly (readonly [string | null, string | null])[], round: number, groups: Map<string, number>, entered: Set<string>): void {
  const first = groups.size === 0;
  for (const row of rows) for (const id of row) if (id !== null && !groups.has(id)) groups.set(id, round);
  const playing = new Set(rows.filter(([a, b]) => a !== null && b !== null).flatMap((row) => row.map((id) => groups.get(id!)!)));
  for (const [id, group] of groups) if (first || playing.has(group)) entered.add(id);
}

function renumber(slots: KoBracketSlot[]): KoBracketSlot[] {
  return slots.map((s, i) => ({ ...s, slotNumber: i + 1 }));
}

/**
 * L-bracket slot lists can come out odd (a fresh W-bracket dropper joining
 * an odd number of L-bracket survivors — e.g. the WB-final loser meeting two
 * LB semifinal winners in an 8-player field). `generateKoRoundPairings`
 * pairs slots 1v2, 3v4, … and skips a trailing unpaired slot, so without
 * padding that player would appear in neither matchResults nor byeSlots of
 * the created round — and the stateless dispatcher would silently eliminate
 * them on the next call. An explicit empty slot turns the trailing player
 * into a bye row instead, carrying them into the next L-bracket round.
 */
function padTrailingBye(slots: KoBracketSlot[]): KoBracketSlot[] {
  if (slots.length % 2 === 0) return slots;
  return [...slots, { slotNumber: slots.length + 1, playerId: null, seed: 0 }];
}

/** Result of resolving a completed grand-final round. */
export interface GrandFinalAdvanceResult {
  /**
   * Reset round to schedule (always `GRAND_FINAL_RESET`). Set only when the
   * loser-bracket player won GF1 under `BRACKET_RESET` mode. Null otherwise.
   */
  resetRound: NewDoubleElimRound | null;
  /** True when the tournament is decided and no further rounds are needed. */
  tournamentComplete: boolean;
  /** The decided champion id; null when a reset round is needed or GF tied. */
  championId: string | null;
  /** The decided runner-up id; null when not yet decided. */
  runnerUpId: string | null;
  /**
   * Set when the GF ended in a per-player aggregate tie. The route MUST cascade
   * into the next tiebreak stage instead of completing/resetting silently.
   */
  tiedMatch: KoMatchResult | null;
}

/**
 * Resolve a completed grand-final round under the configured grand-final
 * variant. Pure: no DB / no IO.
 *
 * Decision matrix:
 *
 *   gfResult        | mode           | outcome
 *   ----------------+----------------+--------------------------------------
 *   WB wins         | SINGLE_FINAL   | tournament complete, WB = champion
 *   WB wins         | BRACKET_RESET  | tournament complete, WB = champion
 *   LB wins         | SINGLE_FINAL   | tournament complete, LB = champion
 *   LB wins         | BRACKET_RESET  | reset round scheduled (no champion yet)
 *   tied            | (any)          | tiedMatch surfaced; route cascades TB
 *
 * Under BRACKET_RESET the WB player arrived in the GF undefeated; one loss to
 * the LB player puts both at one loss apiece, so a single decider round is
 * needed. When WB wins GF1, the LB player has their second loss and is out —
 * no reset.
 *
 * Caller is responsible for identifying which GF participant came from the
 * winner bracket vs. the loser bracket (typically: the sole winner of the
 * latest completed LOSER round is the LB champion). Both ids must appear in
 * the GF pairing; mismatched ids throw.
 */
export function planGrandFinalAdvancement(
  gfResult: KoMatchResult,
  wbChampionId: string,
  lbChampionId: string,
  mode: KoGrandFinalMode,
): GrandFinalAdvanceResult {
  if (wbChampionId === lbChampionId) {
    throw new Error(
      "planGrandFinalAdvancement: wbChampionId and lbChampionId must differ",
    );
  }
  const pairingIds = new Set([gfResult.playerAId, gfResult.playerBId]);
  if (!pairingIds.has(wbChampionId)) {
    throw new Error(
      `planGrandFinalAdvancement: wbChampionId=${wbChampionId} not in GF pairing`,
    );
  }
  if (!pairingIds.has(lbChampionId)) {
    throw new Error(
      `planGrandFinalAdvancement: lbChampionId=${lbChampionId} not in GF pairing`,
    );
  }

  if (gfResult.playerAScore === gfResult.playerBScore) {
    return {
      resetRound: null,
      tournamentComplete: false,
      championId: null,
      runnerUpId: null,
      tiedMatch: gfResult,
    };
  }

  // Map score → player. The GF pairing may carry the LB player as either
  // playerA or playerB — work out who actually won regardless.
  const winnerId =
    gfResult.playerAScore > gfResult.playerBScore
      ? gfResult.playerAId
      : gfResult.playerBId;
  const loserId = winnerId === gfResult.playerAId ? gfResult.playerBId : gfResult.playerAId;
  const wbWon = winnerId === wbChampionId;

  // WB win, OR LB win under SINGLE_FINAL → tournament decided.
  if (wbWon || mode === "SINGLE_FINAL") {
    return {
      resetRound: null,
      tournamentComplete: true,
      championId: winnerId,
      runnerUpId: loserId,
      tiedMatch: null,
    };
  }

  // LB win under BRACKET_RESET → schedule the reset round. Slot 1 keeps the
  // WB player as "top seed" of the reset, mirroring how `createGrandFinalSlots`
  // orders the original GF; the route can use this convention to recover
  // (wb, lb) for the reset's own advancement step.
  return {
    resetRound: {
      bracketType: "GRAND_FINAL_RESET",
      roundIndex: 0,
      slots: [
        { slotNumber: 1, playerId: wbChampionId, seed: 0 },
        { slotNumber: 2, playerId: lbChampionId, seed: 0 },
      ],
    },
    tournamentComplete: false,
    championId: null,
    runnerUpId: null,
    tiedMatch: null,
  };
}
