import { stringify } from "@echecs/trf";
import type { ResultCode, RoundResult, Tournament } from "@echecs/trf";
import type { PairingControls, PairingInput, PairingPlayer, PastGame } from "./types";
import { bakuAcceleratedRounds, bakuFullPointRounds, bakuGroupAEnd } from "./acceleration";

/**
 * Build a map from player database ID to TRF pairing number (1-based).
 */
export function buildIdMap(players: PairingPlayer[]): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < players.length; i++) {
    map.set(players[i].id, i + 1);
  }
  return map;
}

/**
 * Build a reverse map from TRF pairing number to player database ID.
 */
export function buildReverseIdMap(players: PairingPlayer[]): Map<number, string> {
  const map = new Map<number, string>();
  for (let i = 0; i < players.length; i++) {
    map.set(i + 1, players[i].id);
  }
  return map;
}

/**
 * Score of one side of a past game. Black uses the explicit blackScore when
 * present — DOUBLE_FORFEIT / NOT_PLAYED are not zero-sum, both players get 0.
 */
function playerScore(game: PastGame, isWhite: boolean): number {
  return isWhite ? game.result : game.blackScore ?? 1 - game.result;
}

/**
 * Map a numeric score to a TRF result code for a played game.
 */
function scoreToPlayedResult(score: number): ResultCode {
  if (score >= 1) return "1";
  if (score > 0) return "=";
  return "0";
}

/**
 * Map a numeric score to a TRF result code for a bye.
 *
 * A full-point bye stays `+` (not TRF16 `U` / `F`): the engine input cannot
 * tell a pairing-allocated bye from a requested full-point bye, and both must
 * bar the player from a further pairing-allocated bye (C.04.1 Art. 4: no
 * further pairing-allocated bye after scoring a win's points in one round
 * without playing). bbpPairings marks `+` / `U` "participated in pairing" and
 * bars the player after them under both its rule sets, `F` only under the
 * 2025 rules (src/swisssystems/common.h, `eligibleForBye` /
 * `eligibleForByePre2025Rules`). TRF16 allows `U` at most once per round.
 * The FIDE export file (`export/trf-export.ts`) writes `U` / `F`.
 */
function scoreToByeResult(score: number): ResultCode {
  if (score >= 1) return "+";
  if (score > 0) return "H";
  return "-";
}

/**
 * One player's TRF round entry from the round's games (shared by the
 * individual and the team writer).
 *
 * A game that was not played over the board (`PastGame.unplayed`) is written
 * with the TRF16 codes for "the scheduled game was not played": `+` for the
 * side that scored the point, `-` for the other (both `-` for a double
 * forfeit), with the opponent and the scheduled colour, which TRF16 keeps.
 * Both engines then follow FIDE C.04.2 Art. 3.4 / 3.5: no colour, and the two
 * may be paired again; the forfeit winner gets no pairing-allocated bye
 * (C.04.1 Art. 4). TRF16 has no code for an unplayed draw, so "½–½ without
 * play" is written as a half-point bye (`0000 - H`): ½ point, no colour, no
 * meeting — what the rule says it is for the pairing.
 */
function roundEntry(
  round: readonly PastGame[],
  roundNumber: number,
  playerId: string,
  idMap: Map<string, number>,
): RoundResult {
  const game = round.find((g) => g.white === playerId || g.black === playerId);
  if (!game) {
    // Player was not in this round (excluded or joined late)
    return { round: roundNumber, opponentId: null, color: "-", result: "Z" };
  }
  const isWhite = game.white === playerId;
  const score = playerScore(game, isWhite);
  // Bye: black is empty string
  if (!game.black) {
    return { round: roundNumber, opponentId: null, color: "-", result: scoreToByeResult(score) };
  }
  if (game.unplayed && score > 0 && score < 1) {
    return { round: roundNumber, opponentId: null, color: "-", result: "H" };
  }
  const opponentId = isWhite ? game.black : game.white;
  return {
    round: roundNumber,
    opponentId: idMap.get(opponentId) ?? null,
    color: isWhite ? "w" : "b",
    result: game.unplayed ? (score >= 1 ? "+" : "-") : scoreToPlayedResult(score),
  };
}

