import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, blocked, parseBody, route } from "@/lib/api/route";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";
import { deleteLineup, lockedBoard } from "@/lib/league/lineup-apply";
import { loadMatchLineupContext } from "@/lib/league/lineup-load";
import { lineupRefusal, readMatchLineups, requireLineupDivision, sideParam, submitLineupTx } from "@/lib/league/lineup-route";
import { findMatchRound } from "@/lib/league/match-facts-apply";
import { auditAcceptedBlocks, leagueNotFound } from "@/lib/league/match-facts-route";
import { lockRound } from "@/lib/rounds/lock";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { lineupSubmitSchema } from "@/lib/validations/lineup";

type Params = { id: string; matchId: string; side: string };

/**
 * Submit one side's lineup of a league match (docs/plans/team-leagues.md,
 * Phase 4): the staffed boards, each a squad entry of the team's club or a
 * player of the team; a board left out stays empty (lost by forfeit). The
 * lineup rules of the division are explained blocks the director accepts
 * with `acknowledge` (the accepted rules are stored with the lineup);
 * a player on two boards is refused (LINEUP_DUPLICATE_PLAYER, class ii).
 * A squad entry not yet a player of the division becomes one (Player +
 * TeamMember, `Player.squadEntryId`). When both sides have a lineup the
 * match's boards are built from them. A board with a result or an online
 * game: LINEUP_AFTER_RESULT. Under the round lock; audit TEAM_UPDATED.
 *
 * `submittedById` is the session's user. The director's submission clears a
 * captain lineup's open blocks (Phase 5: `MatchLineup.openBlocks`) by
 * accepting them; the captain's own route is
 * `PUT /api/league/teams/[teamId]/matches/[matchId]/lineup` (same body,
 * `submitLineupTx`).
 */
export const PUT = route<Params>("PUT /api/tournaments/[id]/team-matches/[matchId]/lineups/[side]", { ns: "common" }, async (request, { id, matchId, side: rawSide }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const division = await requireLineupDivision(id);
  const side = sideParam(rawSide);
  if (!side) return lineupRefusal("lineupSideInvalid");
  const located = await findMatchRound(db, id, matchId);
  if (!located) return leagueNotFound("matchNotFound");
  const body = await parseBody(request, lineupSubmitSchema, { ns: "common", key: "validationFailed" });
  const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });
  const now = new Date();

  await db.$transaction(async (tx) => {
    const { ctx, team, accepted, written } = await submitLineupTx(tx, {
      tournamentId: id,
      division,
      matchId,
      roundId: located.roundId,
      side,
      entries: body.entries,
      submitter: { kind: "director", acks },
      submittedById: session.user?.id ?? null,
      now,
    });

    const actor = userActor(session);
    await auditAcceptedBlocks(tx, { tournamentId: id, actor, accepted, action: "submitLineup", teamPairingId: matchId });
    await logAudit(
      {
        tournamentId: id,
        actor,
        type: "TEAM_UPDATED",
        entity: { type: "team", id: team.id },
        before: { lineup: ctx.lineups[side]?.entries.map((e) => ({ board: e.board, name: e.name })) ?? null },
        after: { lineup: written.entries.map((e) => ({ board: e.board, name: e.name })) },
        meta: {
          lineup: side,
          teamPairingId: matchId,
          roundNumber: ctx.match.round.roundNumber,
          boardsBuilt: written.boardsBuilt,
          createdPlayers: written.createdPlayers,
          linkedPlayers: written.linkedPlayers,
        },
      },
      tx,
    );
  }, ROUND_WRITE_TX);
  // The answer is read after the commit (review finding m10): its season-wide
  // appearance reads do not hold the round and Tournament locks.
  return NextResponse.json(await readMatchLineups(division, matchId));
});

/**
 * Withdraw one side's lineup: the row goes, and the match's boards with it
 * (they wait for two lineups again). Refused like a submission once a board
 * has a result (LINEUP_AFTER_RESULT) or the round is completed.
 */
export const DELETE = route<Params>("DELETE /api/tournaments/[id]/team-matches/[matchId]/lineups/[side]", { ns: "common" }, async (_request, { id, matchId, side: rawSide }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const division = await requireLineupDivision(id);
  const side = sideParam(rawSide);
  if (!side) return lineupRefusal("lineupSideInvalid");
  const located = await findMatchRound(db, id, matchId);
  if (!located) return leagueNotFound("matchNotFound");

  await db.$transaction(async (tx) => {
    const status = await lockRound(tx, located.roundId);
    if (status === null) return leagueNotFound("matchNotFound");
    const ctx = await loadMatchLineupContext(tx, division, matchId);
    if (!ctx) return leagueNotFound("matchNotFound");
    if (status === "COMPLETED") return lineupRefusal("lineupRoundCompleted", { round: ctx.match.round.roundNumber });
    const locked = lockedBoard(ctx);
    if (locked !== null) {
      blocked(
        {
          code: "LINEUP_AFTER_RESULT",
          error: { ns: "tournamentApi", key: "cannotChangeLineupAfterResult" },
          params: { board: locked },
          workaroundParams: { enterResults: { roundNumber: ctx.match.round.roundNumber } },
        },
        id,
      );
    }
    if (!ctx.lineups[side]) return leagueNotFound("lineupNotFound");
    await deleteLineup(tx, ctx, side);
    const team = side === "home" ? ctx.match.homeTeam : ctx.match.awayTeam!;
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "TEAM_UPDATED",
        entity: { type: "team", id: team.id },
        before: { lineup: ctx.lineups[side]!.entries.map((e) => ({ board: e.board, name: e.name })) },
        after: { lineup: null },
        meta: { lineup: side, teamPairingId: matchId, roundNumber: ctx.match.round.roundNumber, withdrawn: true },
      },
      tx,
    );
  }, ROUND_WRITE_TX);
  return NextResponse.json(await readMatchLineups(division, matchId));
});
