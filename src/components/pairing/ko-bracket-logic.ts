/**
 * Pure decisions of KnockoutView (src/components/CLAUDE.md, `*-logic.ts`):
 * the round-1 slot counts behind the label precedence chain, the matches of
 * one bracket round (BracketTree's input) and the names of a generation's
 * tied matches. Same for KNOCKOUT (single and double elimination, both
 * grand-final modes) and KNOCKOUT_TEAM (a team takes a player's place).
 */
import { classifyMatch } from "@/lib/knockout";
import type { TiedMatchInfo } from "./tied-match-resolver";

/** A round of the bracket, as the page passes it. */
export interface KoRoundInfo {
  id: string;
  roundNumber: number;
  status: string;
  koBracketType?: string | null;
  koRoundIndex?: number | null;
  koTiebreakStage?: string | null;
  chess960Sp?: number | null;
}

/** One game of a bracket round (a team match for KNOCKOUT_TEAM). */
export interface KoPairingData {
  id: string;
  boardNumber: number;
  result: string;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  chess960Sp?: number | null;
  whitePlayer: { id: string; name: string; startingRank: number } | null;
  blackPlayer: { id: string; name: string; startingRank: number } | null;
  /** Matched broadcast game (live badge in the bracket). */
  broadcastGame?: { id: string; status: string } | null;
  /** The online game (online play): a started one locks the match in the editor. */
  onlineGame?: { status: string } | null;
}

/** The games of one round, as the page passes them. */
export interface KoRoundPairings {
  roundId: string;
  pairings: KoPairingData[];
}

/**
 * Round 1's slots: a match slot has a game with a black player, a bye slot
 * only null-blacks; rows without a slot are not counted. Source 2 of the
 * label precedence chain (`resolveKoTotalRounds`).
 */
export function countRoundOneSlots(r1Pairings: readonly KoPairingData[]): { matchSlots: number; byeSlots: number } {
  let r1MatchSlots = 0;
  let r1ByeSlots = 0;
  if (r1Pairings.length > 0) {
    const slotHasMatch = new Map<number, boolean>();
    for (const p of r1Pairings) {
      if (p.koBracketSlot === null) continue;
      const prior = slotHasMatch.get(p.koBracketSlot) ?? false;
      slotHasMatch.set(
        p.koBracketSlot,
        prior || p.blackPlayer !== null
      );
    }
    for (const hasMatch of slotHasMatch.values()) {
      if (hasMatch) r1MatchSlots++;
      else r1ByeSlots++;
    }
  }
  return { matchSlots: r1MatchSlots, byeSlots: r1ByeSlots };
}

/**
 * The matches of one bracket round, by slot (a row without a slot: its
 * board), for BracketTree: players anchored on game 1, the running score per
 * player, the winner once decided (a bye: its player) and the match status
 * (`roundStatus`: the round's). A row without a slot is a match of its own
 * under the key `board:<n>`, never merged into slot n's match (`key`, unique
 * in the round); `slotNumber` is the number shown (the slot, else the board).
 */
