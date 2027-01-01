import { db } from "@/lib/db";
import { groupWamPlayers } from "./group-order";

export interface WamGroupView {
  /** Every group of the WAM, in the WAM group order. */
  groups: string[];
  /** The group asked for by `?group=`; null: all groups. */
  selected: string | null;
}

/** `?group=` of a WAM page. A name no group has shows all groups. */
export function wamGroupView(players: readonly { group: string | null }[], param: string | undefined): WamGroupView {
  const groups = groupWamPlayers(players).map((g) => g.label);
  return { groups, selected: param !== undefined && groups.includes(param) ? param : null };
}

/** The same for groups whose names are known already (a Swiss or round robin in groups). */
export function groupViewOf(groups: string[], param: string | undefined): WamGroupView {
  return { groups, selected: param !== undefined && groups.includes(param) ? param : null };
}

export async function loadWamGroupView(tournamentId: string, param: string | undefined): Promise<WamGroupView> {
  return wamGroupView(await db.player.findMany({ where: { tournamentId }, select: { group: true } }), param);
}

/** `items` of the group on show, or all of them. */
export function inGroupOnShow<T>(items: readonly T[], view: WamGroupView | null, groupOf: (item: T) => string | null): T[] {
  return view?.selected ? items.filter((item) => groupOf(item) === view.selected) : [...items];
}
