/**
 * The division settings of a tournament's settings PUT
 * (docs/plans/team-leagues.md, Phase 2): the division above
 * (`parentDivisionId`) must be another division of the same season, and not
 * one below it. The field rules (team types only, the ranges) are the form
 * schema's (`src/lib/validations/tournament.ts`).
 *
 * Returns a bare i18n key of `tournamentApi` (the route translates it).
 */
import type { Prisma } from "@/generated/prisma/client";
import { isLeagueDivisionType } from "@/lib/tournament-types";
import { lockTournamentRows } from "@/lib/rounds/lock";
import { parentDivisionProblem, playoffDivisionIsDivision } from "./season";

export const DIVISION_SETTINGS_MESSAGE_KEYS = [
  "divisionParentSelf",
  "divisionParentNotInSeason",
  "divisionParentCycle",
  "divisionPlayoffSelf",
  "divisionPlayoffNotInSeason",
  "divisionPlayoffIsDivision",
  "divisionIsPlayoff",
  "divisionParentIsPlayoff",
] as const;
export type DivisionSettingsMessageKey = (typeof DIVISION_SETTINGS_MESSAGE_KEYS)[number];

const KEY_BY_PROBLEM = {
  PARENT_IS_SELF: "divisionParentSelf",
  PARENT_NOT_IN_SEASON: "divisionParentNotInSeason",
  PARENT_IS_DESCENDANT: "divisionParentCycle",
} as const satisfies Record<string, DivisionSettingsMessageKey>;

type Client = { tournament: Pick<Prisma.TransactionClient["tournament"], "findMany"> };
type Tx = Prisma.TransactionClient;

/** A tournament of a season as the play-off rule reads it. */
export interface SeasonDivisionRow {
  id: string;
  type: string;
  parentDivisionId: string | null;
  playoffDivisionId: string | null;
  leagueLevel: number | null;
  relegationSlots: number | null;
  targetSize: number | null;
  promotionPlayoff: boolean;
  relegationPlayoff: boolean;
}

const SEASON_DIVISION_SELECT = {
  id: true,
  type: true,
  parentDivisionId: true,
  playoffDivisionId: true,
  leagueLevel: true,
  relegationSlots: true,
  targetSize: true,
  promotionPlayoff: true,
  relegationPlayoff: true,
} as const;

/** The fields of the settings `data` that the play-off rule reads. */
type DivisionData = {
  eventId?: string | null;
  parentDivisionId?: string | null;
  playoffDivisionId?: string | null;
  leagueLevel?: number | null;
  relegationSlots?: number | null;
  targetSize?: number | null;
  promotionPlayoff?: boolean;
  relegationPlayoff?: boolean;
};

/**
 * The play-off rule for division `id` of a season (its row as it will be
 * after the write): the play-off division it names, a division naming it as
 * one, and its division above. Pure; the refusal key or null.
 */
export function seasonPlayoffProblem(divisions: readonly SeasonDivisionRow[], id: string): DivisionSettingsMessageKey | null {
  const byId = new Map(divisions.map((d) => [d.id, d]));
  const self = byId.get(id);
  if (!self) return null;
  const playoffOf = (x: string) => divisions.some((d) => d.id !== x && d.playoffDivisionId === x);
  if (self.playoffDivisionId) {
    if (self.playoffDivisionId === id) return "divisionPlayoffSelf";
    const p = byId.get(self.playoffDivisionId);
    if (!p || !isLeagueDivisionType(p.type)) return "divisionPlayoffNotInSeason";
    if (playoffDivisionIsDivision(divisions, p)) return "divisionPlayoffIsDivision";
  }
  if (playoffOf(id) && playoffDivisionIsDivision(divisions, self)) return "divisionIsPlayoff";
  if (self.parentDivisionId && playoffOf(self.parentDivisionId)) return "divisionParentIsPlayoff";
  return null;
}

/** The season's team tournaments with `id`'s row as `data` leaves it (a new tournament: `id` added). */
async function seasonDivisionsAfter(
  client: Client,
  eventId: string,
  id: string,
  data: DivisionData,
  stored: Partial<SeasonDivisionRow> | null,
): Promise<SeasonDivisionRow[]> {
  const rows = (await client.tournament.findMany({ where: { eventId }, select: SEASON_DIVISION_SELECT })) as SeasonDivisionRow[];
  const base: SeasonDivisionRow = {
    id,
    type: stored?.type ?? "RR_TEAM",
    parentDivisionId: null,
    playoffDivisionId: null,
    leagueLevel: null,
    relegationSlots: null,
    targetSize: null,
    promotionPlayoff: false,
    relegationPlayoff: false,
    ...rows.find((r) => r.id === id),
    ...stored,
  };
  const pick = <K extends keyof DivisionData & keyof SeasonDivisionRow>(k: K) =>
    (data[k] !== undefined ? { [k]: data[k] === "" ? null : data[k] } : {}) as Partial<SeasonDivisionRow>;
  const self: SeasonDivisionRow = {
    ...base,
    ...pick("parentDivisionId"),
    ...pick("playoffDivisionId"),
    ...pick("leagueLevel"),
    ...pick("relegationSlots"),
    ...pick("targetSize"),
    ...pick("promotionPlayoff"),
    ...pick("relegationPlayoff"),
  };
  return [...rows.filter((r) => r.id !== id), self];
}

