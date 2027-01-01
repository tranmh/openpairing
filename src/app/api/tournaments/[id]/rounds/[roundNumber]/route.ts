import { KO_GAMES_SELECT } from "@/lib/knockout/round-games";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { ENCOUNTER_SELECT } from "@/lib/encounter/config";
import { isTeamTournament } from "@/lib/tournament-types";
import { getTranslations } from "next-intl/server";
import { authed, parseRoundNumber, route } from "@/lib/api/route";
import { scoresBeforeForRound } from "@/lib/rounds/load-round";
import { getRound, type PatchContext } from "./_actions/shared";
import { reopenRound } from "./_actions/reopen";
import { forceCompleteRound } from "./_actions/force-complete";
import { editLineup } from "./_actions/edit-lineup";
import { enterIndividualResults, enterTeamResults } from "./_actions/enter-results";
import { ackSearchParams } from "@/lib/blocks/acks";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { deleteRound } from "./_actions/delete-round";

type Params = { id: string; roundNumber: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/rounds/[roundNumber]",
  { ns: "common" },
  async (_request, { id, roundNumber: roundNumberStr }) => {
    const tApi = await getTranslations("tournamentApi");
    authed(await requireTournamentReadAccess(id));

    const roundNumber = parseRoundNumber(roundNumberStr);

    const round = await getRound(id, roundNumber);
    if (!round) {
      return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    }

    return NextResponse.json({
      ...round,
      ...(await scoresBeforeForRound(id, roundNumber, round.stageId)),
    });
  },
);

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/rounds/[roundNumber]",
  { ns: "common" },
  async (request, { id, roundNumber: roundNumberStr }) => {
    const tApi = await getTranslations("tournamentApi");
    const { permission, session } = authed(await requireTournamentAccess(id));
    const roundNumber = parseRoundNumber(roundNumberStr);

    const round = await db.round.findUnique({
      where: {
        tournamentId_roundNumber: { tournamentId: id, roundNumber },
      },
      include: { pairings: true },
    });
    if (!round) {
      return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    }

    // Parse the body before the COMPLETED guard so we can detect a reopen
    // action. Reopen is the one PATCH operation explicitly allowed on a
    // COMPLETED round — every other operation still hits the lock below.
    // JSON.parse("null") is valid JSON and malformed JSON throws — coalesce
    // both to {} so the schema validation below answers 400 instead of the
    // body dereference crashing to a 500 (team branch reads
    // body.boardPlayerUpdates before any schema check).
    const body = (await request.json().catch(() => null)) ?? {};

    const ctx: PatchContext = { id, roundNumber, session, tApi, round };

    if (body && typeof body === "object" && body.action === "reopen") {
      return reopenRound(ctx, permission);
    }
    if (body && typeof body === "object" && body.action === "forceComplete") {
      return forceCompleteRound(ctx, permission, body, request);
    }

    if (round.status === "COMPLETED") {
      return NextResponse.json(
        { error: tApi("roundAlreadyCompleted") },
        { status: 400 }
      );
    }

    // Determine tournament type for routing
    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { type: true, ...KO_GAMES_SELECT, leagueLineups: true, ...ENCOUNTER_SELECT },
    });

    if (tournament?.type && isTeamTournament(tournament.type)) {
      // Team leagues (Phase 4 review findings M1 / m2): in league mode the
      // boards come from the lineups, and a match without boards keeps the
      // round open.
      const lineupDivision = isLineupDivision(tournament);
      // Check if this is a lineup edit or a result update
      if (body.boardPlayerUpdates) {
        return editLineup(ctx, body, { lineupDivision });
      }
      return enterTeamResults(ctx, body, { lineupDivision });
    }

    return enterIndividualResults(ctx, tournament, body, ackSearchParams(request));
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/rounds/[roundNumber]",
  { ns: "common" },
  async (request, { id, roundNumber: roundNumberStr }) => {
    const tApi = await getTranslations("tournamentApi");
    const { session } = authed(await requireTournamentAccess(id));
    const roundNumber = parseRoundNumber(roundNumberStr);

    const round = await db.round.findUnique({
      where: {
        tournamentId_roundNumber: { tournamentId: id, roundNumber },
      },
    });
    if (!round) {
      return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    }

    return deleteRound({ id, roundNumber, session, tApi, round, request });
  },
);
