// src/lib/tiebreak/direct-encounter-rank.ts
//
// Direct encounter, FIDE C.07 art. 6 (effective 1 March 2026), one algorithm
// for players and teams (art. 13.3, Extended Direct Encounter):
//
// 6.1   the separate standings of the tied group sum the scores of the games
//       between them; a pair that met more than once adds the average of
//       those games (6.1.2); forfeits are left out unless the pairings were
//       pre-determined (6.1.1 with 15.2 — the caller decides what it passes);
// 6.2   if every tied participant met every other one, the separate standings
//       rank them; a subset still tied is ranked by art. 6 again;
// 6.3   Swiss only: if not all of them met, a participant who is alone at the
//       top of the separate standings whatever the missing games give is
//       ranked first, then the same for second, and so on; art. 6 is then
//       applied again to the participants not ranked this way.
// 13.3  teams: first by the primary score (match points), and only if that
//       breaks no tie by the secondary score (board points); any new subset
//       starts again with the primary score.
//
// The result is a value per participant for the standings column: the number
// of tied participants it is ranked ahead of by direct encounter (0 when the
// rule does not separate it from anyone below).

/** One game / match between two members of the tied group. */
export interface Encounter {
  a: string;
  b: string;
  /** Scores of a and b, one per score dimension (individual: one; team: match points, board points). */
  scoresA: readonly number[];
  scoresB: readonly number[];
}

export interface DirectEncounterOptions {
  /** A win's value per score dimension (the most a missing game can give, 6.3). */
  winValues: readonly number[];
  /** Art. 6.3 applies (a Swiss tournament). */
  swiss: boolean;
}

/** Separate standings over `ids` in one dimension: sums with per-pair averages. */
function separateStandings(
  ids: readonly string[],
  encounters: readonly Encounter[],
  dim: number,
): { score: Map<string, number>; met: Set<string> } {
  const inGroup = new Set(ids);
  const perPair = new Map<string, { a: string; b: string; sumA: number; sumB: number; n: number }>();
  for (const e of encounters) {
    if (!inGroup.has(e.a) || !inGroup.has(e.b) || e.a === e.b) continue;
    const [a, b, sa, sb] = e.a < e.b ? [e.a, e.b, e.scoresA[dim], e.scoresB[dim]] : [e.b, e.a, e.scoresB[dim], e.scoresA[dim]];
    const key = `${a}\u0000${b}`;
    const entry = perPair.get(key) ?? { a, b, sumA: 0, sumB: 0, n: 0 };
    entry.sumA += sa;
    entry.sumB += sb;
    entry.n += 1;
    perPair.set(key, entry);
  }
  const score = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const p of perPair.values()) {
    score.set(p.a, (score.get(p.a) ?? 0) + p.sumA / p.n);
    score.set(p.b, (score.get(p.b) ?? 0) + p.sumB / p.n);
  }
  return { score, met: new Set(perPair.keys()) };
}

function pairKey(x: string, y: string): string {
  return x < y ? `${x}\u0000${y}` : `${y}\u0000${x}`;
}

/** One application of art. 6.2 / 6.3 in one dimension: ordered blocks (a block of several = still tied). */
function applyOnce(
  ids: readonly string[],
  encounters: readonly Encounter[],
  dim: number,
  options: DirectEncounterOptions,
): string[][] {
  const { score, met } = separateStandings(ids, encounters, dim);
  const missing = new Map<string, number>(ids.map((id) => [id, 0]));
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (!met.has(pairKey(ids[i], ids[j]))) {
        missing.set(ids[i], (missing.get(ids[i]) ?? 0) + 1);
        missing.set(ids[j], (missing.get(ids[j]) ?? 0) + 1);
      }
    }
  }
  const allMet = [...missing.values()].every((n) => n === 0);

  if (allMet) {
    const byScore = new Map<number, string[]>();
    for (const id of ids) {
      const s = score.get(id) ?? 0;
      byScore.set(s, [...(byScore.get(s) ?? []), id]);
    }
    return [...byScore.entries()].sort((x, y) => y[0] - x[0]).map(([, block]) => block);
  }
  if (!options.swiss) return [[...ids]];

  // 6.3: peel off whoever is alone at the top whatever the missing games give
  // (their least possible total above everyone else's greatest).
  const win = options.winValues[dim] ?? 0;
  const remaining = [...ids];
  const blocks: string[][] = [];
  for (;;) {
    if (remaining.length < 2) break;
    const top = remaining.find((x) => {
      const least = score.get(x) ?? 0;
      return remaining.every(
        (y) => y === x || (score.get(y) ?? 0) + win * (missing.get(y) ?? 0) < least,
      );
    });
    if (top === undefined) break;
    blocks.push([top]);
    remaining.splice(remaining.indexOf(top), 1);
  }
  if (remaining.length > 0) blocks.push(remaining);
  return blocks;
}

