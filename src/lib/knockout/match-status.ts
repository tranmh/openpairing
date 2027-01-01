import { roundPoints, weightOf } from "@/lib/match-format/sections";

/**
 * A multi-game KO match is "decided" when one side's lead exceeds the
 * games remaining — so the trailing side cannot catch up even by winning
 * every remaining game. For a 5-game match: 3-0 after 3 games is decided
 * (lead 3 > 2 remaining); 2.5-0.5 after 3 is not decided (lead 2 == 2
 * remaining, trailer can still tie 2.5-2.5 by winning the last two).
 *
 * Games of sections with a weight (docs/plans/match-formats.md): the lead is
 * held against the weighted points still to win, not the number of games.
 *
 * Used by the round-completion logic to mark a KO round COMPLETED once
 * every match is mathematically resolved, even when some games are still
 * NOT_PLAYED — the remaining games can be skipped because they cannot
 * change the outcome.
 *
 * Per-PLAYER aggregation is mandatory because multi-game KO matches
 * alternate colors per game (game 1 white plays game 2 as black, etc.).
 * Per-color aggregation would attribute every "white wins" result to the
 * same side regardless of who was actually white that game — wrong.
 *
 * Anchor: each match is anchored on (playerAId, playerBId) = the white
 * and black players of game 1 (smallest koMatchNumber). For each
 * subsequent game, detect whether playerA is white (whitePlayerId ===
 * playerAId) and accumulate the white-side or black-side score onto the
 * correct player.
 */
export type MatchStatus =
  | {
      status: "decided";
      winnerId: string;
      loserId: string;
      playerAId: string;
      playerBId: string | null;
      playerAScore: number;
      playerBScore: number;
    }
  | {
      status: "tied";
      playerAId: string;
      playerBId: string;
      playerAScore: number;
      playerBScore: number;
    }
  | {
      status: "ongoing";
      playerAId: string;
      playerBId: string | null;
      playerAScore: number;
      playerBScore: number;
    };

/**
 * Round-completion summary for a KO round.
 *
 * `isCompleted` is true once every bracket slot is settled — either decided
 * (one side mathematically clinched) or tied (all games played, equal score).
 * Slots that are still ongoing keep the round IN_PROGRESS even if some
 * pairings have results.
 */
export interface KoRoundStatusSummary {
  isCompleted: boolean;
  hasAnyResult: boolean;
}

interface SlotPairingInput {
  result: string;
  koBracketSlot: number | null;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  koMatchNumber: number | null;
  gameWeight?: number | null;
}

/**
 * Group pairings by koBracketSlot (or boardNumber as a fallback for legacy
 * rows) and classify each multi-game match. Pure: no DB calls; the caller
 * passes the post-update pairings.
 */
export function summarizeKoRoundStatus(
  pairings: readonly SlotPairingInput[],
  gamesPerMatch: number,
  options: { playAll?: boolean } = {},
): KoRoundStatusSummary {
  if (pairings.length === 0) {
    return { isCompleted: false, hasAnyResult: false };
  }

  const slotMap = new Map<number, SlotPairingInput[]>();
  for (const p of pairings) {
    const slot = p.koBracketSlot ?? p.boardNumber;
    if (!slotMap.has(slot)) slotMap.set(slot, []);
    slotMap.get(slot)!.push(p);
  }

  let isCompleted = true;
  for (const slotPairings of slotMap.values()) {
    const status = classifyMatch(
      slotPairings.map((p) => ({
        result: p.result,
        whitePlayerId: p.whitePlayerId,
        blackPlayerId: p.blackPlayerId,
        koMatchNumber: p.koMatchNumber,
        gameWeight: p.gameWeight,
      })),
      gamesPerMatch,
      options,
    );
    if (status.status === "ongoing") {
      isCompleted = false;
      break;
    }
  }

  const hasAnyResult = pairings.some((p) => p.result !== "NOT_PLAYED");
  return { isCompleted, hasAnyResult };
}

interface ClassifyInput {
  result: string;
  whitePlayerId: string;
  blackPlayerId: string | null;
  koMatchNumber: number | null;
  /** The factor of the game's section; absent = 1. */
  gameWeight?: number | null;
}

