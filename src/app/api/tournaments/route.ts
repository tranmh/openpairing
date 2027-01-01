import { NextResponse } from "next/server";
import { checkSeasonPlayoffs, divisionParentRefusal } from "@/lib/league/division-settings";
import { leagueDefaultCreateData } from "@/lib/league/league-defaults";
import { isLeagueDivisionType, isSystem } from "@/lib/tournament-types";
import { wamRounds } from "@/lib/planned-rounds";
import { wamGroupSize } from "@/lib/wam/group-size-solver";
import { foreignKeyViolationOn } from "@/lib/db-errors";
import { db } from "@/lib/db";
import {
  requireArbiterOrAdmin,
  requireAuth,
  assertEventAttachable,
  canManageTournaments,
  isAdminTier,
} from "@/lib/auth-helpers";
import { tournamentFormSchema } from "@/lib/validations/tournament";
import { toTournamentDbData } from "@/lib/validations/tournament-data";
import { tournamentListQuerySchema } from "@/lib/validations/tournament-list-query";
import { loadTournamentsPage } from "@/lib/tournaments/load-tournaments-page";
import { recommendedTiebreaksFor } from "@/lib/tiebreak/types";
import { getTranslations } from "next-intl/server";
import { upsertArbiterAlias } from "@/lib/arbiter/upsert-alias";
import { ensureImplicitStage } from "@/lib/stages/ensure-stage";
import { defaultStageName } from "@/lib/stages/mapping";
import { getStageNameTranslator } from "@/lib/api/stage-name-translator";
import { authed, exit, isUniqueViolation, parseBody, pass, route, validate } from "@/lib/api/route";
import { checkFideModeTransition } from "@/lib/tournament-settings/fide-mode-rules";

/**
 * GET /api/tournaments — paginated tournament list of the signed-in account
 * (same gate as POST). Shares
 * `loadTournamentsPage` with the dashboard so scope rules can't drift:
 * `scope=all` lists every tournament for the admin
 * tier; `mine` (default) lists own + collaborations.
 *
 * `access` per row mirrors checkTournamentPermission: OWNER (admin tier or
 * creator) or the collaborator permission.
 */
export const GET = route(
  "GET /api/tournaments",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");

    const { user } = authed(await requireAuth());
    if (!canManageTournaments(user.role)) {
      return NextResponse.json({ error: tApi("forbidden") }, { status: 403 });
    }

    const params = new URL(request.url).searchParams;
    const { scope, page, pageSize, q } = validate(
      tournamentListQuerySchema,
      {
        scope: params.get("scope") ?? undefined,
        page: params.get("page") ?? undefined,
        pageSize: params.get("pageSize") ?? undefined,
        q: params.get("q") ?? undefined,
      },
      { ns: "apiError", key: "validationFailed" },
    );

    const result = await loadTournamentsPage({
      role: user.role,
      userId: user.id,
      page,
      pageSize,
      scope,
      q,
    });

    const adminTier = isAdminTier(user.role);
    const tournaments = result.items.map((t) => ({
      id: t.id,
      name: t.name,
      publicSlug: t.publicSlug,
      type: t.type,
      status: t.status,
      startDate: t.dateFrom,
      endDate: t.dateTo,
      totalRounds: t.rounds,
      playerCount: t._count.players,
      createdById: t.createdById,
      createdByName: t.createdBy?.name ?? null,
      // docs/plans/arbiter-flexibility.md, Phase 6: a rehearsal copy and its original.
      isTestCopy: t.isTestCopy,
      testCopyOfId: t.testCopyOfId,
      access:
        adminTier || t.createdById === user.id
          ? "OWNER"
          : t.collaborators[0]?.permission,
    }));

    return NextResponse.json({
      tournaments,
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      scope: result.scope,
    });
  },
);

