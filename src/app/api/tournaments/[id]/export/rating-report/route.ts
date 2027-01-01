// src/app/api/tournaments/[id]/export/rating-report/route.ts
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import {
  buildFideRatingReport,
  type FideRatingReportGameInput,
} from "@/lib/export/fide-rating-report";
import { buildFideRatingReportWorkbook } from "@/lib/export/excel";
import { slugify } from "@/lib/slug";
import { resolveStartRating } from "@/lib/pairing/rating-snapshot";
import { expandEncounter } from "@/lib/encounter/single-games";
import { isOtherFormat } from "@/lib/match-format/sections";
import { isTeamTournament } from "@/lib/tournament-types";
import type { GameResult } from "@/generated/prisma/client";
import { getTranslations } from "next-intl/server";
import { authed, blocked, route } from "@/lib/api/route";
import { testCopyRatingExportBlock } from "@/lib/test-copy";

/**
 * FIDE rating report export (RTG — docs/plans/fide-endorsement.md,
 * Workstream C): per player the opponent list with Rc, per-game W/We
 * (Table 8.1a, 400-point rule), the K used and the ΔR total, as .xlsx.
 *
 * Type-agnostic across all seven tournament types: FIDE rates game-by-game,
 * so individual types export their pairings directly and team types
 * (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM) export their board-level games. Rounds
 * are global across a multi-stage pipeline, and every completed game feeds the
 * same rating period, so no stage picker is needed (unlike TRF).
 *
 * Read-only export — same guard tier as export/trf
 * (docs/plans/arbiter-read-only-access.md).
 */
// Returns raw Responses (xlsx download, plain-text 404); route() passes them
// through untouched and only maps thrown errors.
export const GET = route<{ id: string }>(
  "GET /api/tournaments/[id]/export/rating-report",
  { ns: "apiError" },
  async (_request, { id }) => {
    const tApi = await getTranslations("apiError");
    authed(await requireTournamentReadAccess(id));

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        type: true,
        isTestCopy: true,
        testCopyOfId: true,
        location: true,
        federation: true,
        dateFrom: true,
        dateTo: true,
        timeControl: true,
        timeControlType: true,
        // All players (active + withdrawn): games a withdrawn player played
        // are rated for them and their opponents; the builder drops
        // never-paired inactive entries.
        players: {
          orderBy: { startingRank: "asc" },
          select: {
            id: true,
            name: true,
            fideId: true,
            federation: true,
            ratingInternational: true,
            ratingInternationalAtStart: true,
            kFactor: true,
            active: true,
          },
        },
        roundsList: {
          where: { status: "COMPLETED" },
          orderBy: { roundNumber: "asc" },
          select: {
            roundNumber: true,
            pairings: {
              select: {
                whitePlayerId: true,
                blackPlayerId: true,
                result: true,
                encounterResults: true,
                gameFormat: true,
              },
            },
            teamPairings: {
              select: {
                gameFormat: true,
                boardPairings: {
                  select: {
                    whitePlayerId: true,
                    blackPlayerId: true,
                    result: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!tournament) {
      return new Response(tApi("tournamentNotFound"), { status: 404 });
    }
    // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) keeps the
    // players' FIDE ids and holds random results: never a rating report.
    if (tournament.isTestCopy) blocked(testCopyRatingExportBlock(tournament.testCopyOfId), id);

    // FIDE rates team events game-by-game: team types feed board-level games,
    // individual types their pairings — one flat game list either way.
    const isTeam = isTeamTournament(tournament.type);
    const games: FideRatingReportGameInput[] = [];
    for (const round of tournament.roundsList) {
      if (isTeam) {
        for (const teamPairing of round.teamPairings) {
          if (isOtherFormat(teamPairing, tournament.timeControlType)) continue;
          for (const board of teamPairing.boardPairings) {
            games.push({
              roundNumber: round.roundNumber,
              whitePlayerId: board.whitePlayerId,
              blackPlayerId: board.blackPlayerId,
              result: board.result as GameResult,
            });
          }
        }
      } else {
        for (const pairing of round.pairings.flatMap(expandEncounter)) {
          // Rated in the list of its own format (export/formats).
          if (isOtherFormat(pairing, tournament.timeControlType)) continue;
          games.push({
            roundNumber: round.roundNumber,
            whitePlayerId: pairing.whitePlayerId,
            blackPlayerId: pairing.blackPlayerId,
            result: pairing.result as GameResult,
          });
        }
      }
    }

    const report = buildFideRatingReport(
      {
        name: tournament.name,
        federation: tournament.federation,
        location: tournament.location,
        dateFrom: tournament.dateFrom,
        dateTo: tournament.dateTo,
        timeControl: tournament.timeControl,
        timeControlType: tournament.timeControlType,
      },
      tournament.players.map((player) => ({
        id: player.id,
        name: player.name,
        fideId: player.fideId,
        federation: player.federation,
        // Ro is the start-of-tournament snapshot where one exists.
        rating: resolveStartRating(
          player.ratingInternationalAtStart,
          player.ratingInternational,
        ),
        kFactor: player.kFactor,
        active: player.active,
      })),
      games,
    );

    const workbook = await buildFideRatingReportWorkbook(
      {
        name: tournament.name,
        type: tournament.type,
        dateFrom: tournament.dateFrom,
        dateTo: tournament.dateTo,
        location: tournament.location,
      },
      report,
    );

    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `${slugify(tournament.name)}-rating-report.xlsx`;

    return new Response(buffer, {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  },
);
