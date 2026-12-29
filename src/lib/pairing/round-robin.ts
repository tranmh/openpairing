export interface RoundRobinPairing {
  home: number; // 1-based position (0 = bye)
  away: number; // 1-based position (0 = bye)
}

export interface RoundRobinRound {
  roundNumber: number;
  pairings: RoundRobinPairing[];
}

/**
 * Generate a round-robin schedule from the FIDE Berger tables (FIDE Handbook
 * C.05, Annex 1).
 *
 * For n players (n even; an odd field adds the virtual player n, the bye),
 * round r is built around a_r = 1 + (r - 1) * n/2 (mod n - 1, in 1..n-1):
 * - board 1: a_r against player n — a_r has White in odd rounds, n in even
 *   rounds;
 * - board k (2..n/2): a_r + (k - 1) with White against a_r - (k - 1)
 *   (both mod n - 1, in 1..n-1).
 * This reproduces the published tables, e.g. for 3-4 players
 * Rd1: 1-4, 2-3 | Rd2: 4-3, 1-2 | Rd3: 2-4, 3-1, and for an odd field the
 * player due to meet the highest number has the bye (5 players: byes in the
 * order 1, 4, 2, 5, 3).
 *
 * @param playerCount - Number of players (minimum 3)
 * @param cycles - Number of full cycles (1-4, default 1). Even cycles mirror colors;
 *        every cycle but the last plays its last two rounds in reverse order
 *        (FIDE C.05 recommendation for a double round robin, extended to
 *        triple / quadruple ones; 4 players: the odd cycles): nobody gets
 *        three same colours in a row.
 * @returns Array of rounds, each containing position-based pairings
 *          (home = White). Position 0 means "bye" (only appears when
 *          playerCount is odd). Caller maps positions to actual player IDs.
 */
export function generateRoundRobinSchedule(
  playerCount: number,
  cycles: number = 1,
  options: RoundRobinScheduleOptions = {},
): RoundRobinRound[] {
  if (!Number.isInteger(playerCount) || playerCount < 3) {
    throw new Error("Round-robin requires at least 3 players");
  }
  if (cycles < 1 || cycles > 4 || !Number.isInteger(cycles)) {
    throw new Error("Cycles must be an integer between 1 and 4");
  }
  if (options.returnLeg === "mirrored" && cycles !== 2) {
    throw new Error("A mirrored return leg needs exactly two cycles");
  }
  const rounds = bergerSchedule(playerCount, cycles, options.returnLeg ?? "fide");
  return applyScheduleOptions(rounds, playerCount, options);
}

/**
 * Options of a team league's Berger schedule (docs/plans/team-leagues.md,
 * Phase 3; the pairing modes of Portal64's `pairing.php`, findings P3). All
 * absent = FIDE C.05 as before. Applied in this order: the return leg, the
 * last two rounds, home and away.
 *
 * - `returnLeg: "mirrored"` (two cycles only; Portal64 bit 32): the return leg
 *   is the first leg in reverse round order with home and away reversed, so
 *   the turn of the cycle repeats a pairing's teams on the same side only
 *   after a full leg; no C.05 reversal of the first leg's last two rounds is
 *   needed (the turn of the cycle gives no team three home or away matches
 *   in a row). Combined with `lastRounds` "swapped" / "central" an even
 *   field does get runs of three at the swapped rounds (review finding 15:
 *   the expectations of the real fixtures show them) — the option trades
 *   the alternation for the central last round.
 * - `lastRounds: "swapped"` (bit 2): the schedule's last two rounds in reverse
 *   order. `"central"` (bit 64): the same, and the round brought forward turns
 *   the highest number's match so that team keeps its alternation; the last
 *   round, played at one central venue, keeps its home sides (they do not
 *   matter there).
 * - `swapHomeAway` (bit 1): every match with home and away reversed.
 */
export interface RoundRobinScheduleOptions {
  swapHomeAway?: boolean;
  lastRounds?: RoundRobinLastRounds;
  returnLeg?: RoundRobinReturnLeg;
}

