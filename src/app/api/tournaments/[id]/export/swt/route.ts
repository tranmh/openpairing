// src/app/api/tournaments/[id]/export/swt/route.ts
import JSZip from "jszip";
import { NextResponse } from "next/server";
import { loadStruckTeamIds } from "@/lib/tiebreak/struck-teams";
import { getTranslations } from "next-intl/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { ENCOUNTER_SELECT, encounterConfigOfRound } from "@/lib/encounter/config";
import { slugify } from "@/lib/slug";
import { SwtExportNotSupportedError } from "@/lib/export/swt-export";
import {
  buildSwtExportFiles,
  isSwtExportableStageSystem,
  renumberSwtStageRounds,
  type SwtExportFile,
  type SwtRoundRow,
} from "@/lib/export/swt-export-rows";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { entrantKind, isSystem, isTeamSystem } from "@/lib/tournament-types";
import { resolveStageScope } from "@/lib/stages/stage-scope";
import { swtExportQuerySchema } from "@/lib/validations/standings-query";
import { authed, route } from "@/lib/api/route";

/**
 * SwissChess `.SWT` export (docs/plans/swt-team-and-export.md, Phase 5),
 * experimental until confirmed in SwissChess. Same gates as the TRF export:
 *
 *  - read access (a read-only co-arbiter may download, as TRF); a test copy
 *    may export too — the file is no rating submission;
 *  - single-stage: SWISS, ROUND_ROBIN, SWISS_TEAM, RR_TEAM → one `.swt`;
 *    WAM → one round-robin file per group: without `?group=` a zip of all
 *    groups, with `?group=<group name>` that group's file (unknown → 400);
 *    knockout types → 400 (no SwissChess bracket layout is known);
 *  - a pipeline needs `?stageId=`, and only a Swiss / round-robin stage
 *    (individual or team) is exportable; the stage is written as its own event
 *    (its rounds renumbered 1..n, its frozen roster, the stage name in the
 *    title and in the file name);
 *  - every paired round is written, not only completed ones: an in-progress
 *    tournament exports with its open round, so it can be continued in
 *    SwissChess;
 *  - `?check=1` answers JSON `{ files: [{ fileName, group?, notes }] }` (the
 *    exporter's notes: truncated / folded text, inferred encodings, unproven
 *    bytes) without the bytes.
 *
 * A layout limit or a type the exporter refuses (`SwtExportNotSupportedError`)
 * is a plain-text 400: the translated message, then the exporter's detail line.
 */

const SWT_TYPES = ["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"] as const;

type CheckFile = Pick<SwtExportFile, "fileName" | "notes"> & { group?: string };

function checkFile(file: SwtExportFile): CheckFile {
  return {
    fileName: file.fileName,
    ...(file.group !== undefined ? { group: file.group } : {}),
    notes: file.notes,
  };
}

