/**
 * The squad lists of a league season (docs/plans/team-leagues.md, Phase 4):
 * the explained blocks of an entry (after the squad deadline, a deleted
 * entry that already played), the season's clubs and divisions, and the
 * writers. The team-list rules of the SVW WTO (§ 12 (1) / (3)) are in
 * `team-lists.ts`, the change window (§ 12 (2)) in `squad-window.ts`, both
 * applied through `squad-checks.ts`.
 *
 * Squad lists are season data (`SquadEntry.eventId`): online only — the
 * offline binary carries a read-only snapshot per team
 * (`Team.squadSnapshot`, src/lib/league/squad-store.ts). The routes guard
 * them with `requireEventAccess` (the season's owner or the admin tier).
 *
 * Ranks: one list per club and season, ranks 1..n without gaps; a new entry
 * goes after the club's last unless `rank` names its place (the entries from
 * there move down), a deletion closes the gap. Writes lock the club's
 * entries in rank order (`FOR UPDATE`, the one lock of a list) so two edits
 * of one list take turns.
 */
import type { Prisma, SquadEntry } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { isSamePerson } from "@/lib/event/moved-out";
import { REAL_TOURNAMENT } from "@/lib/test-copy";
import { isLeagueDivisionType } from "@/lib/tournament-types";
import { leagueDay } from "./league-time";
import type { SeasonSquadSettings } from "./squad-store";

type Tx = Prisma.TransactionClient;

/** A calendar day of the squad forms as a Date (noon UTC: the same league day everywhere). */
export function dayToDate(v: string | null | undefined): Date | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v.trim() === "") return null;
  const d = v.trim().slice(0, 10);
  return new Date(`${d}T12:00:00.000Z`);
}

/** A birth date of the forms (a year, or a full date) as a Date. */
export function birthDateOf(v: string | null | undefined): Date | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v.trim() === "") return null;
  const t = v.trim();
  return new Date(/^\d{4}$/.test(t) ? `${t}-01-01T00:00:00.000Z` : `${t.slice(0, 10)}T00:00:00.000Z`);
}

/** SQUAD_AFTER_DEADLINE: an entry added after the season's squad deadline (the day itself is in time). */
export function squadDeadlineBlock(season: Pick<SeasonSquadSettings, "squadDeadline">, now: Date, name: string): BlockInstance | null {
  if (!season.squadDeadline || leagueDay(now) <= leagueDay(season.squadDeadline)) return null;
  return {
    code: "SQUAD_AFTER_DEADLINE",
    error: { ns: "leagueApi", key: "squadAfterDeadline" },
    params: { name, deadline: leagueDay(season.squadDeadline) },
  };
}

/** PARTICIPATION_AFTER_DEADLINE: a confirmation after the season's participation deadline. */
export function participationDeadlineBlock(
  season: Pick<SeasonSquadSettings, "participationDeadline">,
  now: Date,
  team: string,
): BlockInstance | null {
  if (!season.participationDeadline || leagueDay(now) <= leagueDay(season.participationDeadline)) return null;
  return {
    code: "PARTICIPATION_AFTER_DEADLINE",
    error: { ns: "leagueApi", key: "participationAfterDeadline" },
    params: { team, deadline: leagueDay(season.participationDeadline) },
  };
}

type Person = Pick<SquadEntry, "name" | "birthDate" | "fideId" | "nationalId" | "pkz" | "dwzIndex" | "email">;
const identityOf = (p: Person) => ({ ...p, userId: null });

/**
 * Whether a club's admins maintain its squad list of the season (final review
 * B3): the director of one of the season's real divisions delegated a team
 * of the club to them (`Team.clubAdminsDelegated`), and the season is not
 * over (no next season rolled over from it — the team officials' grants end
 * the same way, `teamOfficialGrantEnd`). Linking a team to the club alone
 * grants nothing.
 */
export async function clubAdminsDelegatedInSeason(client: Pick<Tx, "event" | "team">, eventId: string, leagueClubId: string): Promise<boolean> {
  const season = await client.event.findUnique({ where: { id: eventId }, select: { nextSeason: { select: { id: true } } } });
  if (!season || season.nextSeason) return false;
  const teams = await client.team.findMany({
    where: { leagueClubId, clubAdminsDelegated: true, tournament: { eventId, ...REAL_TOURNAMENT } },
    select: { tournament: { select: { type: true } } },
  });
  return teams.some((t) => isLeagueDivisionType(t.tournament.type));
}

/** The clubs fielding a team in the season's real divisions (a squad list belongs to one of them). */
export async function seasonClubIds(client: Pick<Tx, "tournament" | "team">, eventId: string): Promise<Set<string>> {
  const divisions = await client.tournament.findMany({ where: { eventId, ...REAL_TOURNAMENT }, select: { id: true, type: true } });
  const ids = divisions.filter((d) => isLeagueDivisionType(d.type)).map((d) => d.id);
  if (ids.length === 0) return new Set();
  const teams = await client.team.findMany({ where: { tournamentId: { in: ids }, leagueClubId: { not: null } }, select: { leagueClubId: true } });
  return new Set(teams.map((t) => t.leagueClubId!));
}

