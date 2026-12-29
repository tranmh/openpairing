import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { compareSortKeys, getSortKey } from "@/lib/player-sorting";
import { logAudit, userActor } from "@/lib/audit";
import { isResortBlockedAfterRoundOne } from "@/lib/resort-policy";
import { shuffled } from "@/lib/shuffle";
import { resortBodySchema } from "@/lib/validations/player";
import { ApiError } from "@/lib/api-error";
import { authed, blocked, exit, pass, route, validate } from "@/lib/api/route";
import { lockTournamentPlayers } from "@/lib/rounds/lock";
import {
  assertFideModeAllows,
  FIDE_MODE_BLOCKED_I18N_KEY,
  revokeFideMode,
} from "@/lib/fide-mode";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/players/resort",
  { ns: "common" },
  async (request, { id }) => {
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    const tournament = await db.tournament.findUnique({ where: { id } });
    if (!tournament) {
      return NextResponse.json({ error: tE("tournamentNotFound") }, { status: 404 });
    }

    const roundCount = await db.round.count({
      where: { tournamentId: id, status: { not: "PENDING" } },
    });
    const isMidTournament = roundCount > 0;

    // Schedule-bound types (Berger schedule for ROUND_ROBIN / RR_TEAM, group
    // assignment for WAM, KO bracket for KNOCKOUT / KNOCKOUT_TEAM) are anchored
    // to the seed at generation time. Re-deriving startingRank after R1 would
    // silently invalidate pairings already on the board. Reject loudly. The
    // policy lives in @/lib/resort-policy so adding a new TournamentType is a
    // single-line change with a fail-safe default. The string literals below
    // are repeated for the static-analysis test in resort-guard.test.ts:
    //   "ROUND_ROBIN", "RR_TEAM", "WAM", "KNOCKOUT", "KNOCKOUT_TEAM".
    // The answer is the explained RESORT_SCHEDULE_BOUND block (class ii,
    // docs/plans/arbiter-flexibility.md, Phase 4): 409 with the legacy
    // `code: "REGENERATE_BLOCKED_SCHEDULE_BOUND"` and `error` kept.
    if (isMidTournament && isResortBlockedAfterRoundOne(tournament.type)) {
      blocked(
        {
          code: "RESORT_SCHEDULE_BOUND",
          error: { ns: "common", key: "regenerateStartingRankBlockedScheduleBound" },
          legacyCode: "REGENERATE_BLOCKED_SCHEDULE_BOUND",
        },
        id,
      );
    }

    // Body: optional { mode: "RATING" | "RANDOM", confirmSlug, sortingDisplay }.
    // RANDOM is a one-off action (no persisted setting): the arbiter
    // deliberately draws a random starting order — not FIDE-conform, always
    // confirmed in the UI, and the R1 preflight's PARTICIPANTS_NOT_SORTED
    // warning still fires so generating round 1 requires an explicit
    // "continue anyway".
    const body = validate(resortBodySchema, await request.json().catch(() => ({})), {
      ns: "apiError",
      key: "validationFailed",
    });
    const mode: "RATING" | "RANDOM" =
      body.mode === "RANDOM" ? "RANDOM" : "RATING";

    // `sortingDisplay` = "sort by this criterion instead" (pre-R1 sort
    // dialog). There is ONE criterion per tournament: it drives display, the
    // pre-R1 check and the engine's ratings (swiss-engine-run reads
    // `sortingDisplay`), so a different choice is persisted together with the
    // ranks rather than producing a list the engine would read differently.
    // See docs/plans/pre-r1-sort-transparency.md.
    const criterionOverride = body.sortingDisplay;
    if (
      criterionOverride !== undefined &&
      criterionOverride !== tournament.sortingDisplay
    ) {
      // Changing the criterion changes a tournament setting: same config
      // permission as the settings PUT (OPERATIONS collaborators → 403).
      pass(await requireConfigPermission(authResult.permission));
    }
    // The current criterion is not a change: treated like no field at all.
    const criterionChange =
      criterionOverride !== undefined && criterionOverride !== tournament.sortingDisplay;
    if (criterionOverride !== undefined) {
      if (mode === "RANDOM") {
        return NextResponse.json(
          {
            error: tE("validationFailed"),
            details: {
              formErrors: [],
              fieldErrors: { sortingDisplay: ["Only allowed with mode RATING"] },
            },
          },
          { status: 400 },
        );
      }
      if (isMidTournament && criterionChange) {
        return NextResponse.json(
          {
            code: "SORT_CRITERION_PRE_R1_ONLY",
            error: tApi("sortCriterionChangeBeforeRoundOneOnly"),
          },
          { status: 409 },
        );
      }
    }
    const criterion = criterionOverride ?? tournament.sortingDisplay;

    // Mid-tournament rerank changes the pairing seed for unpaired future rounds
    // and is NOT FIDE-conform. Require an explicit slug confirmation in that
    // case (matches the tournament-delete danger-zone pattern). Pre-R1
    // tournaments keep the old frictionless flow.
    if (isMidTournament) {
      const confirmSlug = body.confirmSlug ?? null;
      if (!confirmSlug || confirmSlug !== tournament.publicSlug) {
        return NextResponse.json(
          { error: tApi("slugConfirmationRequired") },
          { status: 400 },
        );
      }
    }

    // FIDE mode (Swiss only): a random draw, or any re-rank once rounds
    // exist, changes pairing numbers in a non-conform way. Same lock and
    // break-glass as the other FIDE-mode actions; a pre-R1 rating resort
    // stays open. See docs/plans/pre-r1-sort-transparency.md (R7).
    let fideModeRevoke = false;
    if (mode === "RANDOM" || isMidTournament) {
      try {
        fideModeRevoke = assertFideModeAllows(
          tournament,
          "STARTING_RANK_CHANGE",
          body.breakGlass === true,
        );
      } catch (err) {
        if (err instanceof ApiError) {
          return NextResponse.json(
            { code: err.code, error: tApi(FIDE_MODE_BLOCKED_I18N_KEY) },
            { status: err.status },
          );
        }
        throw err;
      }
    }

    const players = await db.player.findMany({
      where: { tournamentId: id },
    });

    // rating (per criterion) → FIDE title → name: the FIDE C.04.2 initial order.
    const sortKeyFn = getSortKey(criterion);
    const rank = (list: typeof players) => {
      const sorted =
        mode === "RANDOM"
          ? shuffled(list)
          : [...list].sort((a, b) => compareSortKeys(sortKeyFn(a), sortKeyFn(b)));
      const previousRanks = new Map(list.map((p) => [p.id, p.startingRank]));
      return sorted.map((player, index) => ({
        playerId: player.id,
        old: previousRanks.get(player.id) ?? 0,
        new: index + 1,
      }));
    };

    // Global lock order (src/lib/rounds/lock.ts): the Player rows before the
    // Tournament row. Round-1 generation writes every player (rating
    // snapshot) and then the Tournament row, a player deletion locks the
    // player rows and then the Tournament row; writing the Tournament row
    // first (revoke, sortingDisplay) could wait on them while they wait on
    // it. All players are locked in one statement first, so the per-player
    // writes below never hold some rows while waiting for others.
    await db.$transaction(async (tx) => {
      const locked = await lockTournamentPlayers(tx, id);

      // The roster as locked: a player deleted (or added) since the read
      // above is ranked as it is now — never a P2025 500 on a vanished row.
      // No player left of a non-empty roster: the tournament itself may be
      // gone (its DELETE locks the players first) → the pre-check's 404.
      const lockedIds = new Set(locked);
      const sameRoster = locked.length === players.length && players.every((p) => lockedIds.has(p.id));
      const roster = sameRoster ? players : await tx.player.findMany({ where: { tournamentId: id } });
      if (
        roster.length === 0 &&
        players.length > 0 &&
        !(await tx.tournament.findUnique({ where: { id }, select: { id: true } }))
      ) {
        exit(NextResponse.json({ error: tE("tournamentNotFound") }, { status: 404 }));
      }
      const newRanks = rank(roster);
      const changed = newRanks.filter((r) => r.old !== r.new);

      // The "not started" verdict again, read after the player lock: a
      // round-1 generation that held the players has committed by now. A
      // round generated while this waited turns a pre-R1 request into a
      // mid-tournament one: it answers the mid-tournament guards above (in
      // their order) with nothing written, and one that passes them is
      // handled exactly like a mid-tournament request (FIDE break-glass
      // revoke, STARTING_RANK_REGENERATED audit).
      let midTournament = isMidTournament;
      if (!isMidTournament) {
        const roundsNow = await tx.round.count({
          where: { tournamentId: id, status: { not: "PENDING" } },
        });
        if (roundsNow > 0) {
          midTournament = true;
          if (isResortBlockedAfterRoundOne(tournament.type)) {
            // The explained block of the pre-check (legacy code kept).
            blocked(
              {
                code: "RESORT_SCHEDULE_BOUND",
                error: { ns: "common", key: "regenerateStartingRankBlockedScheduleBound" },
                legacyCode: "REGENERATE_BLOCKED_SCHEDULE_BOUND",
              },
              id,
            );
          }
          if (criterionChange) {
            exit(
              NextResponse.json(
                {
                  code: "SORT_CRITERION_PRE_R1_ONLY",
                  error: tApi("sortCriterionChangeBeforeRoundOneOnly"),
                },
                { status: 409 },
              ),
            );
          }
          if (!body.confirmSlug || body.confirmSlug !== tournament.publicSlug) {
            exit(NextResponse.json({ error: tApi("slugConfirmationRequired") }, { status: 400 }));
          }
          try {
            fideModeRevoke = assertFideModeAllows(
              tournament,
              "STARTING_RANK_CHANGE",
              body.breakGlass === true,
            );
          } catch (err) {
            if (!(err instanceof ApiError)) throw err;
            exit(
              NextResponse.json(
                { code: err.code, error: tApi(FIDE_MODE_BLOCKED_I18N_KEY) },
                { status: err.status },
              ),
            );
          }
        }
      }

      for (const r of newRanks) {
        await tx.player.update({
          where: { id: r.playerId },
          data: { startingRank: r.new },
        });
      }

      if (fideModeRevoke) {
        await revokeFideMode(tx, id, userActor(authResult.session), "STARTING_RANK_CHANGE");
      }
      if (
        criterionOverride !== undefined &&
        criterionOverride !== tournament.sortingDisplay
      ) {
        await tx.tournament.update({
          where: { id },
          data: { sortingDisplay: criterionOverride },
        });
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "TOURNAMENT_SETTINGS_UPDATED",
            entity: { type: "tournament", id },
            before: { sortingDisplay: tournament.sortingDisplay },
            after: { sortingDisplay: criterionOverride },
            meta: { reason: "pre-r1-sort" },
          },
          tx,
        );
      }

      if (midTournament && changed.length > 0) {
        await logAudit(
          {
            tournamentId: id,
            actorUserId: authResult.session.user.id,
            type: "STARTING_RANK_REGENERATED",
            payload: { ranks: changed, reason: mode === "RANDOM" ? "random" : "manual" },
          },
          tx,
        );
      }
    }, ROUND_WRITE_TX);

    const updated = await db.player.findMany({
      where: { tournamentId: id },
      orderBy: { startingRank: "asc" },
    });

    return NextResponse.json(updated);
  },
);