export const ROUND_ROBIN_LAST_ROUNDS = ["standard", "swapped", "central"] as const;
export type RoundRobinLastRounds = (typeof ROUND_ROBIN_LAST_ROUNDS)[number];
export const ROUND_ROBIN_RETURN_LEGS = ["fide", "mirrored"] as const;
export type RoundRobinReturnLeg = (typeof ROUND_ROBIN_RETURN_LEGS)[number];

/** The options of a tournament row's schedule columns (unknown values = the default). */
export function scheduleOptionsOf(t: {
  scheduleSwapHomeAway?: boolean | null;
  scheduleLastRounds?: string | null;
  scheduleReturnLeg?: string | null;
}): RoundRobinScheduleOptions {
  const lastRounds = (ROUND_ROBIN_LAST_ROUNDS as readonly string[]).includes(t.scheduleLastRounds ?? "")
    ? (t.scheduleLastRounds as RoundRobinLastRounds)
    : "standard";
  const returnLeg = t.scheduleReturnLeg === "mirrored" ? "mirrored" : "fide";
  return { swapHomeAway: t.scheduleSwapHomeAway === true, lastRounds, returnLeg };
}

/** Whether the options change anything (all default = FIDE C.05). */
export function hasScheduleOptions(o: RoundRobinScheduleOptions): boolean {
  return o.swapHomeAway === true || (o.lastRounds ?? "standard") !== "standard" || (o.returnLeg ?? "fide") !== "fide";
}

const turned = (p: RoundRobinPairing): RoundRobinPairing => ({ home: p.away, away: p.home });

function applyScheduleOptions(
  rounds: RoundRobinRound[],
  playerCount: number,
  options: RoundRobinScheduleOptions,
): RoundRobinRound[] {
  let out = rounds.map((r) => r.pairings.map((p) => ({ ...p })));
  const lastRounds = options.lastRounds ?? "standard";
  if (lastRounds !== "standard" && out.length >= 2) {
    const last = out.length - 1;
    [out[last - 1], out[last]] = [out[last], out[last - 1]];
    if (lastRounds === "central" && playerCount % 2 === 0) {
      // The highest number (an even field; an odd field's is the bye) keeps
      // alternating in the round brought forward.
      out[last - 1] = out[last - 1].map((p) => (p.home === playerCount || p.away === playerCount ? turned(p) : p));
    }
  }
  if (options.swapHomeAway) out = out.map((r) => r.map(turned));
  return out.map((pairings, i) => ({ roundNumber: i + 1, pairings }));
}