/** Lock a club's list (its entries in rank order) and return it. */
export async function lockClubSquad(tx: Tx, eventId: string, leagueClubId: string): Promise<{ id: string; rank: number }[]> {
  // The club row first (review finding m10): an empty list has no entry row
  // to lock, and two first entries would both take rank 1.
  await tx.$queryRaw`SELECT "id" FROM "LeagueClub" WHERE "id" = ${leagueClubId} FOR UPDATE`;
  return tx.$queryRaw<{ id: string; rank: number }[]>`
    SELECT "id", "rank" FROM "SquadEntry"
    WHERE "eventId" = ${eventId} AND "leagueClubId" = ${leagueClubId}
    ORDER BY "rank" ASC, "createdAt" ASC, "id" ASC
    FOR UPDATE`;
}

/** Write ranks 1..n in the given order (only the rows whose rank changes). */
export async function writeRanks(tx: Tx, ordered: readonly { id: string; rank: number }[]): Promise<void> {
  for (const [i, row] of ordered.entries()) {
    if (row.rank !== i + 1) await tx.squadEntry.update({ where: { id: row.id }, data: { rank: i + 1 } });
  }
}

/**
 * The entry of the same club's list that is the same person (`isSamePerson`;
 * review finding m10: one person, one place on a club's list), or null.
 */
export function samePersonOnList(
  person: Person,
  list: readonly (Person & { id: string })[],
  excludeId?: string,
): (Person & { id: string }) | null {
  return list.find((o) => o.id !== excludeId && isSamePerson(identityOf(o), identityOf(person))) ?? null;
}

/**
 * Whether a squad entry has a played board in a division (its record stays:
 * the entry cannot be deleted). The players are read in the season's
 * divisions only (review finding m10: by `tournamentId` first, as every read
 * of the migration).
 */
export async function entryFielded(client: Pick<Tx, "player" | "boardPairing" | "tournament">, entryId: string, eventId: string): Promise<boolean> {
  const divisions = await client.tournament.findMany({ where: { eventId }, select: { id: true } });
  if (divisions.length === 0) return false;
  const players = await client.player.findMany({
    where: { tournamentId: { in: divisions.map((d) => d.id) }, squadEntryId: entryId },
    select: { id: true },
  });
  if (players.length === 0) return false;
  const ids = players.map((p) => p.id);
  const board = await client.boardPairing.findFirst({
    where: { OR: [{ whitePlayerId: { in: ids } }, { blackPlayerId: { in: ids } }] },
    select: { id: true },
  });
  return board !== null;
}

/** SQUAD_ENTRY_FIELDED (class ii): the entry played; end its validity instead. */
export function entryFieldedBlock(name: string): BlockInstance {
  return { code: "SQUAD_ENTRY_FIELDED", error: { ns: "leagueApi", key: "squadEntryFielded" }, params: { name } };
}

/**
 * Phase 5 review M3 — the facts of a squad entry the director's decision is
 * about: the person (every identity key `isSamePerson` reads), the team it is
 * a regular of and the one it is a reserve of with its place there, the
 * guest flag, the validity and the rank (board order).
 * A club admin's change to one of them on a decided entry (APPROVED or
 * REJECTED) puts it back to PENDING: the director decides again what was
 * changed. Ratings, title, sex and federation are display facts the lineup
 * rules do not judge an entry by, so they change nothing.
 */
export const SQUAD_DECISION_FIELDS = [
  "name",
  "birthDate",
  "fideId",
  "nationalId",
  "pkz",
  "dwzIndex",
  "email",
  "teamNumber",
  "reserveTeamNumber",
  "reserveRank",
  "isGuest",
  "validFrom",
  "validUntil",
  "rank",
] as const;
export type SquadDecisionField = (typeof SQUAD_DECISION_FIELDS)[number];

type DecisionFacts = Partial<Record<SquadDecisionField, string | number | boolean | Date | null>>;

const factValue = (v: DecisionFacts[SquadDecisionField]) => (v instanceof Date ? v.getTime() : (v ?? null));

/** The decision fields whose value differs between `before` and `after` (only the fields `after` names). */
export function changedDecisionFields(before: DecisionFacts, after: DecisionFacts): SquadDecisionField[] {
  return SQUAD_DECISION_FIELDS.filter((f) => f in after && factValue(after[f]) !== factValue(before[f]));
}

/**
 * What a club admin's change does to an entry's decision: a decided entry
 * (APPROVED / REJECTED) whose decision facts changed goes back to PENDING
 * (approval stamps cleared); a PENDING entry stays PENDING; nothing changed
 * keeps the decision. The director's own edits never pass through here (the
 * director decides with `status`).
 */
export function clubAdminDecisionReset(
  status: "PENDING" | "APPROVED" | "REJECTED",
  changed: readonly SquadDecisionField[],
): { status: "PENDING"; approvedAt: null; approvedById: null } | null {
  if (changed.length === 0 || status === "PENDING") return null;
  return { status: "PENDING", approvedAt: null, approvedById: null };
}
