/**
 * Knockout in WAM groups. All groups play in the same rounds of one stored
 * bracket: every group owns a block of slots, as wide as the largest group
 * needs. A smaller group has its byes first, so every group plays its final in
 * the last round. Slots keep their place from round to round (an empty one stays
 * empty), so a match belongs to a group by its slot. Shown is each group's own
 * bracket (`groupBrackets`). Pure, browser-safe.
 */
import { buildBracketOrder, nextPowerOf2 } from "@/lib/knockout/bracket";
import { parseResolutions } from "@/lib/knockout/manual-resolutions";
import { knockoutFinalTable, type FinalPlace } from "@/lib/knockout/final-table";
import { bracketView, type BracketView, type MatchViewGame, type MatchViewRound } from "@/lib/knockout/match-view";
import type { KoBracketSlot } from "@/lib/knockout/types";

/** Rounds until every group has its winner. */
export function groupKoRounds(sizes: readonly number[]): number {
  return Math.max(1, Math.log2(nextPowerOf2(Math.max(0, ...sizes))));
}

/** Matches of one group in a bracket round (0-based), its empty slots included. */
export function groupMatchesInRound(koRounds: number, roundIndex: number): number {
  return 2 ** Math.max(0, koRounds - roundIndex - 1);
}

/** The first round: `groups` in order, each by seed. Two slots per match. */
export function groupStartSlots(groups: readonly (readonly string[])[]): KoBracketSlot[] {
  const order = buildBracketOrder(2 ** groupKoRounds(groups.map((g) => g.length)));
  return groups
    .flatMap((ids) => order.map((seed) => ({ playerId: ids[seed] ?? null, seed: seed < ids.length ? seed + 1 : 0 })))
    .map((slot, i) => ({ slotNumber: i + 1, ...slot }));
}

/** The next round: the player of match slot `s` sits at place `s`, a missing one leaves it empty. */
export function groupNextSlots(through: readonly { slot: number; playerId: string | null }[], groupCount: number, koRounds: number, nextIndex: number): KoBracketSlot[] {
  const at = new Map(through.map((p) => [p.slot, p.playerId]));
  return Array.from({ length: 2 * groupCount * groupMatchesInRound(koRounds, nextIndex) }, (_, i) => ({ slotNumber: i + 1, playerId: at.get(i + 1) ?? null, seed: 0 }));
}

/** The players of each group in the first round (`seated`; null: no round yet, all of them). */
export function seatedSizes(seated: readonly (string | null | undefined)[] | null, groups: readonly { playerIds: readonly string[] }[]): number[] {
  const ids = new Set(seated ?? []);
  return groups.map((g) => (seated ? g.playerIds.filter((id) => ids.has(id)).length : g.playerIds.length));
}

/** The first round as it will be paired: `groups` by seed. */
export function expectedGroupRound(groups: readonly { players: readonly { id: string; name: string }[] }[]): MatchViewRound {
  const byId = new Map(groups.flatMap((g) => g.players.map((p) => [p.id, { id: p.id, name: p.name, seed: 0 }] as const)));
  const slots = groupStartSlots(groups.map((g) => g.players.map((p) => p.id)));
  const games: MatchViewGame[] = [];
  for (let i = 0; i < slots.length; i += 2) {
    const [a, b] = [slots[i], slots[i + 1]].map((s) => (s.playerId ? byId.get(s.playerId)! : null));
    if (!a && !b) continue;
    games.push({ id: `expected-${i}`, boardNumber: games.length + 1, result: a && b ? "NOT_PLAYED" : "BYE", koBracketSlot: i / 2 + 1, koMatchNumber: 1, white: a ?? b, black: a ? b : null });
  }
  return { roundNumber: 1, status: "PAIRED", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null, koParentRoundNumber: null, koManualResolutions: null, games };
}

export interface GroupTree {
  label: string;
  bracket: BracketView;
  /** The first round alone, nothing played: the sheet to fill in by hand. */
  blank: BracketView;
  /** The places of the group once all its matches are decided. */
  places: FinalPlace[] | null;
}

