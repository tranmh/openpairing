/**
 * Which member a tournament player is (docs/plans/club-rating.md): an admin's
 * assignment first, then the account, the FIDE id, the national id and last
 * the name — each only when it fits exactly one member, so a namesake is
 * never guessed. Pure.
 */
export interface MemberIdentity {
  id: string;
  name: string;
  userId: string | null;
  fideId: string | null;
  nationalId: string | null;
}
export interface PlayerIdentity {
  id: string;
  name: string;
  userId: string | null;
  fideId: string | null;
  nationalId: string | null;
}

/** "Müller, Hans" and "hans müller" are one name. */
export function nameKey(name: string): string {
  return name.normalize("NFKC").toLocaleLowerCase("de").split(/[\s,]+/).filter(Boolean).sort().join(" ");
}

export function matchMembers(
  players: readonly PlayerIdentity[],
  members: readonly MemberIdentity[],
  /** playerId → memberId; null = the admin said "no member". */
  assigned: ReadonlyMap<string, string | null>,
): Map<string, string> {
  const known = new Set(members.map((m) => m.id));
  const keys: ((x: MemberIdentity | PlayerIdentity) => string | null)[] = [
    (x) => x.userId,
    (x) => x.fideId?.trim() || null,
    (x) => x.nationalId?.trim() || null,
    (x) => nameKey(x.name) || null,
  ];
  const result = new Map<string, string>();
  for (const player of players) {
    const manual = assigned.get(player.id);
    if (manual === null) continue;
    if (manual && known.has(manual)) {
      result.set(player.id, manual);
      continue;
    }
    for (const key of keys) {
      const own = key(player);
      if (!own) continue;
      const fits = members.filter((m) => key(m) === own);
      if (fits.length === 0) continue;
      if (fits.length === 1) result.set(player.id, fits[0].id);
      break;
    }
  }
  // Two players that automatically fit the same member (namesakes): neither.
  const count = new Map<string, number>();
  for (const id of result.values()) count.set(id, (count.get(id) ?? 0) + 1);
  for (const [playerId, memberId] of result) {
    if (count.get(memberId)! > 1 && assigned.get(playerId) !== memberId) result.delete(playerId);
  }
  return result;
}
