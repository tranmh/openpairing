/**
 * The shared steps of the squad-list routes (docs/plans/team-leagues.md,
 * Phase 4): the season (404 / 400 not a league season), the JSON of a
 * season's lists (clubs with their teams, entries with appearances), and
 * the season's settings as JSON.
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import type { Session } from "next-auth";
import type { Prisma } from "@/generated/prisma/client";
import { requireClubOfficialAccess, requireEventAccess } from "@/lib/auth-helpers";
import { clubAdminsDelegatedInSeason } from "./squad-apply";
import { db } from "@/lib/db";
import { blocked, blockTranslator, exit } from "@/lib/api/route";
import { BLOCK_STATUS, blockBody, type BlockInstance } from "@/lib/blocks/response";
import { REAL_TOURNAMENT } from "@/lib/test-copy";
import { isLeagueDivisionType } from "@/lib/tournament-types";
import { loadSeasonAppearances, NO_APPEARANCES } from "./lineup-load";
import { teamsLabeller, type SquadRuleContext } from "./squad-checks";
import { readDivisionSquadRules, regularsPerTeam } from "./squad-rules";
import { teamListOf, type TeamRef } from "./team-lists";
import { divisionStarted, squadChangeWindow } from "./squad-window";
import { loadSeasonSquads, loadSeasonSquadSettings, squadListEntryOf, type SeasonSquadSettings } from "./squad-store";

/** The season of a squad route, or the route's 404 / 400. */
export async function requireSquadSeason(id: string, client: Pick<typeof db, "event"> = db): Promise<SeasonSquadSettings> {
  const season = await loadSeasonSquadSettings(client, id);
  if (!season) {
    const tL = await getTranslations("leagueApi");
    const exists = await client.event.findUnique({ where: { id }, select: { id: true } });
    exit(NextResponse.json({ error: tL(exists ? "notALeagueSeason" : "seasonNotFound") }, { status: exists ? 400 : 404 }));
  }
  return season!;
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function squadSettingsJson(s: SeasonSquadSettings) {
  return {
    squadDeadline: day(s.squadDeadline),
    participationDeadline: day(s.participationDeadline),
  };
}

/** The season's lists: its clubs (with their teams per division), the entries (one club, or all) with appearances. */
export async function seasonSquadsJson(client: Prisma.TransactionClient, season: SeasonSquadSettings, clubId?: string) {
  const divisions = (
    await client.tournament.findMany({
      where: { eventId: season.id, ...REAL_TOURNAMENT },
      select: {
        id: true,
        name: true,
        type: true,
        rounds: true,
        boardCount: true,
        leagueLevel: true,
        leagueLineups: true,
        leagueSquadRules: true,
        roundsList: { select: { roundNumber: true, status: true } },
        roundSchedules: { select: { roundNumber: true, dateTime: true } },
      },
      orderBy: [{ leagueLevel: "asc" }, { name: "asc" }],
    })
  ).filter((d) => isLeagueDivisionType(d.type));
  const teams = divisions.length
    ? await client.team.findMany({
        where: { tournamentId: { in: divisions.map((d) => d.id) }, leagueClubId: { not: null } },
        select: { id: true, name: true, tournamentId: true, leagueClubId: true, secondLeagueClubId: true, clubTeamNumber: true, participationConfirmedAt: true, active: true },
        orderBy: [{ clubTeamNumber: "asc" }, { name: "asc" }],
      })
    : [];
  const clubIds = [...new Set(teams.map((t) => t.leagueClubId!))];
  const clubs = await client.leagueClub.findMany({ where: { id: { in: clubIds } }, select: { id: true, name: true, shortName: true }, orderBy: { name: "asc" } });
  const divisionName = new Map(divisions.map((d) => [d.id, d.name]));
  const now = new Date();
  // Each division's list rules and change window (league WTO port, phases 2–3), for the editor's counters.
  const divisionRules = new Map(
    divisions.map((d) => {
      const rules = readDivisionSquadRules(d.leagueSquadRules);
      const started = divisionStarted(d.roundsList);
      const window = started ? squadChangeWindow(rules.changeWindow, { totalRounds: d.rounds, rounds: d.roundsList, schedule: d.roundSchedules }, now) : { open: true as const };
      return [d.id, { rules, started, window, boardCount: d.boardCount }];
    }),
  );
  const rows = await loadSeasonSquads(client, season.id, clubId);
  const appearances = await loadSeasonAppearances(client, { scope: "season", tournamentIds: divisions.map((d) => d.id) }, rows.map((r) => r.id));
  return {
    season: { id: season.id, ...squadSettingsJson(season) },
    divisions: divisions.map((d) => {
      const r = divisionRules.get(d.id)!;
      return {
        id: d.id,
        name: d.name,
        leagueLineups: d.leagueLineups,
        boardCount: d.boardCount,
        maxSize: r.rules.maxSize,
        youthExtraPlaces: r.rules.youthExtraPlaces,
        regularsRequired: regularsPerTeam(r.rules, d.boardCount),
        guestMax: r.rules.guestMax,
        started: r.started,
        windowOpen: r.window.open,
        windowMode: r.rules.changeWindow.mode,
      };
    }),
    clubs: clubs.map((c) => ({
      ...c,
      teams: teams
        .filter((t) => t.leagueClubId === c.id)
        .map((t) => ({
          id: t.id,
          name: t.name,
          tournamentId: t.tournamentId,
          divisionName: divisionName.get(t.tournamentId) ?? "",
          clubTeamNumber: t.clubTeamNumber,
          secondLeagueClubId: t.secondLeagueClubId,
          active: t.active,
          participationConfirmedAt: t.participationConfirmedAt?.toISOString() ?? null,
          // The team's list (§ 12 (1)): its entries in list order, with the counts.
          list: t.clubTeamNumber === null ? [] : teamListOf(rows, { leagueClubId: c.id, number: t.clubTeamNumber }).map((e) => e.id),
          regulars: t.clubTeamNumber === null ? 0 : rows.filter((e) => e.leagueClubId === c.id && e.status !== "REJECTED" && e.teamNumber === t.clubTeamNumber).length,
        })),
    })),
    entries: rows.map((r) => ({
      ...squadListEntryOf(r),
      leagueClubId: r.leagueClubId,
      lateEntry: r.lateEntry,
      approvedAt: r.approvedAt?.toISOString() ?? null,
      appearances: appearances.get(r.id) ?? NO_APPEARANCES,
    })),
  };
}

export type SeasonSquadsJson = Awaited<ReturnType<typeof seasonSquadsJson>>;

/**
 * Who maintains a club's squad list (Phase 5): the season's owner / the
 * admin tier (`requireEventAccess`, the director: everything, approvals and
 * accepted blocks included) or an admin of the club
 * (`requireClubOfficialAccess`) where a director of the season delegated a
 * team of the club to its admins and the season is not over
 * (`clubAdminsDelegatedInSeason`, final review B3). A
 * club admin's entries stay PENDING (the director approves them), a club
 * admin accepts no explained block (it answers 409 and the director decides)
 * and never sees another club's list.
 *
 * Two steps because the club is known only from the body or the entry: the
 * precheck answers 401 at once; a director passes; anyone else is checked
 * against the club by `squadAccessForClub`.
 */
export type SquadAccess =
  | { via: "director"; session: Session }
  | { via: "clubAdmin"; session: Session; clubId: string };

export type SquadAccessPrecheck = { via: "director"; session: Session } | { via: "pending"; error: NextResponse };

export async function squadAccessPrecheck(seasonId: string): Promise<SquadAccessPrecheck> {
  const event = await requireEventAccess(seasonId);
  if (!("error" in event)) return { via: "director", session: event.session };
  if (event.error.status === 401) return exit(event.error);
  return { via: "pending", error: event.error };
}

export async function squadAccessForClub(pre: SquadAccessPrecheck, seasonId: string, clubId: string | null | undefined): Promise<SquadAccess> {
  if (pre.via === "director") return pre;
  if (clubId) {
    const club = await requireClubOfficialAccess(clubId);
    if (!("error" in club) && (await clubAdminsDelegatedInSeason(db, seasonId, clubId))) return { via: "clubAdmin", session: club.session, clubId };
  }
  return exit(pre.error);
}

/**
 * Answer an explained block of a squad write (Phase 5 review M3). The
 * director gets the block as everywhere (accepting it with `acknowledge`).
 * A club admin gets the same block, but not overridable: a club admin
 * accepts no block — the 409 says that only the director can accept it
 * (`leagueApi.squadBlockDirectorOnly`), the dialog offers no "accept".
 * Throws (inside a transaction it rolls back).
 */
/**
 * How the team-list blocks name teams (`teamsLabeller`): the director every
 * team by name; a club admin the own club's teams by name and other clubs'
 * teams only by their number (final review: a club admin learns nothing
 * about other clubs' lists).
 */
export async function squadTeamsLabel(access: Pick<SquadAccess, "via"> & { clubId?: string }, ctx: SquadRuleContext): Promise<(refs: TeamRef[]) => string> {
  const t = await getTranslations("leagueApi");
  return teamsLabeller(ctx, access.via === "director" ? null : (access.clubId ?? null), (count) => t("otherClubTeamsCount", { count }));
}

export async function squadBlocked(access: Pick<SquadAccess, "via">, instance: BlockInstance, seasonId: string): Promise<never> {
  if (access.via === "director") return blocked(instance, seasonId);
  const body = blockBody(instance, await blockTranslator(), seasonId);
  const tL = await getTranslations("leagueApi");
  const note = tL("squadBlockDirectorOnly");
  return exit(
    NextResponse.json(
      {
        ...body,
        error: `${body.error} ${note}`,
        directorOnly: true,
        block: { ...body.block, reason: `${body.block.reason} ${note}`, overridable: false, ack: null, consequence: null },
      },
      { status: BLOCK_STATUS },
    ),
  );
}