/**
 * Engine dialect for the emitted TRF.
 *
 * - `"bbp"` (default): plain TRF26 as consumed by bbpPairings — acceleration
 *   via the `250` code, initial color via `152`. Byte-identical to this
 *   writer's historical output.
 * - `"javafo"`: JaVaFo ignores the TRF26 `250`/`152` codes (verified
 *   empirically 2026-07-29, javafo.jar v2.2 build 3222); its own TRFx
 *   extension lines are appended after the TRF26 body:
 *   - `XXA <player> <pts round 1> … <pts round R>` — per-player fictitious
 *     game-points history (the AUM mandates the full per-round history), one
 *     line per accelerated player, derived from the same acceleration
 *     definition the `250` code encodes;
 *   - `XXC white1|black1` — initial color of the first player. ALWAYS
 *     emitted: without it JaVaFo chooses the round-1 color BY LOT (verified:
 *     identical input files produce randomly flipped colors across runs).
 *   The TRF26 codes stay in the file — JaVaFo parses past them cleanly and
 *   the JaVaFo checker accepts the combined file. The bbp CHECKER does NOT:
 *   it errors when `XXA` coexists with `250` ("more acceleration entries
 *   than the total number of rounds"), so never hand a javafo-dialect TRF
 *   to bbpPairings.
 */
export type TrfDialect = "bbp" | "javafo";

export interface TrfWriterOptions {
  /** Target engine dialect — see {@link TrfDialect}. Default `"bbp"`. */
  dialect?: TrfDialect;
}

/**
 * Build JaVaFo `XXA` fictitious-points lines from the tournament's
 * acceleration definition (the same data the TRF26 `250` code encodes).
 * Full per-round history per the AUM: accelerated rounds carry the virtual
 * game points, trailing rounds carry 0.0.
 */
