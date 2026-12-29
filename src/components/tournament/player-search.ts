// Fields the in-tournament players table searches against. Kept narrow to
// identity-style fields so a query like "Altbach" or "12345678" is unambiguous;
// rating/numeric columns are sortable and don't belong in a substring search.
export interface PlayerSearchSubject {
  name: string;
  title?: string | null;
  club?: string | null;
  federation?: string | null;
  fideId?: string | null;
  nationalId?: string | null;
  email?: string | null;
  publicRemark?: string | null;
  // Only in the rows of the tournament staff (stripped for read-only viewers).
  staffRemark?: string | null;
}

export function matchesPlayerSearch(
  player: PlayerSearchSubject,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;

  const haystacks: Array<string | null | undefined> = [
    player.name,
    player.title,
    player.club,
    player.federation,
    player.fideId,
    player.nationalId,
    player.email,
    player.publicRemark,
    player.staffRemark,
  ];

  for (const value of haystacks) {
    if (value && value.toLowerCase().includes(needle)) return true;
  }
  return false;
}
