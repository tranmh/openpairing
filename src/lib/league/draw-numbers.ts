/**
 * Draw numbers of a team round robin (docs/plans/team-leagues.md, Phase 3;
 * Portal64 `Los`, findings P1 / "Schedules"): the team's number in the Berger
 * table. A league draws them by lot and publishes the schedule from them, so
 * the published pairings are OpenPairing's Berger table once the teams carry
 * the league's numbers.
 *
 * One mechanism with the round robin's sort order (`rrSortOrder`,
 * src/lib/pairing/round-generation/rr-team.ts): the sort order lists the
 * teams; a team with a draw number takes that number, the others fill the
 * free numbers in list order. Without any draw number the numbers are the
 * list order, exactly as before.
 *
 * Pure. An odd field plays on the next even size: one number stays free and
 * is the bye (the highest one unless a draw number took it).
 */

export interface DrawNumbered {
  id: string;
  /** null / absent: no draw number (the sort order places the team). */
  drawNumber?: number | null;
}

/** The Berger table size of a field: an odd field plays on the next even number (one number is the bye). */
export function bergerSize(teamCount: number): number {
  return teamCount % 2 === 0 ? teamCount : teamCount + 1;
}

export const DRAW_NUMBER_REFUSAL_CODES = ["DRAW_NUMBER_OUT_OF_RANGE", "DRAW_NUMBER_TAKEN"] as const;
export type DrawNumberRefusalCode = (typeof DRAW_NUMBER_REFUSAL_CODES)[number];

export type DrawNumberRefusal = {
  ok: false;
  code: DrawNumberRefusalCode;
  params: { teamId: string; drawNumber: number; max: number };
};

/**
 * Berger position (1-based) → team, for the teams in their sort order. `size`
 * is the table size the schedule is generated for; `byePosition` the free
 * number of an odd field (null for an even one).
 */
export type BergerPositions<T> =
  | { ok: true; byPosition: Map<number, T>; size: number; byePosition: number | null }
  | DrawNumberRefusal;

export function bergerPositions<T extends DrawNumbered>(sorted: readonly T[]): BergerPositions<T> {
  const size = bergerSize(sorted.length);
  const byPosition = new Map<number, T>();
  for (const team of sorted) {
    if (team.drawNumber == null) continue;
    if (!Number.isInteger(team.drawNumber) || team.drawNumber < 1 || team.drawNumber > size) {
      return { ok: false, code: "DRAW_NUMBER_OUT_OF_RANGE", params: { teamId: team.id, drawNumber: team.drawNumber, max: size } };
    }
    if (byPosition.has(team.drawNumber)) {
      return { ok: false, code: "DRAW_NUMBER_TAKEN", params: { teamId: team.id, drawNumber: team.drawNumber, max: size } };
    }
    byPosition.set(team.drawNumber, team);
  }
  let next = 1;
  for (const team of sorted) {
    if (team.drawNumber != null) continue;
    while (byPosition.has(next)) next++;
    byPosition.set(next, team);
    next++;
  }
  let byePosition: number | null = null;
  if (size !== sorted.length) {
    for (let p = size; p >= 1; p--) {
      if (!byPosition.has(p)) {
        byePosition = p;
        break;
      }
    }
  }
  return { ok: true, byPosition, size, byePosition };
}

/**
 * The draw numbers of a "draw by lot": a random permutation of 1..n over the
 * teams (an odd field leaves the highest number, the bye, free). `random`
 * returns [0, 1) (Math.random by default; tests pass a seeded one).
 */
export function drawByLot(teamIds: readonly string[], random: () => number = Math.random): Map<string, number> {
  const numbers = teamIds.map((_, i) => i + 1);
  for (let i = numbers.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [numbers[i], numbers[j]] = [numbers[j], numbers[i]];
  }
  return new Map(teamIds.map((id, i) => [id, numbers[i]]));
}

/**
 * The check of a set of draw numbers as the PUT stores them (the field = the
 * tournament's active teams): numbers in 1..size, none twice. Withdrawn teams
 * keep no number (they are not in the schedule).
 */
export function drawNumbersRefusal(teams: readonly DrawNumbered[]): DrawNumberRefusal | null {
  const checked = bergerPositions(teams);
  return checked.ok ? null : checked;
}