/** Art. 6 / 13.3 over a tied group: ordered blocks, members of one block still tied. */
export function directEncounterBlocks(
  ids: readonly string[],
  encounters: readonly Encounter[],
  options: DirectEncounterOptions,
): string[][] {
  if (ids.length < 2) return [[...ids]];
  const dims = options.winValues.length;
  let blocks: string[][] = [[...ids]];
  for (let dim = 0; dim < dims; dim++) {
    blocks = applyOnce(ids, encounters, dim, options);
    if (blocks.length > 1) break;
  }
  if (blocks.length === 1) return blocks;
  return blocks.flatMap((block) =>
    block.length > 1 ? directEncounterBlocks(block, encounters, options) : [block],
  );
}

/** The column value: how many members of the group each one is ranked ahead of. */
export function directEncounterValues(
  ids: readonly string[],
  encounters: readonly Encounter[],
  options: DirectEncounterOptions,
): Map<string, number> {
  const blocks = directEncounterBlocks(ids, encounters, options);
  const values = new Map<string, number>();
  let below = ids.length;
  for (const block of blocks) {
    below -= block.length;
    for (const id of block) values.set(id, below);
  }
  return values;
}

/**
 * The mini-table of a tied group (SVW WTO § 15 (2), as the SVW reads it;
 * finding P13 of docs/plans/team-leagues-diff-findings.md): the whole group
 * ranked once by the sum of each member's scores in the matches between them
 * — the first dimension (match points), then the second (board points) —
 * with no restart for a subset (C.07 art. 6 / 13.3 restarts:
 * `directEncounterValues`). A pair that met twice (a double round robin)
 * adds both matches. Only when every member met every other one equally
 * often (`groupMetEvenly`: a double round robin in its second leg, some pairs
 * met twice and some once, sums unequal match counts); otherwise nobody is
 * separated (0 for all). The column value as
 * `directEncounterValues`: the number of group members ranked behind.
 */
export function miniTableValues(
  ids: readonly string[],
  encounters: readonly Encounter[],
  dims: number,
): Map<string, number> {
  const inGroup = new Set(ids);
  const totals = new Map<string, number[]>(ids.map((id) => [id, Array.from({ length: dims }, () => 0)]));
  for (const e of encounters) {
    if (!inGroup.has(e.a) || !inGroup.has(e.b) || e.a === e.b) continue;
    const ta = totals.get(e.a)!;
    const tb = totals.get(e.b)!;
    for (let d = 0; d < dims; d++) {
      ta[d] += e.scoresA[d] ?? 0;
      tb[d] += e.scoresB[d] ?? 0;
    }
  }
  const values = new Map<string, number>(ids.map((id) => [id, 0]));
  if (!groupMetEvenly(ids, encounters)) return values;
  const ahead = (x: readonly number[], y: readonly number[]) => {
    for (let d = 0; d < dims; d++) if (x[d] !== y[d]) return x[d] > y[d];
    return false;
  };
  for (const id of ids) {
    const own = totals.get(id)!;
    values.set(id, ids.filter((other) => other !== id && ahead(own, totals.get(other)!)).length);
  }
  return values;
}

/**
 * Whether every two members of a tied group met, each pair equally often
 * (review finding 7 of Phase 2b): the condition of the direct-encounter
 * criteria that sum the group's matches — the SVW mini-table and the Berlin
 * count of the direct matches. A group in which a pair has not met yet, or
 * a double round robin in its second leg (one pair met twice, another once),
 * is not separated by them. Pure.
 */
export function groupMetEvenly(ids: readonly string[], encounters: Iterable<{ a: string; b: string }>): boolean {
  const inGroup = new Set(ids);
  const legs = new Map<string, number>();
  for (const e of encounters) {
    if (!inGroup.has(e.a) || !inGroup.has(e.b) || e.a === e.b) continue;
    const key = pairKey(e.a, e.b);
    legs.set(key, (legs.get(key) ?? 0) + 1);
  }
  const pairs = (inGroup.size * (inGroup.size - 1)) / 2;
  if (pairs === 0 || legs.size < pairs) return false;
  return new Set(legs.values()).size === 1;
}