function download(body: BodyInit, contentType: string, filename: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

// Returns raw Responses (binary download, plain-text 4xx); route() passes them
// through untouched and only maps thrown errors.
export const GET = route<{ id: string }>(
  "GET /api/tournaments/[id]/export/swt",
  {
    ns: "apiError",
    onError: async (error) => {
      if (error instanceof SwtExportNotSupportedError) {
        const tApi = await getTranslations("apiError");
        return new Response(`${tApi("swtExportTypeUnsupported")}\n${error.message}`, { status: 400 });
      }
    },
  },
  async (request, { id }) => {
    const tApi = await getTranslations("apiError");
    authed(await requireTournamentReadAccess(id));

    const searchParams = new URL(request.url).searchParams;
    const raw = (key: string) => searchParams.get(key) ?? undefined;
    const parsed = swtExportQuerySchema.safeParse({
      stageId: raw("stageId"),
      group: raw("group"),
      check: raw("check"),
    });
    if (!parsed.success) {
      const groupIssue = parsed.error.issues.some((issue) => issue.path[0] === "group");
      return new Response(tApi(groupIssue ? "swtExportGroupNotFound" : "swtExportStageInvalid"), { status: 400 });
    }
    const { stageId, group, check } = parsed.data;

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        type: true,
        location: true,
        federation: true,
        chiefArbiter: true,
        deputyChiefArbiter: true,
        dateFrom: true,
        dateTo: true,
        timeControl: true,
        rounds: true,
        boardCount: true,
        ...ENCOUNTER_SELECT,
        // A league division's rules the file cannot hold (notes, Phase 2b review finding 13).
        pairingsAccordingTo: true,
        leagueMatchPointsWin: true,
        leagueMatchPointsDraw: true,
        leagueMatchPointsLoss: true,
        leagueMatchPointsForfeitLoss: true,
        leagueOutcomeHalfBoards: true,
        leagueForfeitDeduction: true,
        teamPenalties: { select: { team: { select: { name: true } } } },
        // All players (active + withdrawn): a withdrawn player's games stay in
        // the file, written with SwissChess's withdrawn mark.
        players: {
          orderBy: { startingRank: "asc" },
          select: {
            id: true,
            name: true,
            startingRank: true,
            club: true,
            ratingNational: true,
            ratingInternational: true,
            fideId: true,
            nationalId: true,
            pkz: true,
            birthDate: true,
            federation: true,
            sex: true,
            title: true,
            active: true,
            group: true,
          },
        },
        // Every round, the open one included (the builder skips rounds
        // without pairings, e.g. a PENDING placeholder).
        roundsList: {
          orderBy: { roundNumber: "asc" },
          select: {
            roundNumber: true,
            status: true,
            wamPhase: true,
            pairingSystem: true,
            stageId: true,
            pairings: {
              orderBy: { boardNumber: "asc" },
              select: { boardNumber: true, whitePlayerId: true, blackPlayerId: true, result: true },
            },
            teamPairings: {
              orderBy: TEAM_MATCH_ORDER,
              select: {
                matchNumber: true,
                homeTeamId: true,
                awayTeamId: true,
                // Team leagues, Phase 5 review m20 / M1: the official score is
                // written, an unapproved captain result named in the notes.
                reportStatus: true,
                // League WTO port, phase 5 (SVW WTO § 8 (2) S. 6): named in the notes.
                withdrawalForfeit: true,
                boardPairings: {
                  orderBy: { boardNumber: "asc" },
                  select: {
                    boardNumber: true,
                    whitePlayerId: true,
                    blackPlayerId: true,
                    result: true,
                    whiteIsHome: true,
                    officialResult: true,
                  },
                },
              },
            },
          },
        },
        teams: {
          orderBy: [{ startingRank: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            name: true,
            startingRank: true,
            members: { orderBy: { boardNumber: "asc" }, select: { playerId: true, boardNumber: true } },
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
      select: { id: true, name: true, pairingSystem: true, index: true, rounds: true },
    });
    const multiStage = stages.length > 1;

    const stage = stageId ? stages.find((candidate) => candidate.id === stageId) : undefined;
    if (stageId && !stage) {
      return new Response(tApi("swtExportStageNotFound"), { status: 400 });
    }
    if (multiStage && !stage) {
      return new Response(tApi("swtExportStageRequired"), { status: 400 });
    }
    // Several games per round (docs/plans/swiss-encounters.md): the file holds
    // one game per player and round, so it could only be wrong.
    if (encounterConfigOfRound(tournament, { pairingSystem: multiStage ? stage!.pairingSystem : tournament.type })) {
      return new Response(tApi("encounterExportUnsupported"), { status: 400 });
    }

    // Multi-stage: gate on the STAGE's system (tournament.type is pinned to
    // stage 0's system). Single-stage: the type gate.
    if (multiStage) {
      if (!isSwtExportableStageSystem(stage!.pairingSystem)) {
        return new Response(tApi("swtExportStageNotExportable"), { status: 400 });
      }
    } else if (!isSystem(tournament.type, ...SWT_TYPES)) {
      return new Response(tApi("swtExportTypeUnsupported"), { status: 400 });
    }

    let players = tournament.players;
    let teams = tournament.teams;
    let rounds: SwtRoundRow[] = tournament.roundsList;
    let name = tournament.name;
    let type: string = tournament.type;
    let plannedRounds = tournament.rounds;
    let filenameSuffix = "";

    if (multiStage && stage) {
      type = stage.pairingSystem;
      // A later stage is scoped to its frozen StageSlot roster (players, or
      // teams for a team stage); stage 0 keeps the whole field, as the TRF
      // export does.
      const slots =
        stage.index > 0
          ? await db.stageSlot.findMany({
              where: { stageId: stage.id },
              orderBy: { seed: "asc" },
              select: { playerId: true, teamId: true },
            })
          : [];
      // Difference to verify (entropy round 2): a later stage with an empty
      // roster exports the whole field (`stageOnly`, as the TRF export and
      // `loadStageStandings`; the engine throws), and a grouped stage exports
      // one file across its groups (`ignore`). Plan, "Issue 5 outcome".
      const { scope } = resolveStageScope(stage, slots, [], {
        kind: entrantKind(type),
        onEmptyRoster: "stageOnly",
        groups: "ignore",
      });
      if (scope?.entrantIds) {
        const rosterIds = new Set(scope.entrantIds);
        if (isTeamSystem(type)) {
          teams = teams.filter((team) => rosterIds.has(team.id));
          const memberIds = new Set(teams.flatMap((team) => team.members.map((m) => m.playerId)));
          players = players.filter((player) => memberIds.has(player.id));
        } else {
          players = players.filter((player) => rosterIds.has(player.id));
        }
      }
      rounds = renumberSwtStageRounds(tournament.roundsList.filter((round) => round.stageId === stage.id));
      name = `${tournament.name} - ${stage.name}`;
      // A stage file plans the stage's own rounds, never the pipeline's total.
      plannedRounds = stage.rounds > 0 ? stage.rounds : rounds.length;
      filenameSuffix = `-${slugify(stage.name) || `stage-${stage.index + 1}`}`;
    }

    const isWam = isSystem(type, "WAM");
    // Nothing to write: no players, a team tournament without teams, a WAM
    // whose groups are not drawn yet (a SwissChess file holds one group).
    if (
      players.length === 0 ||
      (isTeamSystem(type) && teams.length === 0) ||
      (isWam && !players.some((player) => player.group?.trim()))
    ) {
      return new Response(tApi("swtExportNothingToExport"), { status: 400 });
    }

    if (group !== undefined && !isWam) {
      return new Response(tApi("swtExportGroupNotFound"), { status: 400 });
    }

    let files = buildSwtExportFiles(
      {
        name,
        type,
        location: tournament.location,
        federation: tournament.federation,
        chiefArbiter: tournament.chiefArbiter,
        deputyChiefArbiter: tournament.deputyChiefArbiter,
        dateFrom: tournament.dateFrom,
        dateTo: tournament.dateTo,
        timeControl: tournament.timeControl,
        rounds: plannedRounds,
        boardCount: tournament.boardCount,
        // Penalties belong to the division's own table (stage 0): a later stage's file has none.
        league: isTeamSystem(type)
          ? {
              pairingsAccordingTo: tournament.pairingsAccordingTo,
              boardCount: tournament.boardCount,
              leagueMatchPointsWin: tournament.leagueMatchPointsWin,
              leagueMatchPointsDraw: tournament.leagueMatchPointsDraw,
              leagueMatchPointsLoss: tournament.leagueMatchPointsLoss,
              leagueMatchPointsForfeitLoss: tournament.leagueMatchPointsForfeitLoss,
              leagueOutcomeHalfBoards: tournament.leagueOutcomeHalfBoards,
              leagueForfeitDeduction: tournament.leagueForfeitDeduction,
              penaltyTeams:
                !multiStage || stage?.index === 0
                  ? [...new Set(tournament.teamPenalties.map((p) => p.team.name))]
                  : [],
            }
          : undefined,
      },
      players,
      rounds,
      teams,
      // A struck withdrawn team (league regulation) is exported as played, with a note.
      isTeamSystem(type) ? await loadStruckTeamIds(id) : new Set(),
    );

    if (group !== undefined) {
      files = files.filter((file) => file.group === group);
      if (files.length === 0) {
        return new Response(tApi("swtExportGroupNotFound"), { status: 400 });
      }
      filenameSuffix = `-${slugify(group) || "group"}`;
    }

    if (check) {
      return NextResponse.json({ files: files.map(checkFile) });
    }

    // slugify can return "" for fully non-Latin names — avoid ".swt".
    const stem = `${slugify(tournament.name) || "tournament"}${filenameSuffix}`;

    if (isWam && group === undefined) {
      const zip = new JSZip();
      for (const file of files) zip.file(file.fileName, file.bytes);
      const bytes = await zip.generateAsync({ type: "uint8array" });
      return download(new Blob([bytes as BlobPart]), "application/zip", `${stem}-swt.zip`);
    }

    return download(new Blob([files[0].bytes as BlobPart]), "application/octet-stream", `${stem}.swt`);
  },
);
