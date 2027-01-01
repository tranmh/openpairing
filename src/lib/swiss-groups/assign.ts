/**
 * A Swiss in groups, each paired on its own and with its own table
 * (docs/plans/one-tournament-stages-weights-profile.md, 1.4): who plays in
 * which group. Individual Swiss only: teams of different strength play in
 * tournaments (divisions) of their own. Pure.
 */
import { groupCountFromConfig, groupLetters, snakeGroupIndex } from "@/lib/stages/groups";

export const SWISS_GROUP_MODES = ["STRENGTH", "MIXED", "MANUAL"] as const;
/** The stronger half in A; equally strong groups; by hand (`Player.group`). */
export type SwissGroupMode = (typeof SWISS_GROUP_MODES)[number];

export interface SwissGroupSetting {
  count: number;
  mode: SwissGroupMode;
}

/** Null: one field, as always. */
export function readSwissGroups(stageConfig: unknown): SwissGroupSetting | null {
  const count = groupCountFromConfig(stageConfig);
  if (count < 2) return null;
  const mode = (stageConfig as { groupMode?: unknown }).groupMode;
  return { count, mode: SWISS_GROUP_MODES.find((m) => m === mode) ?? "STRENGTH" };
}

export interface GroupedPlayer {
  id: string;
  rating: number;
  /** `Player.group`: the letter of the group set by hand. */
  group: string | null;
}

/** Player id → index of the group; null: by hand and not in a group yet. `field` in the order of the starting list. */
export function assignSwissGroups(field: readonly GroupedPlayer[], { count, mode }: SwissGroupSetting): Map<string, number | null> {
  if (mode === "MANUAL") {
    const index = new Map(Array.from({ length: count }, (_, i) => [groupLetters(i), i]));
    return new Map(field.map((p) => [p.id, index.get(p.group?.trim().toUpperCase() ?? "") ?? null]));
  }
  const ranked = [...field].sort((a, b) => b.rating - a.rating);
  // By strength, the first groups take the players left over.
  const size = Math.floor(ranked.length / count);
  const larger = ranked.length % count;
  const blockOf = (i: number) => (i < larger * (size + 1) ? Math.floor(i / (size + 1)) : larger + Math.floor((i - larger * (size + 1)) / size));
  return new Map(ranked.map((p, i) => [p.id, mode === "MIXED" ? snakeGroupIndex(i, count) : blockOf(i)]));
}

/** What keeps the groups from being paired over all `rounds`. */
export interface SwissGroupProblems {
  /** Ids without a group. */
  open: string[];
  /** Groups (index) of fewer than two players. */
  tooSmall: number[];
  /** Groups in which everybody has met everybody before the last round. */
  tooFewForRounds: number[];
}

export function swissGroupProblems(assigned: ReadonlyMap<string, number | null>, count: number, rounds: number): SwissGroupProblems {
  const sizes = Array.from({ length: count }, () => 0);
  const open: string[] = [];
  for (const [id, g] of assigned) {
    if (g === null) open.push(id);
    else sizes[g]++;
  }
  // An even group of n has n - 1 opponents each, an odd one a bye as well.
  const most = (n: number) => (n % 2 === 0 ? n - 1 : n);
  return {
    open,
    tooSmall: sizes.flatMap((n, g) => (n < 2 ? [g] : [])),
    tooFewForRounds: sizes.flatMap((n, g) => (n >= 2 && most(n) < rounds ? [g] : [])),
  };
}