function xxaLines(tournament: Tournament): string[] {
  const accel = tournament.acceleratedRounds ?? [];
  if (accel.length === 0) return [];
  const rounds = tournament.rounds;
  const perPlayer = new Map<number, number[]>();
  for (const entry of accel) {
    for (let p = entry.firstPlayerId; p <= entry.lastPlayerId; p++) {
      const history = perPlayer.get(p) ?? new Array<number>(rounds).fill(0);
      for (let r = entry.firstRound; r <= Math.min(entry.lastRound, rounds); r++) {
        history[r - 1] += entry.gamePoints;
      }
      perPlayer.set(p, history);
    }
  }
  return [...perPlayer.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(
      ([p, history]) =>
        "XXA " +
        String(p).padStart(4) +
        history.map((v) => " " + v.toFixed(1).padStart(4)).join("")
    );
}

/**
 * Append the JaVaFo TRFx extension lines (XXA acceleration history, XXC
 * initial color) to a stringified TRF26 body — see {@link TrfDialect}.
 */
function appendJavafoExtensions(trf: string, tournament: Tournament): string {
  const lines = xxaLines(tournament);
  lines.push(`XXC ${tournament.initialColour === "B" ? "black1" : "white1"}`);
  return trf.trimEnd() + "\n" + lines.join("\n") + "\n";
}

/**
 * Convert PairingInput to a TRF string for a Swiss pairing engine.
 * @param input - Players and game history
 * @param targetRound - The round number to generate pairings for
 * @param options - Engine dialect (default bbpPairings — see TrfDialect)
 */
export function pairingInputToTrf(
  input: PairingInput,
  targetRound: number,
  options?: TrfWriterOptions
): string {
  const idMap = buildIdMap(input.players);

  const players = input.players.map((p, i) => {
    const pairingNumber = i + 1;

    // Build results for each completed round
    const results = input.gameHistory.map((round, roundIdx) =>
      roundEntry(round, roundIdx + 1, p.id, idMap)
    );

    // Calculate total points
    let points = 0;
    for (const round of input.gameHistory) {
      const game = round.find(
        (g) => g.white === p.id || g.black === p.id
      );
      if (game) {
        const isWhite = game.white === p.id;
        points += playerScore(game, isWhite);
      }
    }

    // Withdrawn players get a "Z" (zero-point bye / absent) result for the target round
    // This tells bbpPairings to skip them when generating pairings
    if (p.withdrawn) {
      results.push({
        round: targetRound,
        opponentId: null,
        color: "-" as const,
        result: "Z" as ResultCode,
      });
    }

    return {
      pairingNumber,
      name: `Player ${pairingNumber}`,
      rating: p.rating,
      points,
      rank: pairingNumber,
      results,
    };
  });

  const tournament: Tournament = {
    name: "Tournament",
    players,
    // XXR must never be below the round being paired, or the engines reject
    // the TRF; totalRounds governs when FIDE last-round rules kick in.
    rounds: Math.max(input.controls?.totalRounds ?? targetRound, targetRound),
    version: "TRF26",
    // bbpPairings requires initialColour — default to "W" when not specified
    initialColour: "W",
  };

  if (input.controls) {
    applyControls(tournament, input.controls, idMap, targetRound, input.players.length, input);
  }

  if (input.scoreHistory) {
    tournament.acceleratedRounds = scoreGroupEntries(input, input.scoreHistory, targetRound);
  }

  const trf = stringify(tournament);
  return options?.dialect === "javafo"
    ? appendJavafoExtensions(trf, tournament)
    : trf;
}

/**
 * Virtual points (TRF code 250) that put every player into the score group of
 * their table points (`PairingInput.scoreHistory`). The engines only compare
 * scores, so the distinct table scores become half-point steps in their order
 * (any points scheme fits the one-decimal field); the virtual points are the
 * distance from the 1 / ½ / 0 score to that step, shifted to be ≥ 0. Every
 * round is written, the paired ones too: the engines read the floats of
 * earlier rounds from the scores those were paired with.
 */
function scoreGroupEntries(
  input: PairingInput,
  scoreHistory: readonly ReadonlyMap<string, number>[],
  targetRound: number,
): NonNullable<Tournament["acceleratedRounds"]> {
  const entries: NonNullable<Tournament["acceleratedRounds"]> = [];
  const engineScore = new Map<string, number>(input.players.map((p) => [p.id, 0]));
  for (let round = 1; round <= targetRound; round++) {
    const table = scoreHistory[round - 1];
    if (table && round > 1) {
      const scores = input.players.map((p) => table.get(p.id) ?? 0);
      const steps = new Map([...new Set(scores)].sort((a, b) => a - b).map((s, i) => [s, i / 2]));
      const distance = input.players.map((p, i) => steps.get(scores[i])! - engineScore.get(p.id)!);
      const lowest = Math.min(0, ...distance);
      for (let i = 0; i < distance.length; ) {
        let last = i;
        while (last + 1 < distance.length && distance[last + 1] === distance[i]) last++;
        const gamePoints = distance[i] - lowest;
        if (gamePoints > 0) {
          entries.push({ firstPlayerId: i + 1, lastPlayerId: last + 1, firstRound: round, lastRound: round, gamePoints, matchPoints: 0 });
        }
        i = last + 1;
      }
    }
    for (const game of input.gameHistory[round - 1] ?? []) {
      engineScore.set(game.white, (engineScore.get(game.white) ?? 0) + playerScore(game, true));
      if (game.black) engineScore.set(game.black, (engineScore.get(game.black) ?? 0) + playerScore(game, false));
    }
  }
  return entries;
}

/**
 * Convert team pairing input to a TRF string for bbpPairings.
 * Uses custom cumulative scores instead of accumulating from per-round results.
 *
 * @param input - Teams (as virtual players) and game history
 * @param targetRound - The round number to generate pairings for
 * @param cumulativeScores - Map of team ID to total points (for score group placement)
 * @param options - Engine dialect (default bbpPairings — see TrfDialect)
 */
export function teamPairingInputToTrf(
  input: PairingInput,
  targetRound: number,
  cumulativeScores: Map<string, number>,
  options?: TrfWriterOptions
): string {
  const idMap = buildIdMap(input.players);

  const players = input.players.map((p, i) => {
    const pairingNumber = i + 1;

    const results = input.gameHistory.map((round, roundIdx) =>
      roundEntry(round, roundIdx + 1, p.id, idMap)
    );

    // Withdrawn/ineligible teams get a "Z" (absent) result for the target round
    if (p.withdrawn) {
      results.push({
        round: targetRound,
        opponentId: null,
        color: "-" as const,
        result: "Z" as ResultCode,
      });
    }

    // Use injected cumulative score instead of calculating from results
    const points = cumulativeScores.get(p.id) ?? 0;

    return {
      pairingNumber,
      name: `Team ${pairingNumber}`,
      rating: p.rating,
      points,
      rank: pairingNumber,
      results,
    };
  });

  const tournament: Tournament = {
    name: "Tournament",
    players,
    // XXR must never be below the round being paired, or the engines reject
    // the TRF; totalRounds governs when FIDE last-round rules kick in.
    rounds: Math.max(input.controls?.totalRounds ?? targetRound, targetRound),
    version: "TRF26",
    // bbpPairings requires initialColour — default to "W" when not specified
    initialColour: input.controls?.initialColor ?? "W",
  };

  const trf = stringify(tournament);
  return options?.dialect === "javafo"
    ? appendJavafoExtensions(trf, tournament)
    : trf;
}

/**
 * Apply pairing controls to the TRF Tournament object.
 * Converts domain-level controls (player IDs, acceleration type)
 * to TRF-2026 fields (pairing numbers, AcceleratedRound entries).
 */
function applyControls(
  tournament: Tournament,
  controls: PairingControls,
  idMap: Map<string, number>,
  targetRound: number,
  playerCount: number,
  input?: PairingInput
): void {
  // Initial color (TRF code 152)
  if (controls.initialColor) {
    tournament.initialColour = controls.initialColor;
  }

  // Baku acceleration (TRF code 250), FIDE C.04.7 (acceleration.ts): GA =
  // pairing numbers 1..k fixed by round 1; 1 virtual point in the first half
  // (rounded up) of the accelerated rounds ⌈R/2⌉, ½ in the rest. Every round
  // is written, the rounds already paired included, so the engines see the
  // pairing scores those rounds were paired with (float history; JaVaFo's
  // XXA wants the full record).
  if (controls.accelerationType === "BAKU") {
    const totalRounds = controls.totalRounds ?? targetRound;
    const groupAEnd = input
      ? bakuGroupAEnd(input.players, input.gameHistory, controls.roundOneParticipantIds)
      : Math.min(playerCount, 2 * Math.ceil(playerCount / 4));
    const fullRounds = bakuFullPointRounds(totalRounds);
    const accelRounds = bakuAcceleratedRounds(totalRounds);
    if (groupAEnd > 0 && accelRounds > 0) {
      tournament.acceleratedRounds = [
        {
          firstPlayerId: 1,
          lastPlayerId: groupAEnd,
          firstRound: 1,
          lastRound: fullRounds,
          gamePoints: 1,
          matchPoints: 0,
        },
      ];
      if (accelRounds > fullRounds) {
        tournament.acceleratedRounds.push({
          firstPlayerId: 1,
          lastPlayerId: groupAEnd,
          firstRound: fullRounds + 1,
          lastRound: accelRounds,
          gamePoints: 0.5,
          matchPoints: 0,
        });
      }
    }
  }

  // Standard (classical/Haley) acceleration (TRF code 250):
  // top half gets +1 virtual game point in rounds 1–2.
  if (controls.accelerationType === "STANDARD") {
    const topHalf = Math.floor(playerCount / 2);
    if (topHalf > 0) {
      tournament.acceleratedRounds = [
        {
          firstPlayerId: 1,
          lastPlayerId: topHalf,
          firstRound: 1,
          lastRound: 2,
          gamePoints: 1,
          matchPoints: 0,
        },
      ];
    }
  }

  // Prohibited pairings (TRF code 260)
  const prohibited: NonNullable<Tournament["prohibitedPairings"]> = [];

  if (controls.forbiddenPairs) {
    // Build set of withdrawn player IDs to skip unnecessary constraints
    const withdrawnIds = new Set(
      (input?.players ?? []).filter((p) => p.withdrawn).map((p) => p.id)
    );
    for (const [id1, id2] of controls.forbiddenPairs) {
      // Skip constraint if either player is withdrawn (they won't be paired anyway)
      if (withdrawnIds.has(id1) || withdrawnIds.has(id2)) continue;
      const p1 = idMap.get(id1);
      const p2 = idMap.get(id2);
      if (p1 != null && p2 != null) {
        prohibited.push({
          firstRound: 1,
          lastRound: targetRound,
          playerIds: [p1, p2],
        });
      }
    }
  }

  if (controls.clubGroups) {
    // Per-round semantics: bbpPairings is invoked once per round, so a
    // constraint bound to (targetRound, targetRound) applies only to the
    // round being generated. This lets Vereinsschutz be relaxed in later
    // rounds (or for high scorers) without retroactively touching past
    // pairings. Released players are already filtered out of clubGroups
    // by buildPairingControls — we filter again here as a defense in
    // depth in case the caller built the groups without thresholds.
    const released = controls.releasedPlayerIds;
    for (const group of controls.clubGroups) {
      const remaining = released
        ? group.filter((id) => !released.has(id))
        : group;
      const trfIds = remaining
        .map((id) => idMap.get(id))
        .filter((n): n is number => n != null);
      if (trfIds.length >= 2) {
        prohibited.push({
          firstRound: targetRound,
          lastRound: targetRound,
          playerIds: trfIds,
        });
      }
    }
  }

  if (prohibited.length > 0) {
    tournament.prohibitedPairings = prohibited;
  }
}