/** The weighted points still to win: the open games, and games of the match without a row (1 each). */
function pointsLeft(games: readonly ClassifyInput[], gamesPerMatch: number, gamesPlayed: number): number {
  if (games.every((g) => weightOf(g) === 1)) return Math.max(0, gamesPerMatch - gamesPlayed);
  const open = games.filter((g) => g.result === "NOT_PLAYED").reduce((sum, g) => sum + weightOf(g), 0);
  return roundPoints(open + Math.max(0, gamesPerMatch - games.length));
}

/** `playAll`: the match goes on until its last regular game, even once it is decided. */
export function classifyMatch(
  slotPairings: ClassifyInput[],
  gamesPerMatch: number,
  { playAll = false }: { playAll?: boolean } = {},
): MatchStatus {
  // Anchor on game 1 (smallest koMatchNumber). Pairings may arrive
  // out of order from the DB and legacy rows may have null koMatchNumber;
  // treat null as "1" so the existing array order is preserved as the
  // anchoring fallback.
  const sorted = [...slotPairings].sort(
    (a, b) => (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1),
  );
  const anchor = sorted[0];
  const playerAId = anchor.whitePlayerId;
  const playerBId = anchor.blackPlayerId;

  // Bye case: only one "player" in the slot. Player A advances; no need
  // to score. The historical result for a bye is "BYE" but we treat any
  // null-blackPlayer slot as decided regardless of result.
  if (playerBId === null) {
    return {
      status: "decided",
      winnerId: playerAId,
      loserId: "",
      playerAId,
      playerBId: null,
      playerAScore: anchor.result === "ZERO_POINT_BYE" ? 0 : anchor.result === "HALF_POINT_BYE" ? 0.5 : 1,
      playerBScore: 0,
    };
  }

  let playerAScore = 0;
  let playerBScore = 0;
  let gamesPlayed = 0;

  for (const p of sorted) {
    const r = p.result;
    if (r === "NOT_PLAYED") continue;
    gamesPlayed++;

    let whiteAdd = 0;
    let blackAdd = 0;
    switch (r) {
      case "WHITE_WIN":
      case "WHITE_WIN_FORFEIT":
      case "BYE":
        whiteAdd = 1;
        break;
      case "BLACK_WIN":
      case "BLACK_WIN_FORFEIT":
        blackAdd = 1;
        break;
      case "DRAW":
      case "DRAW_FORFEIT":
        whiteAdd = 0.5;
        blackAdd = 0.5;
        break;
      case "HALF_POINT_BYE":
        whiteAdd = 0.5;
        break;
      case "ZERO_POINT_BYE":
      case "DOUBLE_FORFEIT":
      default:
        break;
    }

    const aIsWhite = p.whitePlayerId === playerAId;
    playerAScore = roundPoints(playerAScore + (aIsWhite ? whiteAdd : blackAdd) * weightOf(p));
    playerBScore = roundPoints(playerBScore + (aIsWhite ? blackAdd : whiteAdd) * weightOf(p));
  }

  const remaining = pointsLeft(sorted, gamesPerMatch, gamesPlayed);

  if (playAll && remaining > 0) {
    return { status: "ongoing", playerAId, playerBId, playerAScore, playerBScore };
  }
  if (roundPoints(playerAScore - playerBScore) > remaining) {
    return {
      status: "decided",
      winnerId: playerAId,
      loserId: playerBId,
      playerAId,
      playerBId,
      playerAScore,
      playerBScore,
    };
  }
  if (roundPoints(playerBScore - playerAScore) > remaining) {
    return {
      status: "decided",
      winnerId: playerBId,
      loserId: playerAId,
      playerAId,
      playerBId,
      playerAScore,
      playerBScore,
    };
  }
  if (remaining === 0 && playerAScore === playerBScore) {
    return {
      status: "tied",
      playerAId,
      playerBId,
      playerAScore,
      playerBScore,
    };
  }
  return {
    status: "ongoing",
    playerAId,
    playerBId,
    playerAScore,
    playerBScore,
  };
}
