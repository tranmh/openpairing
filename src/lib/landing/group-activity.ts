import type { ActivityItem } from "./types";

/** Entries of the home page's activity list, over all tournaments. */
export const ACTIVITY_SHOWN = 8;

export interface ActivityGroup {
  tournamentId: string;
  tournamentName: string;
  publicSlug: string;
  items: ActivityItem[];
}

/**
 * The newest `max` entries, gathered under their tournament. Tournaments stand
 * in the order of their newest entry, entries keep the order they came in.
 */
export function groupActivity(items: ActivityItem[], max = ACTIVITY_SHOWN): ActivityGroup[] {
  const groups = new Map<string, ActivityGroup>();
  for (const item of items.slice(0, max)) {
    let group = groups.get(item.tournamentId);
    if (!group) {
      group = {
        tournamentId: item.tournamentId,
        tournamentName: item.tournamentName,
        publicSlug: item.publicSlug,
        items: [],
      };
      groups.set(item.tournamentId, group);
    }
    group.items.push(item);
  }
  return [...groups.values()];
}
