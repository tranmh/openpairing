import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { deriveSlug } from "@/lib/slug";
import { cloneTournamentFields } from "@/lib/tournament-cloneable-fields";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { groupLabelForIndex, syncStageGroups } from "@/lib/stages/groups";
import { getStageNameTranslator } from "@/lib/api/stage-name-translator";
import type { Prisma } from "@/generated/prisma/client";
import {
  groupCountOfConfig,
  toNullableJsonInput,
} from "@/lib/stages/pipeline-admin";
import { isTeamSystem } from "@/lib/tournament-types";
import { authed, blocked, pass, route, validate } from "@/lib/api/route";
import { tournamentCopySchema } from "@/lib/validations/tournament-copy";
import { copyRoundsNeedsTestBlock } from "@/lib/test-copy";
import { refreshSquadSnapshots } from "@/lib/league/squad-store";
import { loadCopySource, writeCopyRows, type CopySource } from "@/lib/test-copy/copy-with-rounds";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { copyTournamentConfigRows, TOURNAMENT_CONFIG_INCLUDE } from "@/lib/tournament-copy-config";

type Params = { id: string };

/**
 * Body `{ test?, withRounds? }` (docs/plans/arbiter-flexibility.md, Phase 6).
 * No body: the plain copy — settings, players, teams, the pipeline's
 * definition; a fresh SETUP tournament.
 *
 * `test: true` makes a test copy: flagged (`isTestCopy`), linked to the
 * original (`testCopyOfId`), always DRAFT and never attached to an event, so
 * no public, rating, mail or aggregate surface ever shows it as a real
 * tournament. `withRounds: true` (test copies only — COPY_ROUNDS_NEEDS_TEST)
 * also carries the rounds, games, results and the pipeline's state, column
 * by column as `src/lib/test-copy/copy-fields.ts` decides, so the copy's next
 * round is paired exactly like the original's would be. The original is only
 * read (one REPEATABLE READ snapshot, no lock).
 */