/** The Berger table over `cycles` cycles (C.05; or the mirrored return leg). */
function bergerSchedule(playerCount: number, cycles: number, returnLeg: RoundRobinReturnLeg): RoundRobinRound[] {

  // If odd, add a virtual bye player (the highest number, mapped to 0 below)
  const isOdd = playerCount % 2 !== 0;
  const n = isOdd ? playerCount + 1 : playerCount;
  const totalRounds = n - 1;
  const half = n / 2;
  /** Position p (any integer) reduced to 1..n-1. */
  const wrap = (p: number) => ((((p - 1) % (n - 1)) + (n - 1)) % (n - 1)) + 1;
  const bye = (p: number) => (isOdd && p === n ? 0 : p);

  const baseRounds: RoundRobinRound[] = [];

  for (let roundIdx = 0; roundIdx < totalRounds; roundIdx++) {
    const a = wrap(1 + roundIdx * half);
    const pairings: RoundRobinPairing[] = [];

    // Board 1: the highest number alternates colours, Black in odd rounds.
    pairings.push(
      roundIdx % 2 === 0
        ? { home: a, away: bye(n) }
        : { home: bye(n), away: a }
    );

    // Boards 2..n/2: a + k (White) against a - k, around the circle 1..n-1.
    for (let k = 1; k < half; k++) {
      pairings.push({ home: wrap(a + k), away: wrap(a - k) });
    }

    baseRounds.push({ roundNumber: roundIdx + 1, pairings });
  }

  // Single cycle — return as-is
  if (cycles === 1) {
    return baseRounds;
  }

  if (returnLeg === "mirrored") {
    // Two cycles: the first leg as it is, then its rounds in reverse order
    // with home and away reversed (the caller checked cycles === 2).
    const back = [...baseRounds].reverse().map((round) => round.pairings.map(turned));
    return [
      ...baseRounds.map((round) => ({ roundNumber: round.roundNumber, pairings: round.pairings.map((p) => ({ ...p })) })),
      ...back.map((pairings, idx) => ({ roundNumber: totalRounds + idx + 1, pairings })),
    ];
  }

  // Multi-cycle: FIDE C.05 (Annex 1) recommends for a double round robin to
  // reverse the order of the last two rounds of the first cycle — otherwise
  // the last round of cycle 1 and the (colour-mirrored) first round of cycle 2
  // hand half of an even field three games in a row with the same colour.
  // Every cycle repeats the Berger order, mirrored in even cycles; the same
  // reversal is applied to every cycle but the last (decision D8: a triple /
  // quadruple round robin has the same problem at each cycle boundary, and
  // the same remedy removes it). Four players are the exception — a cycle of
  // three rounds cannot be reversed at both ends — there the odd cycles are
  // reversed (the last one too) and the mirrored ones keep their order.
  // Checked exhaustively for 3..30 players and 1..4 cycles: nobody gets the
  // same colour three times in a row. Single and double round robins are
  // unchanged.
  const reverseTail = (cycle: number, mirror: boolean): boolean => {
    if (cycles === 1) return false;
    if (playerCount === 4) return !mirror;
    return cycle < cycles;
  };
  const allRounds: RoundRobinRound[] = [];
  for (let cycle = 1; cycle <= cycles; cycle++) {
    const offset = (cycle - 1) * totalRounds;
    const mirror = cycle % 2 === 0; // Even cycles get mirrored colors
    const order = baseRounds.map((round) =>
      round.pairings.map((p) => (mirror ? { home: p.away, away: p.home } : { home: p.home, away: p.away })),
    );
    if (reverseTail(cycle, mirror) && order.length >= 2) {
      const last = order.length - 1;
      [order[last - 1], order[last]] = [order[last], order[last - 1]];
    }
    order.forEach((pairings, idx) => allRounds.push({ roundNumber: offset + idx + 1, pairings }));
  }

  return allRounds;
}

/**
 * Calculate round count for a Scheveningen tournament.
 * Each player in the smaller group plays every player in the larger group.
 * Rounds = max(groupA, groupB) per cycle.
 */
export function getScheveningenRoundCount(
  groupACount: number,
  groupBCount: number,
  cycles: number = 1
): number {
  if (groupACount < 1 || groupBCount < 1) {
    throw new Error("Each group must have at least 1 player");
  }
  if (cycles < 1 || cycles > 4 || !Number.isInteger(cycles)) {
    throw new Error("Cycles must be an integer between 1 and 4");
  }
  return Math.max(groupACount, groupBCount) * cycles;
}

/**
 * Generate a Scheveningen schedule where Group A plays Group B.
 *
 * Positions 1..groupACount = Group A, positions groupACount+1..groupACount+groupBCount = Group B.
 * Fix Group A, rotate Group B each round.
 *
 * @param groupACount - Number of players in Group A (>=1)
 * @param groupBCount - Number of players in Group B (>=1)
 * @param cycles - Number of full cycles (1-4, default 1). Even cycles mirror colors.
 */
