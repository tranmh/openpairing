import { NextResponse } from "next/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import {
  buildDwzExport,
  DwzExportNotSupportedError,
  DwzExportValidationError,
  type DwzExportCheck,
  type DwzExportIssueCode,
  type DwzGame,
  type DwzPlayer,
} from "@/lib/export/dwz-export";
import { slugify } from "@/lib/slug";
import { getTranslations } from "next-intl/server";
import { authed, blocked, route } from "@/lib/api/route";
import { testCopyRatingExportBlock } from "@/lib/test-copy";
import { DWZ_RATED_ROUNDS, dwzRatedGames } from "@/lib/dwz/rated-games";
import { isTeamSystem } from "@/lib/tournament-types";
import { AWAITING_APPROVAL_STATUSES } from "@/lib/league/match-decided";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";

/** apiError i18n key for each export-validation issue code. */
const ISSUE_KEYS: Record<DwzExportIssueCode, string> = {
  MISSING_LOCATION: "dwzExportIssueMissingLocation",
  MISSING_TIME_CONTROL: "dwzExportIssueMissingTimeControl",
  MISSING_START_DATE: "dwzExportIssueMissingStartDate",
  INVALID_ROUNDS: "dwzExportIssueInvalidRounds",
  INVALID_GAME_ROUND: "dwzExportIssueInvalidGameRound",
  TOO_FEW_PLAYERS: "dwzExportIssueTooFewPlayers",
  NO_GAMES: "dwzExportIssueNoGames",
  MISSING_BIRTH_YEAR: "dwzExportIssueMissingBirthYear",
  INVALID_STARTING_RANK: "dwzExportIssueInvalidStartingRank",
  DUPLICATE_STARTING_RANK: "dwzExportIssueDuplicateStartingRank",
};

/** One human-readable line per export-validation issue (players named). */
async function issueLines(issues: DwzExportValidationError["issues"]): Promise<string[]> {
  const tApi = await getTranslations("apiError");
  return issues.map((issue) => {
    const base = tApi(ISSUE_KEYS[issue.code]);
    if (issue.players && issue.players.length > 0) {
      return `${base}: ${issue.players.join(", ")}`;
    }
    return base;
  });
}

/** Human-readable label for each export-validation issue code. */
async function describeIssues(
  issues: DwzExportValidationError["issues"],
): Promise<string> {
  const tApi = await getTranslations("apiError");
  return `${tApi("dwzExportIncomplete")}\n${(await issueLines(issues)).join("\n")}`;
}

/** The `?check=1` answer for one failed build (see `DwzExportCheck`). */
async function checkAnswer(error: unknown): Promise<DwzExportCheck | null> {
  const tApi = await getTranslations("apiError");
  if (error instanceof DwzExportValidationError) {
    return { ok: false, title: tApi("dwzExportIncomplete"), issues: await issueLines(error.issues) };
  }
  if (error instanceof DwzExportNotSupportedError) {
    return { ok: false, title: tApi("dwzExportIncomplete"), issues: [tApi("dwzExportTypeUnsupported")] };
  }
  return null;
}

