/** What the preview of the "Stages" page computes from the rules and the moves made by hand. Pure, browser-safe. */
import { firstRoundByes, splitStart, type StartBracket } from "@/lib/knockout/split-start";
import { isKnockoutSystem } from "@/lib/tournament-types";
import type { TournamentType } from "@/generated/prisma/client";
import { bySeed, inRule, type Assignment, type PlacedEntrant, type PlaceRule } from "./rules";

/** A way on as the value of a select: "" = eliminated. */
export function wayKey(way: { targetId: string | null; bracket?: StartBracket | null } | null | undefined): string {
  return way?.targetId ? `${way.targetId}:${way.bracket ?? ""}` : "";
}

export function readWay(key: string): Assignment | null {
  if (!key) return null;
  const [targetId, bracket] = key.split(":");
  return { targetId, bracket: bracket === "WINNER" || bracket === "LOSER" ? bracket : null };
}

/** A new rule names the first places without one. */
export function nextRule(rules: readonly PlaceRule[], places: number, targetIds: readonly string[]): PlaceRule {
  const named = (place: number) => rules.some((r) => !r.best && inRule(r, place));
  let from = 1;
  while (from < places && named(from)) from++;
  // Who is out needs no rule: a new one always names a stage.
  const free = targetIds.find((id) => !rules.some((r) => r.targetId === id)) ?? targetIds[0] ?? null;
  return { from, to: from, targetId: free, bracket: null };
}

interface FinalStart {
  id: string;
  type: TournamentType;
  doubleElimination: boolean;
  allUpper: boolean;
  upper: number | null;
}

export interface FinalPreview {
  entrants: PlacedEntrant[];
  /** Double elimination with a split start; null: everybody starts together. */
  split: { upper: Set<string>; lower: Set<string> } | null;
  /** Knockout: without an opponent in the first round. */
  byes: Set<string>;
}

/** Who plays in `final`, in seeding order, with the brackets and byes its first round will have. */
export function previewFinal(final: FinalStart, entrants: readonly PlacedEntrant[], assigned: ReadonlyMap<string, Assignment>): FinalPreview {
  const own = entrants.filter((e) => assigned.get(e.id)?.targetId === final.id).sort(bySeed);
  if (!isKnockoutSystem(final.type)) return { entrants: own, split: null, byes: new Set() };
  const seeded = own.map((e) => ({ id: e.id, koBracket: assigned.get(e.id)?.bracket ?? null }));
  const splits = final.doubleElimination && (!final.allUpper || seeded.some((e) => e.koBracket));
  if (!splits) return { entrants: own, split: null, byes: new Set(firstRoundByes(seeded).map((e) => e.id)) };
  const { upper, lower } = splitStart(seeded, final.upper);
  const ids = (list: typeof seeded) => new Set(list.map((e) => e.id));
  return { entrants: own, split: { upper: ids(upper), lower: ids(lower) }, byes: ids([...firstRoundByes(upper), ...firstRoundByes(lower)]) };
}