export const POST = route(
  "POST /api/tournaments",
  { ns: "apiError" },
  async (request) => {
    const { user } = authed(await requireArbiterOrAdmin());

    const validated = await parseBody(request, tournamentFormSchema, {
      ns: "apiError",
      key: "validationFailed",
    });
    const data = toTournamentDbData(validated);

    // FIDE Mode enable rules at creation (docs/plans/fide-endorsement.md,
    // Workstream A): "no rounds yet" holds trivially, the Zod superRefine
    // pins SWISS-only, but the Dutch-pairing requirement and the
    // FIDE-incompatible settings must be checked here (they are route-side
    // by design — see the fideMode comment in validations/tournament.ts).
    // REVOKED can never be minted directly. The settings PUT's transition
    // rules, from NONE without rounds; the pairing algorithm defaults to DUTCH.
    const fideMode = checkFideModeTransition({
      currentMode: "NONE",
      requestedMode: validated.fideMode ?? "NONE",
      type: validated.type,
      algorithm: validated.pairingAlgorithm ?? "DUTCH",
      hasRounds: false,
      clubProtection: validated.clubProtection,
      accelerationType: validated.accelerationType,
    });
    if (!fideMode.ok) {
      const tTournamentApi = await getTranslations("tournamentApi");
      return NextResponse.json(
        { error: tTournamentApi(fideMode.code) },
        { status: 400 },
      );
    }

    pass(await assertEventAttachable(user.role, user.id, data.eventId ?? null));

    // Team leagues: the division above must be a division of the same season
    // (the settings PUT's rule; a new tournament has no division below it).
    // A parent deleted between this check and the insert fails its foreign
    // key: the same 400.
    const tA = await getTranslations("tournamentApi");
    const parentRefused = () =>
      NextResponse.json({ error: tA("divisionParentNotInSeason"), details: { field: "parentDivisionId" } }, { status: 400 });
    const divisionRefusal = await divisionParentRefusal(db, {
      tournamentId: "",
      eventId: data.eventId ?? null,
      parentDivisionId: data.parentDivisionId ?? null,
    });
    if (divisionRefusal) {
      return NextResponse.json({ error: tA(divisionRefusal), details: { field: "parentDivisionId" } }, { status: 400 });
    }
    // Phase 2b: the play-off division is another team tournament of the
    // season, outside the division tree; the division above is no play-off
    // division (review finding 4).
    // Only a new tournament that names a play-off division or a division
    // above can break the rule (no division names it yet).
    const playoffRefusal =
      data.playoffDivisionId || data.parentDivisionId
        ? await checkSeasonPlayoffs(db, null, { ...data, eventId: data.eventId ?? null })
        : null;
    if (playoffRefusal) {
      return NextResponse.json({ error: tA(playoffRefusal), details: { field: "playoffDivisionId" } }, { status: 400 });
    }

    // League WTO port, phase 1: a team tournament created in a league season
    // without a league setting of its own gets the SVW WTO defaults, written
    // with the row (src/lib/league/league-defaults.ts). Read only for a team
    // type named into an event.
    const eventKind =
      data.eventId && isLeagueDivisionType(validated.type)
        ? ((await db.event.findUnique({ where: { id: data.eventId }, select: { kind: true } }))?.kind ?? null)
        : null;
    const leagueDefaults = leagueDefaultCreateData(
      { ...data, type: validated.type, boardCount: data.boardCount ?? null, matchPointsForBye: data.matchPointsForBye ?? 0 },
      eventKind,
    );

    const tournament = await db.tournament
      .create({
        data: {
          ...data,
          ...(leagueDefaults?.data ?? {}),
          // A WAM's rounds follow from its group size and game format.
          ...(isSystem(validated.type, "WAM") ? { rounds: wamRounds(validated, wamGroupSize(validated.boardCount)) } : {}),
          // Players may register themselves unless the caller says otherwise;
          // a league division takes its teams from the clubs.
          registrationOpen: eventKind === "LEAGUE_SEASON" ? false : (data.registrationOpen ?? true),
          createdById: user.id,
        } as typeof data & { createdById: string },
      })
      .catch(async (err: unknown) => {
        if (foreignKeyViolationOn(err, "parentDivisionId")) exit(parentRefused());
        if (foreignKeyViolationOn(err, "playoffDivisionId")) {
          exit(NextResponse.json({ error: tA("divisionPlayoffNotInSeason"), details: { field: "playoffDivisionId" } }, { status: 400 }));
        }
        // A slug another tournament holds (requested, or generated from the
        // name): 409, no admin alert.
        if (isUniqueViolation(err)) {
          const tE = await getTranslations("apiError");
          exit(
            NextResponse.json(
              { error: tE("slugAlreadyInUse"), code: "PUBLIC_SLUG_TAKEN" },
              { status: 409 },
            ),
          );
        }
        throw err;
      });

    // Seed the type-appropriate default tiebreaks (a fresh Round-Robin used
    // to get Buchholz, which degenerates when everyone plays everyone).
    await db.tiebreakConfig.createMany({
      data: leagueDefaults?.tiebreaks
        ? leagueDefaults.tiebreaks.map((tb) => ({
            tournamentId: tournament.id,
            tiebreakType: tb.type,
            priority: tb.priority,
            parameters: (tb.parameters ?? undefined) as undefined | Record<string, boolean>,
          }))
        : recommendedTiebreaksFor(tournament.type).map((tiebreakType, i) => ({
            tournamentId: tournament.id,
            tiebreakType,
            priority: i + 1,
          })),
    });

    // Every tournament owns at least one Stage (docs/plans/multi-stage-pipeline.md
    // §Architecture decisions 2). Creating it here — synchronously, mirroring the
    // Phase-1 backfill migration exactly — means the stage CRUD/transition API
    // and the pipeline builder see a real stage 0 from the very first request
    // instead of relying on the self-heal that the rounds route performs. The
    // self-heal stays as the safety net for the paths that don't come through
    // here (copy, split, backup restore, import, pre-migration dumps).
    //
    // Non-fatal by design: a tournament that exists without its stage row is
    // repaired on first use, so a hiccup here must not fail a creation the user
    // already paid for with a filled-out wizard.
    //
    // The stage is named in the creator's stage-name locale (header from the
    // MCP dispatcher, else the UI locale; src/lib/api/stage-name-translator.ts).
    await getStageNameTranslator(request.headers)
      .then((tStages) => ensureImplicitStage(tournament, undefined, defaultStageName(tStages)))
      .catch((e) => {
        console.warn("ensureImplicitStage failed for tournament create:", e);
      });

    if (validated.chiefArbiter) {
      await upsertArbiterAlias(validated.chiefArbiter).catch((e) => {
        console.warn("upsertArbiterAlias failed for tournament create:", e);
      });
    }

    return NextResponse.json(tournament, { status: 201 });
  },
);
