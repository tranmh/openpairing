/**
 * A team's participation confirmation for the season (docs/plans/team-leagues.md,
 * Phase 4; league WTO port, phase 3: also by the team's officials), shared by
 * the director's route (`PUT /api/tournaments/[id]/teams/[teamId]/participation`)
 * and the officials' route (`PUT /api/league/teams/[teamId]/participation`).
 *
 * The blocks, for a confirmation only (clearing one is never refused):
 * - PARTICIPATION_AFTER_DEADLINE — after the season's `participationDeadline`;
 * - SQUAD_TOO_FEW_REGULARS — in a lineup division, the team's list has fewer
 *   regulars than its division requires (SVW WTO § 12 (1) Satz 2: "wovon
 *   mindestens die ersten acht Spieler Stammspieler sein müssen"). The
 *   confirmation is the point where the club says "this team plays with this
 *   list"; a list is built entry by entry, so no single squad write judges it.
 * The director accepts them (class i); an official or a club admin is refused
 * (`squadBlocked`: the block's text plus "only the director can accept").
 */
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logAudit, userActor } from "@/lib/audit";
import { requireTeamOfficialAccess } from "@/lib/auth-helpers";
import type { Actor as AuditActor } from "@/lib/audit/actor";
import { pickBlockToAnswer } from "@/lib/blocks/acks";
import type { BlockInstance } from "@/lib/blocks/response";
import { lineupRefusal } from "./lineup-route";
import { isLineupDivision } from "./lineup-mode";
import { leagueNotFound } from "./match-facts-route";
import { participationDeadlineBlock } from "./squad-apply";
import { loadSquadRuleContext } from "./squad-checks";
import { squadBlocked } from "./squad-route";
import { liveSeasonOf } from "./squad-store";
import { teamOfficialsManager } from "./officials-route";
import { tooFewRegulars, tooFewRegularsBlock } from "./team-lists";

export interface ParticipationWrite {
  tournamentId: string;
  teamId: string;
  confirmed: boolean;
  acks: ReadonlySet<string>;
  via: "director" | "official";
  actor: AuditActor;
}

/** Confirm or clear; answers the route's JSON. */
export async function writeParticipation(input: ParticipationWrite): Promise<NextResponse> {
  const division = await db.tournament.findUniqueOrThrow({
    where: { id: input.tournamentId },
    select: { id: true, eventId: true, isTestCopy: true, type: true, leagueLineups: true },
  });
  const season = await liveSeasonOf(db, division);
  if (!season) return lineupRefusal("participationNoSeason");
  const team = await db.team.findFirst({
    where: { id: input.teamId, tournamentId: input.tournamentId },
    select: { id: true, name: true, participationConfirmedAt: true },
  });
  if (!team) return leagueNotFound("teamNotFound");
  const now = new Date();
  if (input.confirmed) {
    const blocks: BlockInstance[] = [];
    const deadline = participationDeadlineBlock(season, now, team.name);
    if (deadline) blocks.push(deadline);
    if (isLineupDivision(division)) {
      const ctx = await loadSquadRuleContext(db, season.id);
      const seasonTeam = ctx.teams.find((t) => t.teamId === team.id);
      const short = seasonTeam ? tooFewRegulars(ctx.entries, seasonTeam) : null;
      if (short) blocks.push(tooFewRegularsBlock(team.name, short));
    }
    const answer = pickBlockToAnswer(blocks, input.acks);
    if (answer) await squadBlocked({ via: input.via === "director" ? "director" : "clubAdmin" }, answer, input.tournamentId);
  }
  const confirmedAt = input.confirmed ? (team.participationConfirmedAt ?? now) : null;
  await db.$transaction(async (tx) => {
    await tx.team.update({ where: { id: input.teamId }, data: { participationConfirmedAt: confirmedAt } });
    await logAudit(
      {
        tournamentId: input.tournamentId,
        actor: input.actor,
        type: "TEAM_UPDATED",
        entity: { type: "team", id: input.teamId },
        before: { participationConfirmedAt: team.participationConfirmedAt },
        after: { participationConfirmedAt: confirmedAt },
        meta: { participation: input.confirmed ? "confirmed" : "cleared", ...(input.via === "official" ? { by: "official" } : {}) },
      },
      tx,
    );
  });
  return NextResponse.json({ teamId: input.teamId, participationConfirmedAt: confirmedAt?.toISOString() ?? null });
}

/**
 * Who confirms on the officials' route: a CAPTAIN or DEPUTY of the team
 * (`requireTeamOfficialAccess`), else the team's managers (`teamOfficialsManager`:
 * the division's director, a CLUB_ADMIN of a delegated team). A 401 / 404 /
 * ended grant of the first guard wins; refused by both: the first guard's 403.
 */
export async function participationActor(
  teamId: string,
): Promise<{ error: Response } | { via: "director" | "official"; tournamentId: string; actor: AuditActor }> {
  const official = await requireTeamOfficialAccess(teamId);
  if (!("error" in official)) return { via: "official", tournamentId: official.team.tournamentId, actor: userActor(official.session) };
  if (official.error.status !== 403) return official;
  const manager = await teamOfficialsManager(teamId);
  if ("error" in manager) return manager.error.status === 403 ? official : manager;
  return { via: manager.via === "director" ? "director" : "official", tournamentId: manager.team.tournamentId, actor: userActor(manager.session) };
}