export function buildBracketMatches(
  roundPairings: readonly KoPairingData[],
  roundStatus: string,
  koGamesPerMatch: number,
) {
  const matchMap = new Map<string, { slotNumber: number; slotless: boolean; rows: KoPairingData[] }>();
  for (const p of roundPairings) {
    const slotless = p.koBracketSlot === null;
    const slotNumber = p.koBracketSlot ?? p.boardNumber;
    const key = `${slotless ? "board" : "slot"}:${slotNumber}`;
    if (!matchMap.has(key)) matchMap.set(key, { slotNumber, slotless, rows: [] });
    matchMap.get(key)!.rows.push(p);
  }

  const matches = Array.from(matchMap.entries())
    .sort(([, a], [, b]) => a.slotNumber - b.slotNumber || Number(a.slotless) - Number(b.slotless))
    .map(([key, { slotNumber, rows: slotPairings }]) => {
      const firstGame = slotPairings.find((p) => p.koMatchNumber === 1) ?? slotPairings[0];
      if (!firstGame) return null;

      const isBye = !firstGame.blackPlayer;

      // For non-bye slots, classifyMatch reports decided/tied/ongoing
      // and the running score per PLAYER (not per color). A "decided"
      // match is treated as completed even if some games are still
      // NOT_PLAYED — they are mathematically moot. The tournament's
      // koGamesPerMatch drives the threshold. Per-player aggregation is
      // mandatory because multi-game KO matches alternate colors per
      // game (game 1 white plays game 2 as black, etc.).
      const status = isBye
        ? null
        : classifyMatch(
            slotPairings.map((p) => ({
              result: p.result,
              whitePlayerId: p.whitePlayer?.id ?? "",
              blackPlayerId: p.blackPlayer?.id ?? null,
              koMatchNumber: p.koMatchNumber,
            })),
            koGamesPerMatch,
          );

      // player1/player2 are anchored on game 1 (firstGame), so
      // status.playerAScore matches player1 and playerBScore matches player2.
      const score1 = status ? status.playerAScore : 1;
      const score2 = status ? status.playerBScore : 0;
      const isCompleted = isBye || status?.status !== "ongoing";
      const anyGamePlayed = slotPairings.some((p) => p.result !== "NOT_PLAYED");
      const showScore = !isBye && (isCompleted || anyGamePlayed);

      let winnerId: string | null = null;
      if (isBye) {
        winnerId = firstGame.whitePlayer?.id ?? null;
      } else if (status?.status === "decided") {
        winnerId = status.winnerId;
      }

      return {
        key,
        slotNumber,
        player1: firstGame.whitePlayer
          ? { id: firstGame.whitePlayer.id, name: firstGame.whitePlayer.name, seed: firstGame.whitePlayer.startingRank }
          : null,
        player2: firstGame.blackPlayer
          ? { id: firstGame.blackPlayer.id, name: firstGame.blackPlayer.name, seed: firstGame.blackPlayer.startingRank }
          : null,
        score1: showScore ? score1 : null,
        score2: showScore ? score2 : null,
        winnerId,
        status: (isBye || isCompleted ? "completed" : roundStatus === "PAIRED" ? "pending" : "in_progress") as "pending" | "in_progress" | "completed",
        live: slotPairings.some((p) => p.broadcastGame?.status === "LIVE"),
      };
    })
    .filter((m): m is NonNullable<typeof m> => m !== null);

  return matches;
}

/**
 * The tied matches a generation answers (slot and player ids), with the
 * names from the round's games (`roundPairings`); an id without a game keeps
 * the id as its name. A team match carries its Berlin count (`berlin`, game-1
 * home / away; src/lib/knockout/team-tiebreak.ts), kept for the resolver.
 */
export function hydrateTiedMatches(
  tiedMatches: unknown,
  roundPairings: readonly KoPairingData[],
): TiedMatchInfo[] {
  const nameLookup = new Map<string, string>();
  for (const p of roundPairings) {
    if (p.whitePlayer) nameLookup.set(p.whitePlayer.id, p.whitePlayer.name);
    if (p.blackPlayer) nameLookup.set(p.blackPlayer.id, p.blackPlayer.name);
  }
  const hydrated: TiedMatchInfo[] = (
    tiedMatches as Array<{
      slotNumber: number;
      whitePlayerId: string;
      blackPlayerId: string;
      berlin?: { white: number; black: number };
    }>
  ).map((m) => ({
    slotNumber: m.slotNumber,
    whitePlayerId: m.whitePlayerId,
    blackPlayerId: m.blackPlayerId,
    whitePlayerName: nameLookup.get(m.whitePlayerId) ?? m.whitePlayerId,
    blackPlayerName: nameLookup.get(m.blackPlayerId) ?? m.blackPlayerId,
    ...(m.berlin && typeof m.berlin.white === "number" && typeof m.berlin.black === "number"
      ? { berlin: { white: m.berlin.white, black: m.berlin.black } }
      : {}),
  }));
  return hydrated;
}
