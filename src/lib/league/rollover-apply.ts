/**
 * The writer of the season rollover (docs/plans/team-leagues.md, Phase 2):
 * creates the next season from a plan without refusals — the event (kind
 * LEAGUE_SEASON, linked to this season by `previousSeasonId`), one division
 * tournament per division (its settings through the shared cloneable set, its
 * configuration rows through `copyTournamentConfigRows`, its place in the
 * Ligenplan mapped to the new divisions) and the teams with their club link.
 * No rounds, no players, no stage pipeline: the new divisions start in SETUP.
 * Each team's participation is unconfirmed (`participationConfirmedAt` null:
 * the club enters it again, SVW WTO § 6 (3)); the clubs' squad lists are
 * carried as PENDING entries (`carrySquads`, league WTO port, phase 6).
 *
 * Owners: the new season belongs to the source season's owner, each new
 * division to its source division's owner, with the source division's
 * collaborators (the director who runs the rollover may be a collaborator or
 * an admin, not the owner of everything). An audit entry per division (the
 * source: TOURNAMENT_COPIED, the new one: TOURNAMENT_CREATED, both with the
 * rollover in `meta`), in this transaction. No backup: the rollover creates
 * rows only, as the copy route does (which takes none either).
 *
 * Creates rows only; changes nothing of the season it rolls over. Takes `tx`.
 */
import type { Prisma } from "@/generated/prisma/client";
import { cloneTournamentFields } from "@/lib/tournament-cloneable-fields";
import { copyTournamentConfigRows, TOURNAMENT_CONFIG_INCLUDE } from "@/lib/tournament-copy-config";
import { logAudit, userActor } from "@/lib/audit";
import { deriveSlug } from "@/lib/slug";
import type { RolloverPlan } from "./rollover";
import { playoffDivisionIsDivision } from "./season";
import { newRowId } from "@/lib/row-id";

type Tx = Prisma.TransactionClient;

export interface ApplyRolloverArgs {
  sourceEventId: string;
  plan: RolloverPlan;
  next: { name: string; seasonLabel: string | null; publicSlug: string };
  userId: string;
  /**
   * Phase 5 review m22: the team officials (captain, deputy, mail
   * recipients) follow their team into the next season — each next-season
   * team is the copy of one team of this season (same club and club number),
   * so its officials are granted there too (`TeamOfficial` rows copied; the
   * old season's grants stay, read-only by `teamOfficialGrantEnd`). Off: every
   * captain is invited again. A plain tournament copy never carries officials.
   */
  carryOfficials?: boolean;
  /**
   * League WTO port, phase 6: each club's squad list of this season is
   * carried into the next one (clubs with a team in it) — every entry not
   * REJECTED as a PENDING entry in the same order, with its identity,
   * ratings, contact e-mail, guest flag, team number and reserve place (a
   * number no team of the club has next season is cleared). The validity
   * dates and the approval are this season's: not carried. The director
   * approves the lists again.
   */
  carrySquads?: boolean;
}

export interface AppliedRollover {
  eventId: string;
  /** Source division id → the new division's id. */
  divisions: Record<string, string>;
  /** The team officials granted on the next season's teams (`carryOfficials`). */
  officialsCarried: number;
  /** The squad entries carried (`carrySquads`). */
  squadEntriesCarried: number;
}

/** Thrown when the season changed between the plan and the write (the route answers 409). */
export class RolloverStateChangedError extends Error {
  constructor(reason: string) {
    super(`season rollover: ${reason}`);
    this.name = "RolloverStateChangedError";
  }
}

