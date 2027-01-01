/**
 * The whole double-elimination bracket for the view, its rounds not paired
 * yet included (docs/plans/double-elimination.md). The rounds to come are
 * planned by the generator's own planner (`planDoubleElimRounds`) with a
 * stand-in for every winner and loser not known yet, so the drawing and the
 * pairing cannot disagree about who goes where. Pure, browser-safe.
 *
 * A place still open says where its player comes from ("loser of upper round
 * 1, match 2"). Droppers waiting for an opponent of their level (a bye row of
 * the loser bracket before their first game there) are no matches and are left
 * out: they appear in the match they wait for.
 */
import { lowerStarters } from "./split-start";
import { enterGroups, planDoubleElimRounds, type PrevDoubleElimRound } from "./round-dispatch";
import type { KoBracketSlot } from "./types";
import type { BracketRound } from "./bracket-ranking";
import type { BracketColumn, MatchOrigin, MatchView, MatchViewSide } from "./match-view";

/** Who sits where: a player's id, `w:<match>` / `l:<match>` for a winner / loser not known yet. */
interface Seats {
  a: string | null;
  b: string | null;
  winner: string;
}

type Bracket = "WINNER" | "LOSER";

export interface DoubleElimColumns {
  winner: BracketColumn[];
  loser: BracketColumn[];
  grandFinal: BracketColumn[];
  /** The loser bracket is known to its last round. */
  complete: boolean;
}

export function doubleElimColumns(
  paired: { winner: BracketColumn[]; loser: BracketColumn[]; grandFinal: BracketColumn[] },
  rounds: readonly BracketRound[],
  grandFinalMode: "SINGLE_FINAL" | "BRACKET_RESET" | null,
  /** `Tournament.koDropTogether` */
  dropTogether = false,
): DoubleElimColumns {
  const seats = new Map<MatchView, Seats>();
  const places = new Map<string, MatchOrigin>();
  const sides = new Map<string, MatchViewSide>();
  const note = (m: MatchView, type: string, index: number, a: string | null, b: string | null) => {
    seats.set(m, { a, b, winner: m.winnerId ?? (m.bye ? (a ?? b)! : `w:${m.key}`) });
    if (type === "WINNER" || type === "LOSER") {
      places.set(`w:${m.key}`, { outcome: "winner", bracket: type, round: index + 1, match: m.slot });
      places.set(`l:${m.key}`, { outcome: "loser", bracket: type, round: index + 1, match: m.slot });
    }
  };
  for (const column of [...paired.winner, ...paired.loser, ...paired.grandFinal]) {
    for (const m of column.matches) {
      for (const s of [m.a, m.b]) if (s) sides.set(s.id, s);
      note(m, column.koBracketType, column.koRoundIndex, m.a?.id ?? null, m.b?.id ?? null);
    }
  }

  const splitStart = lowerStarters(rounds).size > 0;
  const winner = [...paired.winner];
  const loser = [...paired.loser];
  const grandFinal = [...paired.grandFinal];

  const read = (type: Bracket, column: BracketColumn): PrevDoubleElimRound => ({
    bracketType: type,
    roundIndex: column.koRoundIndex,
    matchResults: column.matches.flatMap((m) => {
      if (m.bye) return [];
      const s = seats.get(m)!;
      const lost = m.winnerId === null ? `l:${m.key}` : m.winnerId === s.a ? s.b! : s.a!;
      return [{ slotNumber: m.slot, playerAId: s.winner, playerBId: lost, playerAScore: 1, playerBScore: 0 }];
    }),
    byeSlots: column.matches.filter((m) => m.bye).map((m) => ({ slotNumber: m.slot, playerId: seats.get(m)!.winner })),
  });

  // Who has played in the loser bracket and how often they rested there
  // (`loserBracketHistory`), a winner not known yet with the fewer rests of the two.
  const history = () => {
    const loserByeCounts = new Map<string, number>();
    const loserBracketPlayers = new Set<string>();
    const loserDropGroups = new Map<string, number>();
    for (const column of loser) {
      const rows = column.matches.map((m) => ({ ...seats.get(m)!, bye: m.bye }));
      if (dropTogether) {
        enter(column, loserDropGroups, loserBracketPlayers);
      } else if (splitStart && column === loser[0]) for (const r of rows) for (const id of [r.a, r.b]) if (id !== null) loserBracketPlayers.add(id);
      for (const r of rows) if (r.bye && loserBracketPlayers.has(r.winner)) loserByeCounts.set(r.winner, (loserByeCounts.get(r.winner) ?? 0) + 1);
      for (const r of rows) {
        if (r.bye) continue;
        const rests = [r.a!, r.b!].map((id) => loserByeCounts.get(id) ?? 0);
        for (const id of [r.a!, r.b!, r.winner]) loserBracketPlayers.add(id);
        if (r.winner !== r.a && r.winner !== r.b) loserByeCounts.set(r.winner, Math.min(...rests));
      }
    }
    return { loserByeCounts, loserBracketPlayers, loserDropGroups };
  };

  /** `enterGroups` with winners not known yet: each belongs to the group of the match it comes from. */
  const enter = (column: BracketColumn, groups: Map<string, number>, entered: Set<string>) => {
    const rows = column.matches.map((m) => seats.get(m)!);
    enterGroups(rows.map((r) => [r.a, r.b]), column.koRoundIndex, groups, entered);
    column.matches.forEach((m, i) => {
      if (m.bye) return;
      groups.set(rows[i].winner, groups.get(rows[i].a!)!);
      entered.add(rows[i].winner);
    });
  };

  const side = (id: string | null) => (id === null ? null : (sides.get(id) ?? null));
  const origin = (id: string | null) => (id === null ? null : (places.get(id) ?? null));
  const columnOf = (type: string, index: number, slots: readonly KoBracketSlot[]): BracketColumn => {
    const matches: MatchView[] = [];
    for (let i = 0; i + 1 < slots.length; i += 2) {
      const [a, b] = [slots[i].playerId, slots[i + 1].playerId];
      if (a === null && b === null) continue;
      const slot = i / 2 + 1;
      const m = toCome(type, index, slot, [side(a), side(b)], [origin(a), origin(b)], a === null || b === null);
      note(m, type, index, a, b);
      matches.push(m);
    }
    return { koBracketType: type, koRoundIndex: index, roundNumbers: [], matches, next: [] };
  };

  let complete = grandFinal.length > 0;
  for (let guard = 0; !complete && guard < 64; guard++) {
    const w = winner.at(-1);
    const l = loser.at(-1) ?? null;
    if (!w || (splitStart && l === null)) break;
    // The loser bracket may be a round behind (its round was deleted): it catches up first.
    const feeder = (l?.koRoundIndex ?? -1) + 1 - (splitStart ? 1 : 0);
    const behind = feeder < w.koRoundIndex ? winner.find((c) => c.koRoundIndex === feeder) : undefined;
    const plan = planDoubleElimRounds(read("WINNER", behind ?? w), l && read("LOSER", l), { ...history(), splitStart, dropTogether });
    if (plan.grandFinal) {
      grandFinal.push(columnOf("GRAND_FINAL", 0, plan.rounds[0].slots));
      complete = true;
      break;
    }
    const next = behind ? plan.rounds.filter((r) => r.bracketType === "LOSER") : plan.rounds;
    if (plan.tournamentComplete || next.length === 0) break;
    for (const r of next) (r.bracketType === "WINNER" ? winner : loser).push(columnOf(r.bracketType, r.roundIndex, r.slots));
  }

  const reset = resetToCome(grandFinal, loser.at(-1), grandFinalMode);
  if (reset) grandFinal.push(reset);

  // Waiting droppers are no matches of the round they wait in.
  const entered = new Set<string>();
  const groups = new Map<string, number>();
  const rests = loser.map((c) => {
    if (dropTogether) enter(c, groups, entered);
    return new Set(entered);
  });
  const shown = loser
    .map((c, i) => ({ ...c, matches: c.matches.filter((m) => !m.bye || (dropTogether ? rests[i].has(seats.get(m)!.winner) : (splitStart && i === 0) || hasPlayed(seats.get(m)!.winner, loser.slice(0, i), seats))) }))
    .filter((c) => c.matches.length > 0);
  // A match is named by its place on the drawing, the only one of its round not at all.
  for (const column of [...winner, ...shown]) {
    column.matches.forEach((m, i) => {
      for (const token of [`w:${m.key}`, `l:${m.key}`]) places.get(token)!.match = column.matches.length === 1 ? null : i + 1;
    });
  }
  for (const own of [winner, shown, grandFinal]) {
    own.forEach((column, i) => {
      column.next = column.matches.map((m) => {
        const to = own[i + 1]?.matches.findIndex((n) => {
          const s = seats.get(n);
          const id = seats.get(m)?.winner;
          return s !== undefined && (s.a === id || s.b === id);
        });
        return to === undefined || to < 0 ? null : to;
      });
    });
  }
  return { winner, loser: shown, grandFinal, complete };
}

