/**
 * League clubs and their teams (docs/plans/team-leagues.md, Phase 2).
 *
 * A team plays for a club (`Team.leagueClubId`) under a number within it
 * (`Team.clubTeamNumber`: 1 = "I", 2 = "II", …). The number is unique per club
 * and season (a season spans several division tournaments, so no database key
 * holds it): `clubTeamNumberConflict` decides it for the writers.
 *
 * Pure: no database access.
 */

/** The largest team number of a club (no club fields 30 teams in one season). */
export const MAX_CLUB_TEAM_NUMBER = 30;

const ROMAN: readonly [number, string][] = [
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];

/** 1 → "I", 2 → "II", 4 → "IV", 14 → "XIV" (1..39; anything else as digits). */
export function romanNumeral(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 39) return String(n);
  let rest = n;
  let out = "";
  for (const [value, glyph] of ROMAN) {
    while (rest >= value) {
      out += glyph;
      rest -= value;
    }
  }
  return out;
}

/**
 * The display name of a club's team: "SK Wernau II" (the club's short name
 * when it has one); the number shows from team 1 on ("SK Wernau I"), as the
 * leagues print it. No number: the club's name alone.
 */
export function clubTeamDisplayName(
  club: { name: string; shortName?: string | null },
  clubTeamNumber: number | null | undefined,
): string {
  const base = (club.shortName?.trim() || club.name).trim();
  if (!clubTeamNumber) return base;
  return `${base} ${romanNumeral(clubTeamNumber)}`;
}

export interface SeasonClubTeam {
  teamId: string;
  tournamentId: string;
  leagueClubId: string | null;
  clubTeamNumber: number | null;
}

/**
 * The team of the season that already holds `clubTeamNumber` of the club, or
 * null: a team with no club or no number never conflicts; the team itself
 * (same `teamId`) is ignored.
 */
export function clubTeamNumberConflict(
  seasonTeams: readonly SeasonClubTeam[],
  candidate: { teamId: string; leagueClubId: string | null; clubTeamNumber: number | null },
): SeasonClubTeam | null {
  if (!candidate.leagueClubId || !candidate.clubTeamNumber) return null;
  return (
    seasonTeams.find(
      (t) =>
        t.teamId !== candidate.teamId &&
        t.leagueClubId === candidate.leagueClubId &&
        t.clubTeamNumber === candidate.clubTeamNumber,
    ) ?? null
  );
}

/** The next free team number of a club in the season (1 when it has none yet). */
export function nextClubTeamNumber(seasonTeams: readonly SeasonClubTeam[], leagueClubId: string): number {
  const used = new Set(
    seasonTeams.filter((t) => t.leagueClubId === leagueClubId && t.clubTeamNumber).map((t) => t.clubTeamNumber as number),
  );
  let n = 1;
  while (used.has(n)) n++;
  return n;
}