export async function applySeasonRollover(tx: Tx, args: ApplyRolloverArgs): Promise<AppliedRollover> {
  const { plan } = args;
  if (plan.refusals.length > 0) throw new RolloverStateChangedError("the plan has refusals");

  // The source event first (the event row before its tournaments), then the
  // facts the plan relied on, under that lock: no next season yet, every
  // division still finished with the teams it was planned with.
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Event" WHERE "id" = ${args.sourceEventId} FOR UPDATE`;
  if (locked.length === 0) throw new RolloverStateChangedError("the season was deleted");
  const source = await tx.event.findUnique({
    where: { id: args.sourceEventId },
    select: {
      description: true,
      location: true,
      latitude: true,
      longitude: true,
      organizer: true,
      website: true,
      email: true,
      createdById: true,
      kind: true,
      nextSeason: { select: { id: true } },
    },
  });
  if (!source || source.nextSeason) throw new RolloverStateChangedError("the season was rolled over meanwhile");
  if (source.kind !== "LEAGUE_SEASON") throw new RolloverStateChangedError("the event is no season any more");

  const sourceIds = plan.divisions.map((d) => d.sourceId);
  const tournaments = await tx.tournament.findMany({
    where: { id: { in: sourceIds }, eventId: args.sourceEventId },
    include: {
      ...TOURNAMENT_CONFIG_INCLUDE,
      teams: { select: { id: true } },
      collaborators: { select: { userId: true, permission: true } },
    },
  });
  const byId = new Map(tournaments.map((t) => [t.id, t]));
  for (const d of plan.divisions) {
    const t = byId.get(d.sourceId);
    if (!t || t.status !== "COMPLETED" || t.teams.length !== d.sizeBefore) {
      throw new RolloverStateChangedError(`division ${d.sourceId} changed`);
    }
  }
  await recheckPlayoffDivisions(tx, args.sourceEventId, plan);

  const event = await tx.event.create({
    data: {
      name: args.next.name,
      publicSlug: args.next.publicSlug,
      kind: "LEAGUE_SEASON",
      seasonLabel: args.next.seasonLabel,
      previousSeasonId: args.sourceEventId,
      description: source.description,
      location: source.location,
      latitude: source.latitude,
      longitude: source.longitude,
      organizer: source.organizer,
      website: source.website,
      email: source.email,
      createdById: source.createdById,
    },
    select: { id: true },
  });

  const divisions: Record<string, string> = {};
  /** This season's team id → its copy in the next season. */
  const teamCopies = new Map<string, string>();
  for (const d of plan.divisions) {
    const t = byId.get(d.sourceId)!;
    const created = await tx.tournament.create({
      data: {
        ...cloneTournamentFields(t),
        name: d.name,
        status: "SETUP",
        // Last season's dates are no dates of the next one.
        dateFrom: null,
        dateTo: null,
        cutoffDate: null,
        publicSlug: deriveSlug(t.publicSlug, args.next.seasonLabel ?? "next"),
        eventId: event.id,
        createdById: t.createdById,
      },
      select: { id: true, name: true },
    });
    divisions[d.sourceId] = created.id;
    if (t.collaborators.length > 0) {
      await tx.tournamentCollaborator.createMany({
        data: t.collaborators.map((c) => ({ tournamentId: created.id, userId: c.userId, permission: c.permission })),
      });
    }
    const rollover = { seasonRollover: true, sourceEventId: args.sourceEventId, newEventId: event.id };
    await logAudit(
      {
        tournamentId: t.id,
        actor: userActor(args.userId),
        type: "TOURNAMENT_COPIED",
        entity: { type: "tournament", id: t.id },
        meta: { newTournamentId: created.id, newName: created.name, ...rollover },
      },
      tx,
    );
    await logAudit(
      {
        tournamentId: created.id,
        actor: userActor(args.userId),
        type: "TOURNAMENT_CREATED",
        entity: { type: "tournament", id: created.id },
        meta: { copiedFrom: t.id, name: created.name, ...rollover },
      },
      tx,
    );
    await copyTournamentConfigRows(tx, t, created.id, { roundSchedules: false });
    if (d.teams.length > 0) {
      const ids = d.teams.map((team) => {
        const id = newRowId();
        teamCopies.set(team.id, id);
        return id;
      });
      await tx.team.createMany({
        data: d.teams.map((team, i) => ({
          id: ids[i],
          tournamentId: created.id,
          name: team.name,
          shortName: team.shortName,
          leagueClubId: team.leagueClubId,
          // SVW WTO § 7 (5): a joint team's confirmation carries over to the next season.
          secondLeagueClubId: team.secondLeagueClubId ?? null,
          clubTeamNumber: team.clubTeamNumber,
          // Final review B3: the director's delegation to the club's admins goes with the officials.
          clubAdminsDelegated: args.carryOfficials === true && team.clubAdminsDelegated === true,
          // Each season the team is entered again (SVW WTO § 6 (3); confirmed by its officials).
          participationConfirmedAt: null,
          startingRank: i + 1,
        })),
      });
    }
  }

  // The Ligenplan of the new season: each division under the copy of its parent.
  for (const d of plan.divisions) {
    if (!d.parentSourceId) continue;
    const parent = divisions[d.parentSourceId];
    if (parent) await tx.tournament.update({ where: { id: divisions[d.sourceId] }, data: { parentDivisionId: parent } });
  }

  let officialsCarried = 0;
  if (args.carryOfficials && teamCopies.size > 0) {

    const officials = await tx.teamOfficial.findMany({
      where: { teamId: { in: [...teamCopies.keys()] } },
      select: { teamId: true, userId: true, role: true },
    });
    if (officials.length > 0) {
      const res = await tx.teamOfficial.createMany({
        data: officials.map((o) => ({ teamId: teamCopies.get(o.teamId)!, userId: o.userId, role: o.role, createdById: args.userId })),
        skipDuplicates: true,
      });
      officialsCarried = res.count;
    }
  }

  const squadEntriesCarried = args.carrySquads ? await carrySquadLists(tx, args.sourceEventId, event.id, plan) : 0;

  return { eventId: event.id, divisions, officialsCarried, squadEntriesCarried };
}

