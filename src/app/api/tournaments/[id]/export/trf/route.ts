// src/app/api/tournaments/[id]/export/trf/route.ts
import { NextResponse } from "next/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { ENCOUNTER_SELECT, encounterConfigOfRound } from "@/lib/encounter/config";
import {
  buildTrfExport,
  isTrfExportableStageSystem,
  renumberStageRounds,
  trfRequestedByePlayerIds,
  trfTypeForStageSystem,
  type TrfRound,
} from "@/lib/export/trf-export";
import { findTrfMissingData } from "@/lib/export/trf-missing-data";
import { loadTrfRanks } from "@/lib/export/trf-ranks";
import { slugify } from "@/lib/slug";
import { resolveStageScope } from "@/lib/stages/stage-scope";
import { isSystem } from "@/lib/tournament-types";
import { SCHEDULED_ROUND_SELECT, toCreditRound } from "@/lib/tiebreak/withdrawal-cutoffs";
import { getTranslations } from "next-intl/server";
import { trfExportQuerySchema as trfQuerySchema } from "@/lib/validations/standings-query";
import { authed, route } from "@/lib/api/route";

/**
 * TRF16 export. For a multi-stage pipeline the caller MUST pick one stage
 * (docs/plans/multi-stage-pipeline.md §Exports).
 *
 * TRF16 is a single round-by-round pairing table over one player list, so a
 * pipeline is not representable in one file — flattening a Swiss qualifier plus a
 * knockout would report bracket games as further Swiss rounds against a field
 * whose players were mostly eliminated, i.e. a file FIDE would rate WRONG. The
 * gate follows the precedent this route has always used for unsupported
 * tournament types (`trfExportIndividualSwissRrOnly`, plain-text 400): a pipeline
 * without `?stageId=` is a 400, and only Swiss/round-robin stages are exportable.
 *
 * The chosen stage is written as a self-contained event — federations rate stages
 * as separate events anyway:
 *  - rounds are the stage's own COMPLETED rounds, renumbered `1..n`
 *    (`renumberStageRounds`), and `072`/`132` follow that count;
 *  - the player list is the stage's frozen `StageSlot` roster, so eliminated
 *    players from earlier stages never appear with a row of unplayed rounds;
 *  - the event name carries the stage name, so two stage files of one tournament
 *    are distinguishable in a federation's inbox.
 *
 * A single-stage tournament answers as before: same query, same type gate, same
 * file (the rank column holds the place in the standings, `loadTrfRanks`). `?stageId=` is accepted there only when it names that one
 * stage (a stale id is an error, never a silently different file).
 *
 * `?check=1` answers JSON instead of the file: the players of exactly this
 * file (same gates, same roster) that lack a birth date, FIDE ID or federation
 * code — FIDE does not rate them. The export button runs it to warn first.
 * A tournament not rated by FIDE (`ratedFide` false) lists nobody.
 */

