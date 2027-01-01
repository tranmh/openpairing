/**
 * Pure decisions of the match editor (docs/plans/arbiter-flexibility.md,
 * Phase 2): the list of matches a round made by hand is filled with — team
 * against team in the team views, player against player in a knockout
 * bracket — and the request bodies its save sends. No DOM, no requests.
 */

import { isLockedBoard, isLockedGame } from "@/lib/pairing/locked-games";

/** One line of the editor: `home` vs `away` (null away = a bye). */
export interface EditorMatch {
  /** Stable React key. */
  key: string;
  /** The server id of the match (team: its first TeamPairing row), null for a new one. */
  id: string | null;
  home: string | null;
  away: string | null;
  /**
   * A match with an entered result in a round under way: it stays as it is
   * (not moved, changed or removed; the server answers PAIRING_HAS_RESULT
   * otherwise — src/lib/pairing/locked-games.ts).
   */
  locked?: boolean;
}

let counter = 0;
function newKey(): string {
  counter += 1;
  return `new-${counter}`;
}

/** The editor's starting list from a team round's matches (knockout: one line per slot, game 1 first). */
export function teamRoundToEditor(
  teamPairings: readonly {
    id: string;
    homeTeam: { id: string };
    awayTeam: { id: string } | null;
    koBracketSlot?: number | null;
    koMatchNumber?: number | null;
    boardPairings?: readonly {
      result: string;
      blackPlayerId?: string | null;
      blackPlayer?: { id: string } | null;
      onlineGame?: { status: string } | null;
    }[];
  }[],
): EditorMatch[] {
  const hasResult = (tp: (typeof teamPairings)[number]) => (tp.boardPairings ?? []).some(isLockedBoard);
  const knockout = teamPairings.some((tp) => tp.koBracketSlot != null);
  const ordered = knockout
    ? [...teamPairings].sort(
        (a, b) => (a.koBracketSlot ?? 0) - (b.koBracketSlot ?? 0) || (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1),
      )
    : [...teamPairings];
  const seenSlots = new Set<number>();
  const result: EditorMatch[] = [];
  for (const tp of ordered) {
    if (knockout && tp.koBracketSlot != null) {
      if (seenSlots.has(tp.koBracketSlot)) continue;
      seenSlots.add(tp.koBracketSlot);
    }
    // Knockout: a result in any game of the slot locks the match.
    const locked =
      knockout && tp.koBracketSlot != null
        ? teamPairings.some((g) => g.koBracketSlot === tp.koBracketSlot && hasResult(g))
        : hasResult(tp);
    result.push({ key: tp.id, id: tp.id, home: tp.homeTeam.id, away: tp.awayTeam?.id ?? null, ...(locked ? { locked } : {}) });
  }
  return result;
}

/** The editor's starting list from a knockout round's games (one line per slot, game 1's colours). */
export function koRoundToEditor(
  pairings: readonly {
    id: string;
    boardNumber: number;
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    whitePlayer: { id: string } | null;
    blackPlayer: { id: string } | null;
    result?: string;
    onlineGame?: { status: string } | null;
  }[],
): EditorMatch[] {
  const slotOf = (p: (typeof pairings)[number]) => (p.koBracketSlot != null ? `s${p.koBracketSlot}` : `p${p.id}`);
  const lockedSlots = new Set(pairings.filter((p) => isLockedGame(p)).map(slotOf));
  const ordered = [...pairings].sort(
    (a, b) =>
      (a.koBracketSlot ?? a.boardNumber) - (b.koBracketSlot ?? b.boardNumber) ||
      (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1),
  );
  const seen = new Set<string>();
  const result: EditorMatch[] = [];
  for (const p of ordered) {
    const slotKey = slotOf(p);
    if (seen.has(slotKey) || !p.whitePlayer) continue;
    seen.add(slotKey);
    const locked = lockedSlots.has(slotKey);
    result.push({ key: p.id, id: p.id, home: p.whitePlayer.id, away: p.blackPlayer?.id ?? null, ...(locked ? { locked } : {}) });
  }
  return result;
}

export function addMatch(matches: readonly EditorMatch[]): EditorMatch[] {
  return [...matches, { key: newKey(), id: null, home: null, away: null }];
}

export function removeMatch(matches: readonly EditorMatch[], index: number): EditorMatch[] {
  if (matches[index]?.locked) return [...matches];
  return matches.filter((_, i) => i !== index);
}

/** Whether a line can move up (-1) or down (+1): in range, and neither it nor its neighbour is locked. */
export function canMoveMatch(matches: readonly EditorMatch[], index: number, delta: -1 | 1): boolean {
  const target = index + delta;
  return target >= 0 && target < matches.length && !matches[index]?.locked && !matches[target]?.locked;
}