/**
 * The clubs' squad lists into the next season (`carrySquads`): the clubs with
 * a team in it, their entries not REJECTED in rank order, renumbered 1..n,
 * PENDING. A team number (regular or reserve) the club fields no team with
 * next season is cleared (with the reserve's place).
 */
async function carrySquadLists(tx: Tx, sourceEventId: string, eventId: string, plan: RolloverPlan): Promise<number> {
  const numbers = new Map<string, Set<number>>();
  for (const d of plan.divisions) {
    for (const t of d.teams) {
      if (!t.leagueClubId) continue;
      const set = numbers.get(t.leagueClubId) ?? new Set<number>();
      if (t.clubTeamNumber !== null) set.add(t.clubTeamNumber);
      numbers.set(t.leagueClubId, set);
    }
  }
  if (numbers.size === 0) return 0;
  const entries = await tx.squadEntry.findMany({
    where: { eventId: sourceEventId, leagueClubId: { in: [...numbers.keys()] }, status: { not: "REJECTED" } },
    orderBy: [{ leagueClubId: "asc" }, { rank: "asc" }],
    select: {
      leagueClubId: true,
      name: true,
      birthDate: true,
      fideId: true,
      nationalId: true,
      pkz: true,
      dwzIndex: true,
      email: true,
      title: true,
      federation: true,
      sex: true,
      ratingNational: true,
      ratingInternational: true,
      teamNumber: true,
      reserveTeamNumber: true,
      reserveRank: true,
      isGuest: true,
    },
  });
  if (entries.length === 0) return 0;
  const rankOf = new Map<string, number>();
  const res = await tx.squadEntry.createMany({
    data: entries.map((e) => {
      const fielded = numbers.get(e.leagueClubId)!;
      const rank = (rankOf.get(e.leagueClubId) ?? 0) + 1;
      rankOf.set(e.leagueClubId, rank);
      const reserve = e.reserveTeamNumber !== null && fielded.has(e.reserveTeamNumber);
      return {
        ...e,
        eventId,
        rank,
        teamNumber: e.teamNumber !== null && fielded.has(e.teamNumber) ? e.teamNumber : null,
        reserveTeamNumber: reserve ? e.reserveTeamNumber : null,
        reserveRank: reserve ? e.reserveRank : null,
        status: "PENDING" as const,
        lateEntry: false,
      };
    }),
  });
  return res.count;
}

/**
 * The play-off divisions under the Event lock (review finding 4 of Phase 2b):
 * the season names the same ones the plan left out of the next season, and
 * each still stands outside the division tree (`playoffDivisionIsDivision`).
 * A settings change meanwhile (a play-off division given a level, a division
 * named as play-off division) would make the plan drop a regular division.
 */
async function recheckPlayoffDivisions(tx: Tx, eventId: string, plan: RolloverPlan): Promise<void> {
  const season = await tx.tournament.findMany({
    where: { eventId },
    select: {
      id: true,
      parentDivisionId: true,
      playoffDivisionId: true,
      leagueLevel: true,
      relegationSlots: true,
      targetSize: true,
      promotionPlayoff: true,
      relegationPlayoff: true,
    },
  });
  const named = new Set(season.map((t) => t.playoffDivisionId).filter((id): id is string => Boolean(id)));
  const planned = new Set(plan.playoffDivisions.map((p) => p.sourceId));
  const same = named.size === planned.size && [...named].every((id) => planned.has(id));
  const plain = season.filter((t) => named.has(t.id)).every((t) => !playoffDivisionIsDivision(season, t));
  if (!same || !plain) throw new RolloverStateChangedError("the play-off divisions changed");
}