export const POST = route<Params>(
  "POST /api/tournaments/[id]/copy",
  { ns: "common" },
  async (request, { id }) => {
    const tE = await getTranslations("apiError");
    // Allowed while the source runs on the offline app: it is only read (finding 53 (e)).
    const { permission, session } = authed(await requireTournamentAccess(id, { readsOnlyThisTournament: true }));
    pass(await requireConfigPermission(permission));

    // Load source tournament with all related data
    const source = await db.tournament.findUnique({
      where: { id },
      include: {
        players: {
          orderBy: { startingRank: "asc" },
        },
        teams: {
          include: { members: true },
          orderBy: { startingRank: "asc" },
        },
        // Groups: their labels are copied with the pipeline (step 3b).
        stages: { orderBy: { index: "asc" }, include: { groups: { orderBy: { index: "asc" } } } },
        ...TOURNAMENT_CONFIG_INCLUDE,
      },
    });

    if (!source) {
      return NextResponse.json(
        { error: tE("tournamentNotFound") },
        { status: 404 },
      );
    }

    // Optional body (no body = the plain copy).
    const options = validate(
      tournamentCopySchema,
      (await request.json().catch(() => null)) ?? {},
      { ns: "common", key: "validationFailed" },
    );
    const test = options.test === true;
    const withRounds = options.withRounds === true;
    if (withRounds && !test) blocked(copyRoundsNeedsTestBlock(), id);

    // Every row of the original with its rounds, as one snapshot.
    const full: CopySource | null = withRounds ? await loadCopySource(id) : null;
    if (withRounds && !full) {
      return NextResponse.json({ error: tE("tournamentNotFound") }, { status: 404 });
    }

    // Names a copied group the source has no label for (step 3b), in the
    // copier's stage-name locale (src/lib/api/stage-name-translator.ts).
    const tStages = await getStageNameTranslator(request.headers);

    const newTournament = await db.$transaction(async (tx) => {
      // 1. Create new tournament. All setting columns come from the shared
      // cloneable set (see src/lib/tournament-cloneable-fields.ts); only the
      // identity/lifecycle fields are set per-surface below.
      // chess960Sp NOT copied by a plain copy — a copied tournament draws
      // fresh; a test copy with rounds continues the original's state.
      const tournament = await tx.tournament.create({
        data: {
          ...cloneTournamentFields(source),
          name: `${source.name} (${test ? "Test" : "Copy"})`,
          status: "SETUP",
          rrHostPlayerId: null, // Host player doesn't exist in new tournament yet
          databaseKey: null,
          isInviteOnly: false,
          // A new tournament takes registrations; a rehearsal and a league division do not.
          registrationOpen: !test && !source.leagueLineups,
          registrationToken: null,
          publicSlug: deriveSlug(source.publicSlug, test ? "test" : "copy"),
          createdById: session.user.id,
          ...(test
            ? { isTestCopy: true, testCopyOfId: source.id, visibility: "DRAFT" as const }
            : {}),
          ...(full
            ? {
                status: full.status,
                koTotalRounds: full.koTotalRounds,
                koDropTogether: full.koDropTogether,
                chess960Sp: full.chess960Sp,
                // The rehearsal behaves like the original: FIDE mode's locks
                // and refusals included.
                fideMode: full.fideMode,
                fideModeRevokedAt: full.fideModeRevokedAt,
              }
            : {}),
        },
      });

      // 2–3b with rounds: every row of the original (copy-with-rounds.ts).
      const copied = full ? await writeCopyRows(tx, full, tournament.id) : null;

      // 2. Copy players and build ID map
      const playerIdMap = new Map<string, string>(copied?.player ?? []);
      for (const player of copied ? [] : source.players) {
        const newPlayer = await tx.player.create({
          data: {
            name: player.name,
            title: player.title,
            ratingNational: player.ratingNational,
            ratingInternational: player.ratingInternational,
            fideId: player.fideId,
            nationalId: player.nationalId,
            birthDate: player.birthDate,
            // The school grade: a GRADE category (and its prizes, D6.3) reads it.
            klassenstufe: player.klassenstufe,
            federation: player.federation,
            sex: player.sex,
            club: player.club,
            clubNumber: player.clubNumber,
            kFactor: player.kFactor,
            group: player.group,
            type: player.type,
            startingRank: player.startingRank,
            boardNumberPair: player.boardNumberPair,
            rankCorrection: player.rankCorrection,
            pointsAdd: player.pointsAdd,
            active: player.active,
            tournamentId: tournament.id,
          },
        });
        playerIdMap.set(player.id, newPlayer.id);
      }

      // 3. Copy teams and members
      for (const team of copied ? [] : source.teams) {
        const newTeam = await tx.team.create({
          data: {
            name: team.name,
            shortName: team.shortName,
            startingRank: team.startingRank,
            active: team.active,
            // The club the team plays for (team leagues). Its number ("Club
            // II") is one team per club and season: a plain copy may be put
            // into the same season, so it starts without one (the director
            // numbers it); a test copy is in no season and keeps it.
            leagueClubId: team.leagueClubId,
            secondLeagueClubId: team.secondLeagueClubId,
            clubTeamNumber: test ? team.clubTeamNumber : null,
            tournamentId: tournament.id,
          },
        });

        for (const member of team.members) {
          const newPlayerId = playerIdMap.get(member.playerId);
          if (newPlayerId) {
            await tx.teamMember.create({
              data: {
                boardNumber: member.boardNumber,
                playerId: newPlayerId,
                teamId: newTeam.id,
              },
            });
          }
        }
      }

      // 3b. Copy the stage-pipeline DEFINITION (multi-stage tournaments only).
      // Statuses reset to PENDING, no rounds/slots carried over — the copy is
      // a fresh SETUP tournament. Playoff mini-stages are runtime artifacts of
      // a specific tie and are skipped. Single-stage tournaments keep the
      // legacy behavior (implicit stage self-heals on first round generation).
      const definitionStages = source.stages.filter((s) => !s.isPlayoff);
      if (!copied && definitionStages.length > 1) {
        // Stage names are copied verbatim, so are the group labels; only a
        // group the source lacks is named fresh (tStages, above).
        for (const [index, stage] of definitionStages.entries()) {
          const newStage = await tx.stage.create({
            data: {
              tournamentId: tournament.id,
              index,
              name: stage.name,
              pairingSystem: stage.pairingSystem,
              status: "PENDING",
              rounds: stage.rounds,
              config: stage.config as Prisma.InputJsonValue,
              // Stage JSON columns were Zod-validated when the pipeline was
              // authored; the casts only bridge Prisma's raw JsonValue type.
              transitionRule: toNullableJsonInput(
                stage.transitionRule as Parameters<typeof toNullableJsonInput>[0],
              ),
            },
          });
          await syncStageGroups(tx, {
            tournamentId: tournament.id,
            stageId: newStage.id,
            groupCount: groupCountOfConfig(
              stage.config as Parameters<typeof groupCountOfConfig>[0],
            ),
            teamSystem: isTeamSystem(stage.pairingSystem),
            // Only the pipeline's first stage draws its roster from the
            // field; later stages are fed by the preceding stage's cut.
            seedRosterFromField: index === 0,
            groupLabel: (groupIndex) =>
              stage.groups.find((g) => g.index === groupIndex)?.label ??
              groupLabelForIndex(groupIndex, tStages),
          });
        }
      }

      // Team leagues (review finding m7): a test copy of a division in league
      // mode is in no season — its teams carry the original's live squad lists
      // as their snapshot, so the copy's lineups are checked like the original's.
      if (test && source.leagueLineups) await refreshSquadSnapshots(tx, tournament.id, new Date(), source.id);

      // 4–9. The configuration rows: tiebreaks, categories, report layouts,
      // round schedules, forbidden pairs (remapped), prizes — the shared
      // writer of every surface that copies a setup (also the season rollover).
      await copyTournamentConfigRows(tx, source, tournament.id, { playerIdMap });

      // A test copy with rounds keeps the round-robin host (a copied player).
      const host = full?.rrHostPlayerId ? playerIdMap.get(full.rrHostPlayerId) : undefined;
      if (host) {
        await tx.tournament.update({ where: { id: tournament.id }, data: { rrHostPlayerId: host } });
      }

      const copyMeta = test ? { testCopy: true, withRounds } : {};
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "TOURNAMENT_COPIED",
          entity: { type: "tournament", id },
          meta: { newTournamentId: tournament.id, newName: tournament.name, ...copyMeta },
        },
        tx,
      );
      await logAudit(
        {
          tournamentId: tournament.id,
          actor: userActor(session),
          type: "TOURNAMENT_CREATED",
          entity: { type: "tournament", id: tournament.id },
          meta: { copiedFrom: id, name: tournament.name, ...copyMeta },
        },
        tx,
      );

      return tournament;
      // A copy with rounds writes every game of the original: more than the
      // default 5 s for a large tournament.
    }, TOURNAMENT_WRITE_TX);

    // A plain copy answers as before; a test copy says so.
    return NextResponse.json({ id: newTournament.id, ...(test ? { isTestCopy: true } : {}) }, { status: 201 });
  },
);