/** Move a line up (-1) or down (+1); out of range or past a locked line is a no-op. */
export function moveMatch(matches: readonly EditorMatch[], index: number, delta: -1 | 1): EditorMatch[] {
  const target = index + delta;
  if (!canMoveMatch(matches, index, delta)) return [...matches];
  const next = [...matches];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function setSide(
  matches: readonly EditorMatch[],
  index: number,
  side: "home" | "away",
  id: string | null,
): EditorMatch[] {
  return matches.map((m, i) => (i === index && !m.locked ? { ...m, [side]: id } : m));
}

/** Everyone already placed, except on line `exceptIndex` (its own choices stay selectable). */
export function placedIds(matches: readonly EditorMatch[], exceptIndex: number): Set<string> {
  const ids = new Set<string>();
  matches.forEach((m, i) => {
    if (i === exceptIndex) return;
    if (m.home) ids.add(m.home);
    if (m.away) ids.add(m.away);
  });
  return ids;
}

/** Why the list cannot be saved yet (`pairing.teamEditor.<key>`), or null. */
export function editorProblem(matches: readonly EditorMatch[]): "incompleteMatch" | "duplicateEntry" | null {
  if (matches.some((m) => m.home === null)) return "incompleteMatch";
  const all = matches.flatMap((m) => (m.away ? [m.home!, m.away] : [m.home!]));
  if (new Set(all).size !== all.length || matches.some((m) => m.away !== null && m.away === m.home)) {
    return "duplicateEntry";
  }
  return null;
}

export interface TeamPairingsBody {
  additions: { homeTeamId: string; awayTeamId: string | null; position: number }[];
  deletions: string[];
  updates: { teamPairingId: string; homeTeamId: string; awayTeamId: string | null; position: number }[];
}

/**
 * The body of PATCH …/team-pairings: removed lines are deletions, new lines
 * additions, changed or moved lines updates (an update replaces the match).
 * Every line carries its 1-based position (the bracket slot order in a
 * knockout round). A locked line (a match with a result) is never sent as an
 * update — replacing it would drop its boards; it keeps its slot on the
 * server.
 */
export function teamPairingsDiff(original: readonly EditorMatch[], local: readonly EditorMatch[]): TeamPairingsBody {
  const body: TeamPairingsBody = { additions: [], deletions: [], updates: [] };
  const localIds = new Set(local.map((m) => m.id).filter((id): id is string => id !== null));
  for (const m of original) if (m.id && !localIds.has(m.id)) body.deletions.push(m.id);
  const originalIndex = new Map(original.map((m, i) => [m.id, i]));
  local.forEach((m, i) => {
    const position = i + 1;
    if (!m.home) return;
    if (m.id === null) {
      body.additions.push({ homeTeamId: m.home, awayTeamId: m.away, position });
      return;
    }
    const at = originalIndex.get(m.id);
    const before = at === undefined ? undefined : original[at];
    if (before?.locked && before.home === m.home && before.away === m.away) return;
    if (!before || before.home !== m.home || before.away !== m.away || at !== i) {
      body.updates.push({ teamPairingId: m.id, homeTeamId: m.home, awayTeamId: m.away, position });
    }
  });
  return body;
}

export function isEmptyTeamPairingsDiff(body: TeamPairingsBody): boolean {
  return body.additions.length === 0 && body.deletions.length === 0 && body.updates.length === 0;
}

/** A row of the knockout round as loaded, for `koPairingsBody`. */
export interface KoOriginalRow {
  id: string;
  boardNumber: number;
  koBracketSlot: number | null;
  koMatchNumber?: number | null;
  whitePlayer: { id: string } | null;
  blackPlayer: { id: string } | null;
}

/**
 * The body of PATCH …/pairings for a knockout round edited in the match
 * editor: every existing row is replaced, each match gets `gamesPerMatch`
 * games with alternating colours (a bye one row), one board per match in the
 * editor's order — the server numbers the bracket slots from it. A locked line (a
 * match with a result, a round under way) keeps its rows: they are only
 * renumbered to their place in the order (an update with the same players).
 */
export function koPairingsBody(
  originalRows: readonly KoOriginalRow[],
  local: readonly EditorMatch[],
  gamesPerMatch: number,
): {
  updates: { pairingId: string; whitePlayerId: string; blackPlayerId: string | null; boardNumber: number }[];
  deletions: string[];
  additions: { whitePlayerId: string; blackPlayerId: string | null; boardNumber: number }[];
} {
  const updates: { pairingId: string; whitePlayerId: string; blackPlayerId: string | null; boardNumber: number }[] = [];
  const additions: { whitePlayerId: string; blackPlayerId: string | null; boardNumber: number }[] = [];
  const kept = new Set<string>();
  let board = 0;
  for (const m of local) {
    if (!m.home) continue;
    board += 1;
    const anchor = m.locked && m.id ? originalRows.find((r) => r.id === m.id) : undefined;
    if (anchor) {
      const rows = originalRows
        .filter((r) => (anchor.koBracketSlot != null ? r.koBracketSlot === anchor.koBracketSlot : r.id === anchor.id))
        .sort((a, b) => (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1) || a.boardNumber - b.boardNumber);
      for (const r of rows) {
        kept.add(r.id);
        updates.push({
          pairingId: r.id,
          whitePlayerId: r.whitePlayer?.id ?? m.home,
          blackPlayerId: r.blackPlayer?.id ?? null,
          boardNumber: board,
        });
      }
      continue;
    }
    if (m.away === null) {
      additions.push({ whitePlayerId: m.home, blackPlayerId: null, boardNumber: board });
      continue;
    }
    const games = Math.max(1, gamesPerMatch);
    for (let g = 0; g < games; g++) {
      const homeWhite = g % 2 === 0;
      additions.push({
        whitePlayerId: homeWhite ? m.home : m.away,
        blackPlayerId: homeWhite ? m.away : m.home,
        boardNumber: board,
      });
    }
  }
  return { updates, deletions: originalRows.map((r) => r.id).filter((id) => !kept.has(id)), additions };
}