// Returns raw Responses (XML download, plain-text 4xx); route() passes them
// through untouched and only maps thrown errors.
export const GET = route<{ id: string }>(
  "GET /api/tournaments/[id]/export/dwz",
  {
    ns: "apiError",
    // Export-validation failures stay plain-text 400s.
    onError: async (error) => {
      if (error instanceof DwzExportValidationError) {
        return new Response(await describeIssues(error.issues), { status: 400 });
      }
      if (error instanceof DwzExportNotSupportedError) {
        const tApi = await getTranslations("apiError");
        return new Response(tApi("dwzExportTypeUnsupported"), { status: 400 });
      }
    },
  },
  async (request, { id }) => {
    const tApi = await getTranslations("apiError");
    authed(await requireTournamentReadAccess(id));
    const check = new URL(request.url).searchParams.get("check") === "1";

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        type: true,
        isTestCopy: true,
        testCopyOfId: true,
        location: true,
        chiefArbiter: true,
        organizer: true,
        website: true,
        remarks: true,
        ageGroups: true,
        dateFrom: true,
        dateTo: true,
        timeControl: true,
        rounds: true,
        // All players (active + withdrawn): withdrawn players who played must
        // stay in the file; the builder drops never-played inactive entries.
        players: {
          orderBy: { startingRank: "asc" },
          select: {
            id: true,
            name: true,
            startingRank: true,
            ratingInternational: true,
            fideId: true,
            nationalId: true,
            pkz: true,
            club: true,
            birthDate: true,
            sex: true,
            active: true,
          },
        },
        // The DWZ-rated rounds (src/lib/dwz/rated-games.ts).
        roundsList: DWZ_RATED_ROUNDS,
      },
    });

    if (!tournament) {
      return new Response(tApi("tournamentNotFound"), { status: 404 });
    }
    // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) keeps the
    // players' ids and holds random results: never a file for the DSB.
    if (tournament.isTestCopy) blocked(testCopyRatingExportBlock(tournament.testCopyOfId), id);

    // Map player id -> startingRank (tournamentPlayerNumber reference).
    const rankById = new Map<string, number>();
    for (const p of tournament.players) rankById.set(p.id, p.startingRank);

    // One continuous game list in real play order, across every stage of a
    // pipeline (see src/lib/dwz/rated-games.ts).
    const games: DwzGame[] = dwzRatedGames(tournament.roundsList).map((game) => ({
      round: game.round,
      whiteStartingRank: rankById.get(game.whitePlayerId) ?? null,
      blackStartingRank: game.blackPlayerId
        ? (rankById.get(game.blackPlayerId) ?? null)
        : null,
      result: game.result,
    }));

    const players: DwzPlayer[] = tournament.players.map((p) => ({
      startingRank: p.startingRank,
      name: p.name,
      ratingInternational: p.ratingInternational,
      fideId: p.fideId,
      nationalId: p.nationalId,
      pkz: p.pkz,
      club: p.club,
      birthDate: p.birthDate,
      sex: p.sex,
      active: p.active,
    }));

    let xml: string;
    try {
      xml = buildDwzExport(
        {
          id: tournament.id,
          name: tournament.name,
          type: tournament.type,
          location: tournament.location,
          timeControl: tournament.timeControl,
          dateFrom: tournament.dateFrom,
          dateTo: tournament.dateTo,
          rounds: tournament.rounds,
          website: tournament.website,
          remarks: tournament.remarks,
          ageGroups: tournament.ageGroups,
          // Trimmed-or-null chain: an empty-string chiefArbiter must not
          // shadow the organizer (nor the builder's system-name default).
          sender:
            tournament.chiefArbiter?.trim() ||
            tournament.organizer?.trim() ||
            null,
        },
        players,
        games,
      );
    } catch (error) {
      const answer = check ? await checkAnswer(error) : null;
      if (answer) return NextResponse.json(answer);
      throw error;
    }
    if (check) {
      // Team leagues (final review): results the file carries that the
      // director has not approved yet are named before the download, as the
      // SWT export names them in its notes.
      const unapproved = isTeamSystem(tournament.type)
        ? await db.teamPairing.findMany({
            where: {
              round: { tournamentId: id, ...DWZ_RATED_ROUNDS.where },
              awayTeamId: { not: null },
              reportStatus: { in: [...AWAITING_APPROVAL_STATUSES] },
            },
            orderBy: [{ round: { roundNumber: "asc" } }, ...TEAM_MATCH_ORDER],
            select: { round: { select: { roundNumber: true } }, homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } } },
          })
        : [];
      if (unapproved.length === 0) return NextResponse.json({ ok: true } satisfies DwzExportCheck);
      return NextResponse.json({
        ok: true,
        title: tApi("dwzExportUnapproved", { count: unapproved.length }),
        notices: unapproved.map((m) => tApi("dwzExportUnapprovedMatch", { round: m.round.roundNumber, home: m.homeTeam.name, away: m.awayTeam?.name ?? "" })),
      } satisfies DwzExportCheck);
    }

    // slugify can return "" for fully non-Latin names — avoid ".dwz.xml".
    const filename = `${slugify(tournament.name) || "tournament"}.dwz.xml`;

    return new Response(xml, {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  },
);