/** What is shown of a group: its tree and its places. */
export function groupTrees(
  rounds: readonly MatchViewRound[],
  groups: readonly { label: string; playerIds: readonly string[] }[],
  settings: { koThirdPlaceMatch: boolean; koPlayAllGames: boolean },
): GroupTree[] {
  return groupBrackets(rounds, groups).map((g) => {
    const options = {
      koTotalRounds: g.koTotalRounds,
      doubleElimination: false,
      grandFinalMode: null,
      // Three players have one semi-final: nobody to play for third place.
      thirdPlaceMatch: settings.koThirdPlaceMatch && g.size > 3,
      playAll: settings.koPlayAllGames,
    };
    const first = g.rounds.find((r) => r.koTiebreakStage === null);
    const open = first && { ...first, status: "PAIRED", koManualResolutions: null, games: first.games.map((x) => ({ ...x, live: false, result: x.black ? "NOT_PLAYED" : x.result })) };
    return { label: g.label, bracket: bracketView(g.rounds, options), blank: bracketView(open ? [open] : [], options), places: knockoutFinalTable(g.rounds, options) };
  });
}

/**
 * A small group while only the larger ones play: its first round, from the
 * places its players wait at. Null once it is paired. `width`: the matches of
 * a group in the stored first round.
 */
function waitingRound(rounds: readonly MatchViewRound[], ids: ReadonlySet<string>, satOut: number, width: number): MatchViewRound | null {
  const winner = rounds.filter((r) => r.koBracketType === "WINNER" && r.koTiebreakStage === null);
  const last = winner.at(-1);
  const index = last?.koRoundIndex ?? 0;
  if (!last || index >= satOut) return null;
  const block = width / 2 ** index;
  const at = new Map(
    last.games.flatMap((g) => (g.white && g.koBracketSlot !== null && ids.has(g.white.id) ? [[Math.ceil((((g.koBracketSlot - 1) % block) + 1) / 2 ** (satOut - 1 - index)), g.white] as const] : [])),
  );
  if (at.size === 0) return null;
  const games: MatchViewGame[] = [];
  for (let match = 1; match <= Math.ceil(Math.max(...at.keys()) / 2); match++) {
    const [a, b] = [at.get(2 * match - 1) ?? null, at.get(2 * match) ?? null];
    if (a || b) games.push({ id: `waiting-${last.roundNumber}-${match}`, boardNumber: match, result: a && b ? "NOT_PLAYED" : "BYE", koBracketSlot: match, koMatchNumber: 1, white: a ?? b, black: a ? b : null });
  }
  return { ...last, status: "PAIRED", koRoundIndex: 0, koManualResolutions: null, games };
}

export interface GroupBracketRounds {
  label: string;
  koTotalRounds: number;
  /** Players who started. */
  size: number;
  rounds: MatchViewRound[];
}

/** Every group's own bracket: its games alone, slots and rounds counted from 1, the rounds it only sat out left off. */
export function groupBrackets(rounds: readonly MatchViewRound[], groups: readonly { label: string; playerIds: readonly string[] }[]): GroupBracketRounds[] {
  const first = rounds.find((r) => r.koBracketType === "WINNER" && r.koRoundIndex === 0 && r.koTiebreakStage === null);
  const sizes = seatedSizes(first?.games.flatMap((g) => [g.white?.id, g.black?.id]) ?? null, groups);
  const fields = groups.map((g, i) => ({ label: g.label, ids: new Set(g.playerIds), size: sizes[i] }));
  const all = groupKoRounds(sizes);
  return fields.map(({ label, ids, size }) => {
    const own = groupKoRounds([size]);
    const satOut = all - own;
    const waiting = satOut > 0 ? waitingRound(rounds, ids, satOut, groupMatchesInRound(all, 0)) : null;
    return {
      label,
      koTotalRounds: own,
      size,
      rounds: waiting ? [waiting] : rounds.flatMap((r) => {
        const third = r.koBracketType === "THIRD_PLACE";
        const index = r.koRoundIndex ?? 0;
        if (!third && index < satOut) return [];
        const games = r.games.filter((g) => (g.white && ids.has(g.white.id)) || (g.black && ids.has(g.black.id)));
        if (games.length === 0) return [];
        const block = third ? 1 : groupMatchesInRound(all, index);
        const local = (slot: number) => ((slot - 1) % block) + 1;
        return [
          {
            ...r,
            koRoundIndex: third ? r.koRoundIndex : index - satOut,
            koManualResolutions: (parseResolutions(r.koManualResolutions) ?? []).filter((m) => ids.has(m.winnerId)).map((m) => ({ ...m, slotNumber: local(m.slotNumber) })),
            games: games.map((g) => ({ ...g, koBracketSlot: g.koBracketSlot === null ? null : local(g.koBracketSlot) })),
          },
        ];
      }),
    };
  });
}
