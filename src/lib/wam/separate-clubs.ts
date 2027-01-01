/**
 * Keeps players of one club out of the same WAM group: players of neighbouring
 * groups change places. Nobody ends more than one group away from the group
 * their rating gave them; of the swaps that help, the one with the smallest
 * rating difference is made. What no swap can solve stays
 * (`detectClubConflicts` names it). Pure, browser-safe.
 */
export interface ClubPlayer {
  id: string;
  /** The rating the draw sorts by (with the boost). */
  rating: number;
  club: string;
}

interface Swap {
  upper: number;
  a: number;
  b: number;
  gain: number;
  difference: number;
}

export function clubKey(club: string | null | undefined): string {
  return (club ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function separateClubs(groups: readonly (readonly string[])[], players: readonly ClubPlayer[]): string[][] {
  const of = new Map(players.map((p) => [p.id, { rating: p.rating, club: clubKey(p.club) }]));
  const home = new Map(groups.flatMap((ids, g) => ids.map((id) => [id, g] as const)));
  const seats = groups.map((ids) => [...ids]);

  const clashes = (id: string, group: number, without: string) => {
    const club = of.get(id)!.club;
    return club === "" ? 0 : seats[group].filter((other) => other !== without && other !== id && of.get(other)!.club === club).length;
  };
  /** Every allowed swap between the groups `from`..`to`. `gain`: clashing pairs less. */
  const swaps = (from: number, to: number): Swap[] => {
    const found: Swap[] = [];
    for (let upper = Math.max(0, from); upper < Math.min(seats.length - 1, to); upper++) {
      seats[upper].forEach((x, a) => {
        if (Math.abs(upper + 1 - home.get(x)!) > 1) return;
        seats[upper + 1].forEach((y, b) => {
          if (Math.abs(upper - home.get(y)!) > 1) return;
          const before = clashes(x, upper, x) + clashes(y, upper + 1, y);
          const after = clashes(x, upper + 1, y) + clashes(y, upper, x);
          found.push({ upper, a, b, gain: before - after, difference: Math.abs(of.get(x)!.rating - of.get(y)!.rating) });
        });
      });
    }
    return found;
  };
  const apply = ({ upper, a, b }: Swap) => {
    [seats[upper][a], seats[upper + 1][b]] = [seats[upper + 1][b], seats[upper][a]];
  };
  const closest = (list: Swap[]) => list.filter((s) => s.gain > 0).reduce<Swap | null>((best, s) => (best === null || s.difference < best.difference ? s : best), null);

  for (;;) {
    const single = closest(swaps(0, seats.length - 1));
    if (single) {
      apply(single);
      continue;
    }
    // No single swap helps: two in a row near a clash (one makes room for the other).
    let pair: { first: Swap; second: Swap; difference: number } | null = null;
    for (let g = 0; g < seats.length; g++) {
      if (!seats[g].some((id) => clashes(id, g, id) > 0)) continue;
      for (const first of swaps(g - 2, g + 2)) {
        apply(first);
        for (const second of swaps(g - 2, g + 2)) {
          const difference = first.difference + second.difference;
          if (first.gain + second.gain > 0 && (pair === null || difference < pair.difference)) pair = { first, second, difference };
        }
        apply(first);
      }
    }
    if (!pair) break;
    apply(pair.first);
    apply(pair.second);
  }
  return seats.map((ids) => ids.sort((a, b) => of.get(b)!.rating - of.get(a)!.rating));
}