/**
 * The play-off rule on the write a settings PUT or the tournament POST is
 * about to make (a new tournament: `current` null, the season read without
 * it). Returns the refusal key or null.
 */
export async function checkSeasonPlayoffs(
  client: Client,
  current: (Partial<SeasonDivisionRow> & { id: string; eventId: string | null }) | null,
  data: DivisionData & { type?: string },
): Promise<DivisionSettingsMessageKey | null> {
  const eventId = data.eventId !== undefined ? data.eventId : (current?.eventId ?? null);
  if (!eventId) return data.playoffDivisionId ? "divisionPlayoffNotInSeason" : null;
  const id = current?.id ?? "(new)";
  const stored = current ? { ...current, eventId: undefined } : { type: data.type };
  const divisions = await seasonDivisionsAfter(client, eventId, id, data, stored as Partial<SeasonDivisionRow>);
  return seasonPlayoffProblem(divisions, id);
}

/**
 * The locks of a settings PUT that touches a division's links (review
 * finding 16 of Phase 2b), taken before its Tournament update: the
 * Tournament rows of the seasons involved (before and after a move; this
 * tournament included) in ascending id, then their Event rows — the order of
 * every other writer over several tournaments of an event (Tournament rows,
 * then the Event row: `offline/event-sync.ts`). Two PUTs of one season wait
 * for each other at the first row instead of one holding its own row while
 * waiting for the Event the other holds before it clears links on the
 * first's row (40P01). Nothing when no link can change.
 */
export async function lockDivisionSeasons(
  tx: Tx,
  current: { id: string; eventId: string | null } & StoredDivisionLinks,
  data: DivisionData,
): Promise<void> {
  const eventId = data.eventId !== undefined ? data.eventId : current.eventId;
  const moved = eventId !== current.eventId;
  if (neverADivision(current) || (!touchesDivisionLinks(data, current) && !moved)) return;
  const seasons = [...new Set([eventId, current.eventId].filter((e): e is string => Boolean(e)))].sort();
  if (seasons.length === 0) return;
  const members = await tx.tournament.findMany({ where: { eventId: { in: seasons } }, select: { id: true } });
  await lockTournamentRows(tx, [...new Set([current.id, ...members.map((m) => m.id)])]);
  for (const season of seasons) await tx.$queryRaw`SELECT "id" FROM "Event" WHERE "id" = ${season} FOR UPDATE`;
}

const DIVISION_LINK_FIELDS = [
  "parentDivisionId",
  "playoffDivisionId",
  "leagueLevel",
  "relegationSlots",
  "targetSize",
  "promotionPlayoff",
  "relegationPlayoff",
] as const;

/**
 * Whether the write changes a field the division rules read: a field named
 * with its stored value (the settings form sends every field) changes
 * nothing, so an ordinary settings save of a tournament outside any season
 * reads no season rows. A field `current` does not carry counts as changed.
 */
function touchesDivisionLinks(data: DivisionData, current?: StoredDivisionLinks): boolean {
  const norm = (v: unknown) => (v === "" || v === undefined ? null : v);
  return DIVISION_LINK_FIELDS.some(
    (k) => data[k] !== undefined && (!current || !(k in current) || norm(data[k]) !== norm(current[k])),
  );
}

type StoredDivisionLinks = Partial<Pick<SeasonDivisionRow, (typeof DIVISION_LINK_FIELDS)[number]>> & { type?: string };

/**
 * An individual tournament is never a division: it has no links (the form
 * schema refuses them) and no division can name it (`isLeagueDivisionType`),
 * so its settings PUT — a move between events included — reads and locks no
 * season rows.
 */
function neverADivision(current: { type?: string }): boolean {
  return current.type !== undefined && !isLeagueDivisionType(current.type);
}

