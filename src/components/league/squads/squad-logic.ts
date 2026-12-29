/**
 * The pure decisions of the squad list editor (docs/plans/team-leagues.md,
 * Phase 4): a club's entries in rank order, a move up / down, the form
 * values of an entry and the request body they make, the appearances of an
 * entry per club team.
 */
import type { SeasonSquadsJson } from "@/lib/league/squad-route";
import type { SquadSettings, SquadSettingsFormValues } from "@/lib/validations/lineup";

export type SquadEntryJson = SeasonSquadsJson["entries"][number];

/** A club's entries in rank order. */
export function clubEntries(json: SeasonSquadsJson, clubId: string): SquadEntryJson[] {
  return json.entries.filter((e) => e.leagueClubId === clubId).sort((a, b) => a.rank - b.rank);
}

/** The ids in their new order after moving one entry by `delta` (null: no move). */
export function movedOrder(ids: readonly string[], id: string, delta: -1 | 1): string[] | null {
  const i = ids.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  const out = [...ids];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** The entry form's values (strings for the inputs, "" = empty). */
export interface SquadEntryFormValues {
  name: string;
  birthDate: string;
  fideId: string;
  nationalId: string;
  ratingNational: string;
  /** "" = regular of no team, else the club team number. */
  teamNumber: string;
  /** "" = reserve of no team, else the club team number (SVW WTO § 12 (3)). */
  reserveTeamNumber: string;
  /** "" = after the team's reserves. */
  reserveRank: string;
  isGuest: boolean;
  validFrom: string;
  validUntil: string;
}

export const EMPTY_ENTRY_FORM: SquadEntryFormValues = {
  name: "",
  birthDate: "",
  fideId: "",
  nationalId: "",
  ratingNational: "",
  teamNumber: "",
  reserveTeamNumber: "",
  reserveRank: "",
  isGuest: false,
  validFrom: "",
  validUntil: "",
};

export function entryFormValues(e: SquadEntryJson): SquadEntryFormValues {
  return {
    name: e.name,
    birthDate: e.birthDate?.slice(0, 10) ?? "",
    fideId: e.fideId ?? "",
    nationalId: e.nationalId ?? "",
    ratingNational: e.ratingNational ? String(e.ratingNational) : "",
    teamNumber: e.teamNumber === null ? "" : String(e.teamNumber),
    reserveTeamNumber: e.reserveTeamNumber === null ? "" : String(e.reserveTeamNumber),
    reserveRank: e.reserveRank === null ? "" : String(e.reserveRank),
    isGuest: e.isGuest,
    validFrom: e.validFrom?.slice(0, 10) ?? "",
    validUntil: e.validUntil?.slice(0, 10) ?? "",
  };
}

const text = (v: string) => (v.trim() === "" ? null : v.trim());
const int = (v: string) => (v.trim() === "" ? null : Number.parseInt(v, 10));

/** The request body of the form's values (create and change alike). */
export function entryBody(v: SquadEntryFormValues) {
  return {
    name: v.name.trim(),
    birthDate: text(v.birthDate),
    fideId: text(v.fideId),
    nationalId: text(v.nationalId),
    ratingNational: int(v.ratingNational) ?? 0,
    teamNumber: int(v.teamNumber),
    reserveTeamNumber: int(v.reserveTeamNumber),
    reserveRank: int(v.reserveRank),
    isGuest: v.isGuest,
    validFrom: text(v.validFrom),
    validUntil: text(v.validUntil),
  };
}

/** One club team's list (SVW WTO § 12 (1)): its regulars in club-rank order, then its reserves by reserve place. */
export function teamListEntries(entries: readonly SquadEntryJson[], teamNumber: number): SquadEntryJson[] {
  const live = entries.filter((e) => e.status !== "REJECTED");
  const regulars = live.filter((e) => e.teamNumber === teamNumber).sort((a, b) => a.rank - b.rank);
  const reserves = live
    .filter((e) => e.reserveTeamNumber === teamNumber)
    .sort((a, b) => (a.reserveRank ?? 999) - (b.reserveRank ?? 999) || a.rank - b.rank);
  return [...regulars, ...reserves];
}

/** "II: 3 · III: 1" — an entry's appearances per club team (by team number). */
export function appearancesText(byTeam: Record<number, number>): string {
  return Object.entries(byTeam)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([team, n]) => `${team}: ${n}`)
    .join(" · ");
}


export function settingsFormValues(s: SeasonSquadsJson["season"]): SquadSettingsFormValues {
  return {
    squadDeadline: s.squadDeadline ?? "",
    participationDeadline: s.participationDeadline ?? "",
  };
}

export function settingsBody(v: SquadSettingsFormValues): SquadSettings {
  return {
    squadDeadline: text(v.squadDeadline),
    participationDeadline: text(v.participationDeadline),
  };
}
