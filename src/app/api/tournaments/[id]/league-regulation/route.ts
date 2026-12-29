import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { AUDIT_TOURNAMENT_FIELDS } from "@/lib/audit/fields/tournament";
import { authed, blocked, exit, parseBody, pass, route } from "@/lib/api/route";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";
import { answerBlocks } from "@/lib/league/match-facts-route";
import { regulationPresetBlocks } from "@/lib/league/regulation-apply";
import { checkSettingsLocks, checkTestCopySettings } from "@/lib/tournament-settings/settings-locks";
import { readSettingsRoundFacts } from "@/lib/tournament-settings/round-facts";
import { fideModeBlockedSettingsChange } from "@/lib/tournament-settings/fide-mode-rules";
import { assertFideModeAllows } from "@/lib/fide-mode";
import { hasLeagueTableZones } from "@/lib/tournament-types";
import { REGULATION_PRESETS, regulationLineupRulesText, regulationTiebreakConfig } from "@/lib/league/regulation-presets";
import { squadRulesText } from "@/lib/league/squad-rules";
import { isValidTeamByeMatchPoints } from "@/lib/team/bye-points";
import { leagueRegulationSchema } from "@/lib/validations/league";
import { lockTournamentRow } from "@/lib/rounds/lock";

type Params = { id: string };