/**
 * The division-above and play-off rules once more inside the settings
 * transaction, after the update. The seasons involved (before and after a
 * move) were locked before the update (`lockDivisionSeasons`: their
 * Tournament rows, then their Event rows), so two settings PUTs of one season
 * run one after the other and cannot close a cycle or a play-off loop between
 * them; then the parent and the play-off links are checked against the
 * committed tree. A tournament moved to another event (or out of every
 * event) leaves its old season: the divisions that named it as the division
 * above or as their play-off division lose that link in the same transaction
 * (they would point across seasons; their rows are among the locked ones).
 * Returns the refusal key (the caller rolls back) or null.
 */
export async function checkDivisionParentInTx(
  tx: Tx,
  current: { id: string; eventId: string | null; parentDivisionId: string | null } & StoredDivisionLinks,
  data: DivisionData,
): Promise<DivisionSettingsMessageKey | null> {
  const eventId = data.eventId !== undefined ? data.eventId : current.eventId;
  const moved = eventId !== current.eventId;
  if (neverADivision(current) || (!touchesDivisionLinks(data, current) && !moved)) return null;
  if (moved) {
    // The divisions that named it — as the division above, or as their
    // play-off division (Phase 2b) — lose the link: it left their season.
    await tx.tournament.updateMany({ where: { parentDivisionId: current.id }, data: { parentDivisionId: null } });
    await tx.tournament.updateMany({ where: { playoffDivisionId: current.id }, data: { playoffDivisionId: null } });
  }
  if (data.parentDivisionId !== undefined) {
    const refusal = await divisionParentRefusal(tx, { tournamentId: current.id, eventId, parentDivisionId: data.parentDivisionId });
    if (refusal) return refusal;
  }
  // The committed rows (this tournament's update included): no override.
  return checkSeasonPlayoffs(tx, { id: current.id, eventId }, {});
}

/**
 * The division-above rule of the settings PUT on the update `data` it writes:
 * a moved tournament (another event) whose body names no parent loses its
 * stored one (it was a division of the old season); a named parent is
 * checked against the season the tournament is in after the update.
 * Mutates `data`; returns the refusal key or null.
 */
export async function checkDivisionParentUpdate(
  client: Client,
  current: { id: string; eventId: string | null; parentDivisionId: string | null; playoffDivisionId?: string | null } & StoredDivisionLinks,
  data: DivisionData,
): Promise<DivisionSettingsMessageKey | null> {
  const eventId = data.eventId !== undefined ? data.eventId : current.eventId;
  // The play-off division (Phase 2b): cleared by a move to another season.
  if (data.playoffDivisionId === undefined && eventId !== current.eventId && current.playoffDivisionId) data.playoffDivisionId = null;
  if (data.parentDivisionId === undefined) {
    if (eventId !== current.eventId && current.parentDivisionId) data.parentDivisionId = null;
  } else {
    const refusal = await divisionParentRefusal(client, { tournamentId: current.id, eventId, parentDivisionId: data.parentDivisionId });
    if (refusal) return refusal;
  }
  // The play-off rule over the season as this write leaves it.
  if (neverADivision(current) || (!touchesDivisionLinks(data, current) && eventId === current.eventId)) return null;
  return checkSeasonPlayoffs(client, current, data);
}

/**
 * Why `parentDivisionId` cannot be the division above `tournamentId` in the
 * season `eventId` (the event the tournament has after the update), or null.
 * No parent: null. No event: the parent is not in its season.
 */
export async function divisionParentRefusal(
  client: Client,
  args: { tournamentId: string; eventId: string | null; parentDivisionId: string | null },
): Promise<DivisionSettingsMessageKey | null> {
  const { tournamentId, eventId, parentDivisionId } = args;
  if (!parentDivisionId) return null;
  if (parentDivisionId === tournamentId) return KEY_BY_PROBLEM.PARENT_IS_SELF;
  if (!eventId) return KEY_BY_PROBLEM.PARENT_NOT_IN_SEASON;
  const divisions = (
    await client.tournament.findMany({
      where: { eventId },
      select: { id: true, type: true, parentDivisionId: true },
    })
  ).filter((t) => isLeagueDivisionType(t.type));
  const problem = parentDivisionProblem(divisions, tournamentId, parentDivisionId);
  return problem ? KEY_BY_PROBLEM[problem] : null;
}

/**
 * Team leagues, Phase 4: whether a settings change switches league mode
 * (`leagueLineups`) of a division that has rounds — refused
 * (`leagueLineupsLockedAfterRound1`): the matches already paired got their
 * boards one way or the other.
 */
export function leagueLineupsLocked(
  current: { leagueLineups: boolean },
  data: { leagueLineups?: boolean | null },
  roundCount: number,
): boolean {
  return roundCount > 0 && data.leagueLineups !== undefined && data.leagueLineups !== null && data.leagueLineups !== current.leagueLineups;
}
