// FIDE Dutch (C.04.3) absolute-rule checker for a *single* round of pairings.
// Used by the bbp-vs-JaVaFo comparison test to attribute mismatches: when both
// outputs disagree, we run each through this checker. The output that violates
// an absolute rule is the wrong one. If both pass, the divergence is a soft-
// criterion choice (color preference, score-group jump heuristic, transposition
// order) — we report that as "soft divergence" and surface the seed for manual
// review.
//
// References:
//   - C.04.3 — absolute and quality criteria
//     https://handbook.fide.com/chapter/C0403
//   - C.04.1 — basic rules; A1/A2 absolute criteria
//     https://handbook.fide.com/chapter/C0401
//
// We intentionally check only the **absolute** criteria (A.) plus the strongest
// quality criteria (B.1 PAB-once, B.2/3 color absolute limits). Soft criteria
// (B.4 transposition minimization, B.6 floater minimization) are not enforced
// because attributing a fault there requires re-running the algorithm — which
// is exactly what we're trying to validate. So we draw the line at "is this
// pairing legal?" not "is this pairing the chosen-by-spec one?".

import type { PairingPlayer, PastGame, PairingOutput } from "../types";

export type ViolationCode =
  | "REMATCH" // A.1: two players cannot be paired more than once
  | "DOUBLE_PAB" // B.1: a player can receive at most one pairing-allocated bye
  | "BYE_WHILE_HAS_OPPONENT_OPTION" // structural: bye assigned but odd-player-out had legal opponents
  | "COLOR_DIFF_GT_2" // C.04.3 absolute: |W-B| difference must not exceed 2 after pairing
  | "THREE_SAME_COLORS" // C.04.3 absolute: a player must not get same color 3 times in a row
  | "PLAYER_PAIRED_TWICE" // structural: player appears in two pairings (also caught earlier)
  | "PLAYER_MISSING" // structural: player not in any pairing or bye
  | "WITHDRAWN_PAIRED" // structural: a withdrawn player was given an opponent
  ;

export interface RuleViolation {
  code: ViolationCode;
  detail: string;
  players: string[]; // affected player ids
}

export function checkPairingsAbsolute(
  output: PairingOutput,
  players: PairingPlayer[],
  gameHistory: PastGame[][]
): RuleViolation[] {
  const violations: RuleViolation[] = [];

  const idToPlayer = new Map(players.map((p) => [p.id, p]));

  // Build per-player color and bye history
  const playedOpponents = new Map<string, Set<string>>();
  const byeHistory = new Map<string, number>(); // count of pairing-allocated byes received
  const colorHistory = new Map<string, ("W" | "B" | null)[]>(); // null = bye / unplayed

  for (const p of players) {
    playedOpponents.set(p.id, new Set());
    byeHistory.set(p.id, 0);
    colorHistory.set(p.id, []);
  }
  for (const round of gameHistory) {
    const seen = new Set<string>();
    for (const game of round) {
      seen.add(game.white);
      if (game.black) seen.add(game.black);
      if (!game.black) {
        // bye
        byeHistory.set(game.white, (byeHistory.get(game.white) ?? 0) + 1);
        colorHistory.get(game.white)?.push(null);
      } else {
        playedOpponents.get(game.white)?.add(game.black);
        playedOpponents.get(game.black)?.add(game.white);
        colorHistory.get(game.white)?.push("W");
        colorHistory.get(game.black)?.push("B");
      }
    }
    // Players not seen this round (excluded / withdrawn before this point)
    for (const p of players) {
      if (!seen.has(p.id)) colorHistory.get(p.id)?.push(null);
    }
  }

  const seenThisRound = new Set<string>();

  for (const pairing of output.pairings) {
    const wp = idToPlayer.get(pairing.white);
    const bp = idToPlayer.get(pairing.black);

    if (wp?.withdrawn || bp?.withdrawn) {
      violations.push({
        code: "WITHDRAWN_PAIRED",
        detail: `Withdrawn player paired: ${pairing.white} vs ${pairing.black}`,
        players: [pairing.white, pairing.black],
      });
    }

    if (seenThisRound.has(pairing.white)) {
      violations.push({
        code: "PLAYER_PAIRED_TWICE",
        detail: `Player ${pairing.white} appears twice this round`,
        players: [pairing.white],
      });
    }
    if (seenThisRound.has(pairing.black)) {
      violations.push({
        code: "PLAYER_PAIRED_TWICE",
        detail: `Player ${pairing.black} appears twice this round`,
        players: [pairing.black],
      });
    }
    seenThisRound.add(pairing.white);
    seenThisRound.add(pairing.black);

    // A.1: no rematch
    if (playedOpponents.get(pairing.white)?.has(pairing.black)) {
      violations.push({
        code: "REMATCH",
        detail: `${pairing.white} vs ${pairing.black} already played in a prior round`,
        players: [pairing.white, pairing.black],
      });
    }

    // C.04.3 absolute color rules — applied to the resulting history including
    // this round.
    for (const [pid, newColor] of [
      [pairing.white, "W"] as const,
      [pairing.black, "B"] as const,
    ]) {
      const hist = colorHistory.get(pid) ?? [];
      const newHist = [...hist, newColor];

      // count diff
      const w = newHist.filter((c) => c === "W").length;
      const b = newHist.filter((c) => c === "B").length;
      if (Math.abs(w - b) > 2) {
        violations.push({
          code: "COLOR_DIFF_GT_2",
          detail: `Player ${pid} would have |W-B| = ${Math.abs(w - b)} (W=${w}, B=${b}) after this round`,
          players: [pid],
        });
      }

      // 3-in-a-row
      if (newHist.length >= 3) {
        const last3 = newHist.slice(-3);
        if (last3.every((c) => c === "W") || last3.every((c) => c === "B")) {
          violations.push({
            code: "THREE_SAME_COLORS",
            detail: `Player ${pid} would have 3 consecutive ${newColor} games`,
            players: [pid],
          });
        }
      }
    }
  }

  for (const bye of output.byes) {
    const player = idToPlayer.get(bye.player);
    if (seenThisRound.has(bye.player)) {
      violations.push({
        code: "PLAYER_PAIRED_TWICE",
        detail: `Player ${bye.player} both paired and given a bye`,
        players: [bye.player],
      });
    }
    seenThisRound.add(bye.player);

    // Skip rule checks for withdrawn-stub byes — these come from
    // parsePairingOutput attributing a bye to any pairing-number that's not
    // in a pairing line, not from an engine's bye decision.
    if (player?.withdrawn) continue;

    // B.1: at most one PAB per tournament.
    const priorPabs = byeHistory.get(bye.player) ?? 0;
    if (priorPabs >= 1) {
      violations.push({
        code: "DOUBLE_PAB",
        detail: `Player ${bye.player} already received a PAB in round ${priorPabs}; getting another`,
        players: [bye.player],
      });
    }
  }

  // Coverage: every non-withdrawn player must be in either a pairing or a bye.
  for (const p of players) {
    if (p.withdrawn) continue;
    if (!seenThisRound.has(p.id)) {
      violations.push({
        code: "PLAYER_MISSING",
        detail: `Player ${p.id} is not in any pairing or bye for this round`,
        players: [p.id],
      });
    }
  }

  return violations;
}