/** Whether a player had a loser-bracket match in these rounds: a bye is a rest then, before it a wait. */
function hasPlayed(id: string, rounds: readonly BracketColumn[], seats: ReadonlyMap<MatchView, Seats>): boolean {
  return rounds.some((c) => c.matches.some((m) => !m.bye && Object.values(seats.get(m)!).includes(id)));
}

/** The second match of the grand final: shown until it is clear that nobody needs it. */
function resetToCome(grandFinal: readonly BracketColumn[], lastLoser: BracketColumn | undefined, mode: "SINGLE_FINAL" | "BRACKET_RESET" | null): BracketColumn | null {
  const first = grandFinal[0]?.matches[0];
  if (mode !== "BRACKET_RESET" || !first || grandFinal.length > 1) return null;
  let players: [MatchViewSide | null, MatchViewSide | null] = [null, null];
  if (first.winnerId !== null) {
    const challenger = lastLoser?.matches[0]?.winnerId;
    if (challenger === undefined || challenger !== first.winnerId) return null;
    players = first.a?.id === challenger ? [first.b, first.a] : [first.a, first.b];
  }
  const match: MatchView = { ...toCome("GRAND_FINAL_RESET", 0, 1, players, [null, null], false), ...(first.winnerId === null ? { ifNeeded: true } : {}) };
  return { koBracketType: "GRAND_FINAL_RESET", koRoundIndex: 0, roundNumbers: [], matches: [match], next: [null] };
}

/** A match not paired yet. */
function toCome(
  type: string,
  index: number,
  slot: number,
  [a, b]: [MatchViewSide | null, MatchViewSide | null],
  from: [MatchOrigin | null, MatchOrigin | null],
  bye: boolean,
): MatchView {
  // A bye's player stands first, as in a paired round.
  const first = bye && a === null && from[0] === null;
  return {
    key: `${type}:${index}:${slot}`,
    slot,
    board: null,
    a: first ? b : a,
    b: first ? null : b,
    from: first ? [from[1], null] : from,
    bye,
    cells: [],
    totalA: null,
    totalB: null,
    winnerId: null,
    status: "empty",
    live: false,
    roundNumber: null,
  };
}