// Returns raw Responses (TRF download, plain-text 4xx); route() passes them
// through untouched and only maps thrown errors.
export const GET = route<{ id: string }>(
  "GET /api/tournaments/[id]/export/trf",
  { ns: "apiError" },
  async (request, { id }) => {
    const tApi = await getTranslations("apiError");
    authed(await requireTournamentReadAccess(id));

    const url = new URL(request.url);
    const rawStageId = url.searchParams.get("stageId");
    const parsed = trfQuerySchema.safeParse(
      rawStageId !== null ? { stageId: rawStageId } : {},
    );
    if (!parsed.success) {
      return new Response(tApi("trfStageInvalid"), { status: 400 });
    }
    const { stageId } = parsed.data;
    const check = url.searchParams.get("check") === "1";

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        type: true,
        rrMode: true,
        location: true,
        federation: true,
        chiefArbiter: true,
        deputyChiefArbiter: true,
        dateFrom: true,
        dateTo: true,
        timeControl: true,
        rounds: true,
        ...ENCOUNTER_SELECT,
        remarks: true,
        fideEventCode: true,
        fideMode: true,
        ratedFide: true,
        // All players (active + withdrawn): a player deactivated mid-event
        // played rated games that must stay in the file, for them and for
        // their opponents; the builder drops never-paired inactive entries.
        players: {
          orderBy: { startingRank: "asc" },
          select: {
            id: true,
            name: true,
            startingRank: true,
            title: true,
            ratingInternational: true,
            fideId: true,
            birthDate: true,
            federation: true,
            sex: true,
            active: true,
            // A player added after a round was paired cannot hold its
            // pairing-allocated bye (late entry, below).
            createdAt: true,
          },
        },
        roundsList: {
          where: { status: "COMPLETED" },
          orderBy: { roundNumber: "asc" },
          select: {
            roundNumber: true,
            stageId: true,
            ...SCHEDULED_ROUND_SELECT,
            pairings: {
              select: {
                whitePlayerId: true,
                blackPlayerId: true,
                result: true,
                createdAt: true,
              },
            },
            // A requested bye is written `F` / `H` / `Z`, the system's bye `U`.
            excludedRounds: {
              where: { status: { in: ["AUTO", "APPROVED"] } },
              select: { playerId: true },
            },
          },
        },
      },
    });

    if (!tournament) {
      return new Response(tApi("tournamentNotFound"), { status: 404 });
    }

    const stages = await db.stage.findMany({
      where: { tournamentId: id },
      orderBy: { index: "asc" },
      select: { id: true, name: true, pairingSystem: true, index: true },
    });
    const multiStage = stages.length > 1;

    const stage = stageId
      ? stages.find((candidate) => candidate.id === stageId)
      : undefined;
    if (stageId && !stage) {
      return new Response(tApi("trfStageNotFound"), { status: 400 });
    }
    if (multiStage && !stage) {
      return new Response(tApi("trfStageRequired"), { status: 400 });
    }

    // Multi-stage: gate on the STAGE's system (tournament.type is pinned to
    // stage 0's system and says nothing about the stage being exported).
    // Single-stage: keep the long-standing type gate and its message.
    if (multiStage) {
      if (!isTrfExportableStageSystem(stage!.pairingSystem)) {
        return new Response(tApi("trfStageNotExportable"), { status: 400 });
      }
    } else if (
      !isSystem(tournament.type, "SWISS", "ROUND_ROBIN")
    ) {
      return new Response(tApi("trfExportIndividualSwissRrOnly"), {
        status: 400,
      });
    }

    // Several games per round (docs/plans/swiss-encounters.md): the file holds
    // one game per player and round, so it could only be wrong.
    if (encounterConfigOfRound(tournament, { pairingSystem: multiStage ? stage!.pairingSystem : tournament.type })) {
      return new Response(tApi("encounterExportUnsupported"), { status: 400 });
    }

    // Roster: a pipeline's later stage is scoped to its frozen StageSlot roster
    // (`resolveStageScope`, below). Stage 0 keeps the whole field — that is what
    // keeps a classic tournament's file identical and covers players added after
    // the implicit stage's slots were materialized.
    let players = tournament.players;
    // `scheduled`: a round of a round-robin schedule credits a withdrawn
    // player's later byes nothing, as the standings do (tiebreak/withdrawal.ts;
    // not in manual mode, not a round made by hand).
    const scheduled = (round: (typeof tournament.roundsList)[number]) =>
      toCreditRound(round, tournament).scheduled;
    // Byes the system did not allocate (requested, a late entrant's missed
    // round): `F` / `H` / `Z` in the file, never `U` (trfRequestedByePlayerIds).
    const requestedByes = (round: (typeof tournament.roundsList)[number]) =>
      trfRequestedByePlayerIds(round, tournament.players);
    let rounds: TrfRound[] = tournament.roundsList.map((round) => ({
      roundNumber: round.roundNumber,
      scheduled: scheduled(round),
      pairings: round.pairings,
      requestedByePlayerIds: requestedByes(round),
    }));
    let name = tournament.name;
    let type: string = tournament.type;
    let filenameSuffix = "";

    if (multiStage && stage) {
      const slots =
        stage.index > 0
          ? await db.stageSlot.findMany({
              where: { stageId: stage.id },
              orderBy: { seed: "asc" },
              select: { playerId: true },
            })
          : [];
      // Individual: a team stage is gated above (TRF holds players only).
      // Difference to verify (entropy round 2): a later stage with an empty
      // roster exports the whole field (`stageOnly`, as `loadStageStandings`;
      // the engine throws), and a grouped stage exports one file across its
      // groups (`ignore`; the engine ranks per group). Plan, "Issue 5 outcome".
      const { scope } = resolveStageScope(stage, slots, [], {
        kind: "individual",
        onEmptyRoster: "stageOnly",
        groups: "ignore",
      });
      if (scope?.entrantIds) {
        const rosterIds = new Set(scope.entrantIds);
        players = players.filter((player) => rosterIds.has(player.id));
      }
      rounds = renumberStageRounds(
        tournament.roundsList
          .filter((round) => round.stageId === stage.id)
          .map((round) => ({
            roundNumber: round.roundNumber,
            scheduled: scheduled(round),
            pairings: round.pairings,
            requestedByePlayerIds: requestedByes(round),
          })),
      );
      name = `${tournament.name} - ${stage.name}`;
      type = trfTypeForStageSystem(stage.pairingSystem);
      filenameSuffix = `-${slugify(stage.name) || `stage-${stage.index + 1}`}`;
    }

    if (check) {
      // Not FIDE-rated: FIDE rates nobody in it, nothing to warn about
      // (altbach-day FINDING-40).
      return NextResponse.json(findTrfMissingData(players, rounds, { fideRated: tournament.ratedFide }));
    }

    // The rank column: the place in the standings of the exported scope
    // (the tournament, or the one stage of a pipeline), not the start number.
    const ranks = await loadTrfRanks(id, tournament.type, multiStage && stage ? stage.id : null);

    const trf = buildTrfExport(
      {
        name,
        city: tournament.location,
        federation: tournament.federation,
        chiefArbiter: tournament.chiefArbiter,
        deputyArbiter: tournament.deputyChiefArbiter,
        dateFrom: tournament.dateFrom,
        dateTo: tournament.dateTo,
        timeControl: tournament.timeControl,
        // A stage file declares the stage's OWN round count; the pipeline's total
        // would leave phantom unplayed rounds in every player's result columns.
        rounds: multiStage ? rounds.length : tournament.rounds,
        remarks: tournament.remarks,
        fideEventCode: tournament.fideEventCode,
        fideMode: tournament.fideMode,
        type,
      },
      players,
      rounds,
      ranks,
    );

    const filename = `${slugify(tournament.name)}${filenameSuffix}.trf`;

    return new Response(trf, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  },
);