export function generateScheveningenSchedule(
  groupACount: number,
  groupBCount: number,
  cycles: number = 1
): RoundRobinRound[] {
  if (groupACount < 1 || groupBCount < 1) {
    throw new Error("Each group must have at least 1 player");
  }
  if (cycles < 1 || cycles > 4 || !Number.isInteger(cycles)) {
    throw new Error("Cycles must be an integer between 1 and 4");
  }

  const a = groupACount;
  const b = groupBCount;
  const totalRounds = Math.max(a, b);
  const gamesPerRound = Math.min(a, b);

  const baseRounds: RoundRobinRound[] = [];

  for (let roundIdx = 0; roundIdx < totalRounds; roundIdx++) {
    const pairings: RoundRobinPairing[] = [];
    const isOddRound = roundIdx % 2 === 0; // 0-indexed, so round 1 = index 0 = odd round

    // Fix the smaller group, rotate through the larger one — the rotation
    // must run over the LARGER group (period max(a,b) = totalRounds) so that
    // every cross-group pair occurs exactly once. Rotating the smaller group
    // repeats matchups after min(a,b) rounds and leaves the larger group's
    // tail players without any games.
    for (let i = 0; i < gamesPerRound; i++) {
      // Group A positions: 1..a, Group B positions: a+1..a+b
      const aPos = a <= b ? i + 1 : ((i + roundIdx) % a) + 1;
      const bPos = a <= b ? a + 1 + ((i + roundIdx) % b) : a + 1 + i;

      if (isOddRound) {
        // Odd rounds: A is home (White)
        pairings.push({ home: aPos, away: bPos });
      } else {
        // Even rounds: B is home (White)
        pairings.push({ home: bPos, away: aPos });
      }
    }

    baseRounds.push({ roundNumber: roundIdx + 1, pairings });
  }

  if (cycles === 1) {
    return baseRounds;
  }

  // Multi-cycle: mirror colors in even cycles
  const allRounds: RoundRobinRound[] = [...baseRounds];

  for (let cycle = 2; cycle <= cycles; cycle++) {
    const offset = (cycle - 1) * totalRounds;
    const mirror = cycle % 2 === 0;

    for (const baseRound of baseRounds) {
      const pairings: RoundRobinPairing[] = baseRound.pairings.map((p) =>
        mirror
          ? { home: p.away, away: p.home }
          : { home: p.home, away: p.away }
      );
      allRounds.push({
        roundNumber: baseRound.roundNumber + offset,
        pairings,
      });
    }
  }

  return allRounds;
}

/**
 * Calculate round count for a simultaneous tournament.
 * Trivially 1 round per cycle.
 */
export function getSimulRoundCount(cycles: number = 1): number {
  if (cycles < 1 || cycles > 4 || !Number.isInteger(cycles)) {
    throw new Error("Cycles must be an integer between 1 and 4");
  }
  return cycles;
}

/**
 * Generate a simultaneous exhibition schedule.
 * Host (position 1) plays White against all opponents in a single round.
 *
 * @param opponentCount - Number of opponents (>=1). Total players = opponentCount + 1.
 * @param cycles - Number of full cycles (1-4, default 1). Even cycles mirror colors.
 */
export function generateSimulSchedule(
  opponentCount: number,
  cycles: number = 1
): RoundRobinRound[] {
  if (opponentCount < 1) {
    throw new Error("Simultaneous requires at least 1 opponent");
  }
  if (cycles < 1 || cycles > 4 || !Number.isInteger(cycles)) {
    throw new Error("Cycles must be an integer between 1 and 4");
  }

  const hostPos = 1;
  const basePairings: RoundRobinPairing[] = [];

  for (let i = 0; i < opponentCount; i++) {
    basePairings.push({ home: hostPos, away: i + 2 });
  }

  const baseRounds: RoundRobinRound[] = [
    { roundNumber: 1, pairings: basePairings },
  ];

  if (cycles === 1) {
    return baseRounds;
  }

  const allRounds: RoundRobinRound[] = [...baseRounds];

  for (let cycle = 2; cycle <= cycles; cycle++) {
    const mirror = cycle % 2 === 0;

    const pairings: RoundRobinPairing[] = basePairings.map((p) =>
      mirror
        ? { home: p.away, away: p.home }
        : { home: p.home, away: p.away }
    );
    allRounds.push({ roundNumber: cycle, pairings });
  }

  return allRounds;
}

/**
 * Calculate the number of rounds for a round-robin tournament.
 * Even: n-1, Odd: n (bye player is added). Multiply by cycles.
 */
export function getRoundRobinRoundCount(
  playerCount: number,
  cycles: number = 1
): number {
  if (cycles < 1 || cycles > 4 || !Number.isInteger(cycles)) {
    throw new Error("Cycles must be an integer between 1 and 4");
  }
  const singleCycle =
    playerCount % 2 === 0 ? playerCount - 1 : playerCount;
  return cycles * singleCycle;
}