/**
 * POST /api/tournaments/[id]/league-regulation { preset } — apply a league
 * regulation preset (docs/plans/team-leagues.md, Phase 2b;
 * src/lib/league/regulation-presets.ts) to a division: its scoring, its
 * regulation options and its tiebreak order, in one transaction, each change
 * in the activity log (TOURNAMENT_SETTINGS_UPDATED, TIEBREAK_CONFIG_UPDATED).
 * A team league table only (a team round robin or team Swiss): a cup has no
 * table to rank. A team bye's match points that no longer fit the scoring
 * become 0 (a free round is worth nothing in these regulations, finding P4).
 *
 * Review finding 15 of Phase 2b: rounds with results and the bye reset are
 * explained class-i blocks (src/lib/league/regulation-apply.ts) the director
 * accepts with `acknowledge`; the settings PUT's rules (test copy, FIDE-mode
 * lock, `checkSettingsLocks`) run on the merged record; the public slug's
 * pages are revalidated along with the id's.
 */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/league-regulation",
  { ns: "common" },
  async (request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));
    const body = await parseBody(request, leagueRegulationSchema, { ns: "common", key: "validationFailed" });
    const { preset } = body;
    const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });
    const tLeague = await getTranslations("leagueApi");

    const result = await db.$transaction(async (tx) => {
      await lockTournamentRow(tx, id);
      const current = await tx.tournament.findUnique({
        where: { id },
        select: {
          ...AUDIT_TOURNAMENT_FIELDS,
          id: true,
          boardCount: true,
          publicSlug: true,
          isTestCopy: true,
          eventId: true,
          visibility: true,
          fideMode: true,
          koGamesPerMatch: true,
          koBracketFormat: true,
          koSeedingMethod: true,
          chess960: true,
          chess960Mode: true,
          chess960Sp: true,
          onlinePlay: true,
          onlineBaseMinutes: true,
          onlineIncrementSeconds: true,
          pairingAlgorithm: true,
          pairingEngine: true,
        },
      });
      if (!current) exit(NextResponse.json({ error: tLeague("tournamentNotFound") }, { status: 404 }));
      if (!hasLeagueTableZones(current.type)) {
        exit(NextResponse.json({ error: tLeague("regulationNotATable") }, { status: 400 }));
      }
      const { settings } = REGULATION_PRESETS[preset];
      const matchPointsForBye = isValidTeamByeMatchPoints(current.matchPointsForBye, { ...settings, boardCount: current.boardCount }, current.boardCount)
        ? current.matchPointsForBye
        : 0;
      // The settings PUT's rules, the request naming the preset's fields only
      // (a field not named never counts as a change). No preset writes a
      // field they guard — `presetTouchesLockedFields`, pinned by a test — so
      // they pass today; run here so a preset that ever does is held to them.
      const named = { type: current.type, rounds: current.rounds, ...settings, matchPointsForBye };
      const testCopy = checkTestCopySettings(current, { visibility: current.visibility, eventId: current.eventId }, true);
      if (testCopy.block) blocked(testCopy.block, id);
      if (current.fideMode === "ACTIVE") {
        // The type says it: `named` shares no field with the FIDE-locked ones.
        const fideAction = fideModeBlockedSettingsChange(current, named as Parameters<typeof fideModeBlockedSettingsChange>[1]);
        if (fideAction) assertFideModeAllows(current, fideAction, false);
      }
      const locked = checkSettingsLocks(current, named, await readSettingsRoundFacts(tx, id));
      if (locked) blocked(locked, id);
      // What the director accepts: results that are re-ranked, a bye reset.
      const roundsWithResults = await tx.round.count({
        where: { tournamentId: id, status: { in: ["IN_PROGRESS", "COMPLETED"] } },
      });
      const accepted = answerBlocks(
        regulationPresetBlocks({ roundsWithResults, byeBefore: current.matchPointsForBye, byeAfter: matchPointsForBye }),
        acks,
        id,
      );
      // League WTO port, phase 1: the lineup values merge into the stored
      // rules (the switches stay); the squad-list rules are the preset's.
      const leagueLineupRules = regulationLineupRulesText(preset, current.leagueLineupRules ?? null);
      const leagueSquadRules = squadRulesText(REGULATION_PRESETS[preset].squadRules);
      const after = await tx.tournament.update({
        where: { id },
        data: { ...settings, matchPointsForBye, leagueLineupRules, leagueSquadRules },
        select: { ...AUDIT_TOURNAMENT_FIELDS, id: true },
      });
      const beforeTiebreaks = await tx.tiebreakConfig.findMany({
        where: { tournamentId: id },
        orderBy: { priority: "asc" },
        select: { tiebreakType: true, priority: true, parameters: true },
      });
      const tiebreaks = regulationTiebreakConfig(preset);
      await tx.tiebreakConfig.deleteMany({ where: { tournamentId: id } });
      await tx.tiebreakConfig.createMany({
        data: tiebreaks.map((tb) => ({
          tournamentId: id,
          tiebreakType: tb.type,
          priority: tb.priority,
          parameters: (tb.parameters ?? undefined) as undefined | Record<string, boolean>,
        })),
      });
      const actor = userActor(authResult.session);
      for (const block of accepted) {
        await logAudit(
          {
            tournamentId: id,
            actor,
            type: "BLOCK_OVERRIDDEN",
            entity: { type: "tournament", id },
            meta: { block: block.code, action: "applyRegulationPreset", regulationPreset: preset, ...(block.params ?? {}) },
          },
          tx,
        );
      }
      await logAudit(
        {
          tournamentId: id,
          actor,
          type: "TOURNAMENT_SETTINGS_UPDATED",
          entity: { type: "tournament", id },
          before: auditBefore(current),
          after,
          meta: { regulationPreset: preset },
        },
        tx,
      );
      await logAudit(
        {
          tournamentId: id,
          actor,
          type: "TIEBREAK_CONFIG_UPDATED",
          entity: { type: "tournament", id },
          before: { tiebreaks: beforeTiebreaks },
          after: { tiebreaks },
          meta: { regulationPreset: preset },
        },
        tx,
      );
      return {
        preset,
        settings: { ...settings, matchPointsForBye, leagueLineupRules, leagueSquadRules },
        tiebreaks,
        publicSlug: current.publicSlug,
      };
    });

    revalidatePath(`/tournaments/${id}/edit`);
    revalidatePath(`/tournaments/${id}/standings`);
    revalidatePath(`/public/tournaments/${id}`);
    if (result.publicSlug) revalidatePath(`/public/tournaments/${result.publicSlug}`);
    const { publicSlug: _slug, ...answer } = result;
    return NextResponse.json(answer);
  },
);

/** The audited columns of the row read (the lock-rule columns are not audited here). */
function auditBefore<T extends Record<string, unknown>>(row: T): Partial<T> {
  return Object.fromEntries(Object.keys(AUDIT_TOURNAMENT_FIELDS).map((key) => [key, row[key]])) as Partial<T>;
}
