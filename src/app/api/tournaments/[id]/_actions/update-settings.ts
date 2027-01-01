import { carryToStages } from "@/lib/main-tournament/cascade";
import { loadMainOf } from "@/lib/follow-up/links";
import { fillFreedPlaces } from "@/lib/registration/waitlist";
import { applyLeagueDefaultsTx } from "@/lib/league/league-defaults";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { assertEventAttachable } from "@/lib/auth-helpers";
import { checkFideModeTransition, fideModeBlockedSettingsChange } from "@/lib/tournament-settings/fide-mode-rules";
import {
  changesKoBracketShape,
  changesOnlineSettings,
  checkSettingsLocks,
  checkSettingsStructure,
  checkTestCopySettings,
  lowersRounds,
  type SettingsRoundFacts,
} from "@/lib/tournament-settings/settings-locks";
import { checkPendingRoundsAbove, readPendingRoundsAbove } from "@/lib/tournament-settings/pending-rounds-above";
import { lockTournamentRounds } from "@/lib/rounds/lock";
import {
  countRunningOnlineGames,
  readSettingsRoundFacts,
  sameSettingsRoundFacts,
  settingsLockRoundsWhere,
} from "@/lib/tournament-settings/round-facts";
import { toTournamentUpdateData } from "@/lib/validations/tournament-data";
import { parseTournamentSettingsUpdate } from "@/lib/validations/tournament-settings";
import { upsertArbiterAlias } from "@/lib/arbiter/upsert-alias";
import { logAudit, userActor } from "@/lib/audit";
import { AUDIT_TOURNAMENT_FIELDS } from "@/lib/audit/fields/tournament";
import { syncSingleStageRounds } from "@/lib/stages/ensure-stage";
import { syncTournamentStatus } from "@/lib/tournament-status";
import {
  assertFideModeAllows,
  revokeFideMode,
  type FideModeBlockedAction,
} from "@/lib/fide-mode";
import { blocked, exit, isUniqueViolation, pass } from "@/lib/api/route";
import { fireTournamentCompleted } from "@/lib/tournament-completed-hooks";
import { refreshKoRounds } from "@/lib/rounds/ko-refresh";
import type { PutActionContext } from "./context";
import { checkDivisionParentInTx, checkDivisionParentUpdate, leagueLineupsLocked, lockDivisionSeasons } from "@/lib/league/division-settings";
import { STAGE_SYSTEMS, isBracketSystem, isKnockoutSystem } from "@/lib/tournament-types";

/** The systems a bracket is drawn by (knockout, team knockout, placement). */
const BRACKET_STAGE_SYSTEMS = STAGE_SYSTEMS.filter((system) => isBracketSystem(system));

/**
 * PUT without an `action`: the settings form. The body is validated as the
 * record it produces, the settings locks, the test-copy rules and the FIDE
 * mode rules decide, then one transaction writes the settings (audited),
 * mirrors a changed round count into the implicit stage and the status, and
 * records a FIDE-mode enable or revoke.
 */
export async function updateSettings({ id, body, authResult, tE, tApi }: PutActionContext): Promise<Response> {
  // Guard against corrupting an in-progress tournament via the plain
  // settings PUT. Type conversion has its own dedicated action
  // (convertType) with type-pair-specific reset logic (recomputed rounds,
  // cleared RR/Swiss-only fields, etc.) — the generic settings form must
  // never perform a type change itself, regardless of round state.
  // Shrinking `rounds` below a round that has already been generated would
  // orphan that round's pairings/results, so it is rejected unconditionally
  // too (raising `rounds` is always safe).
  // Every scalar column: the body is validated as the record it produces
  // (the stored row with the body's fields over it, follow-up F-B11), so a
  // partial body needs nothing the row already has and the cross-field
  // rules see the stored value of an omitted field instead of undefined.
  const currentTournament = await db.tournament.findUnique({ where: { id } });
  const validated = parseTournamentSettingsUpdate(body, currentTournament);
  // Only the fields the body names are written (follow-up F-A6 of
  // altbach-day FINDING-08): an omitted field keeps its value — the event,
  // the descriptions, the visibility, the slug (every public link, QR code
  // and kiosk URL depends on it) —, an explicit null / "" clears it.
  const data = toTournamentUpdateData(validated, body, currentTournament);
  // A further stage has its address from the main tournament.
  if (await loadMainOf(id)) delete data.publicSlug;

  pass(
    await assertEventAttachable(
      authResult.role,
      authResult.session.user.id,
      data.eventId ?? null,
    ),
  );
  // Team leagues: the division above is a division of the same season.
  const divisionRefusal = currentTournament && (await checkDivisionParentUpdate(db, currentTournament, data));
  if (divisionRefusal) exit(NextResponse.json({ error: tApi(divisionRefusal) }, { status: 400 }));

  // A body without `matchPointsForBye` keeps the stored value, which must
  // still fit a changed scoring system / board count (altbach-day
  // FINDING-16): the merged record above carries it into the schema's rule.
  let fideModeEnable = false;
  let fideModeRevokeAction: FideModeBlockedAction | null = null;
  // The rounds the locks and the FIDE rules decide on: the rounds that are
  // not PENDING placeholders (their count and the latest round number;
  // round-facts.ts, the same facts the edit page gives the form). Read
  // before the transaction (a friendly early answer) and again inside it,
  // after the update.
  // Online play: a request that changes it or its time control reads the
  // running games (ACTIVE / PAUSED), the fact of the online lock.
  const changesOnline = currentTournament !== null && changesOnlineSettings(currentTournament, validated);
  const readRoundFacts = async (
    client: Pick<typeof db, "round" | "onlineGame">,
    counted?: SettingsRoundFacts,
  ): Promise<SettingsRoundFacts> => {
    const read = counted ?? (await readSettingsRoundFacts(client, id));
    const facts = changesOnline
      ? { ...read, runningOnlineGames: await countRunningOnlineGames(client, id) }
      : read;
    // An appended bracket stage (review finding 5): its rounds (not PENDING
    // either) lock the bracket shape of a type that is no knockout type.
    if (
      !currentTournament ||
      facts.roundCount === 0 ||
      isKnockoutSystem(validated.type) ||
      !changesKoBracketShape(currentTournament, validated)
    ) {
      return facts;
    }
    const bracketRoundCount = await client.round.count({
      where: {
        ...settingsLockRoundsWhere(id),
        OR: [
          { pairingSystem: { in: BRACKET_STAGE_SYSTEMS } },
          { stage: { pairingSystem: { in: BRACKET_STAGE_SYSTEMS } } },
        ],
      },
    });
    return { ...facts, bracketRoundCount };
  };
  const roundFacts = currentTournament ? await readRoundFacts(db) : null;
  // Team leagues, Phase 4: league mode decides how the matches get their
  // boards (lineups or the first members) — fixed once round 1 exists.
  if (currentTournament && roundFacts && leagueLineupsLocked(currentTournament, data, roundFacts.roundCount)) {
    exit(NextResponse.json({ error: tApi("leagueLineupsLockedAfterRound1") }, { status: 400 }));
  }
  // The round-dependent answers, the same before and inside the
  // transaction: an exit / block inside it rolls the write back.
  const structureRule = (facts: SettingsRoundFacts) => {
    if (!currentTournament) return;
    const structure = checkSettingsStructure(currentTournament, validated, facts);
    if (structure && "code" in structure) {
      exit(NextResponse.json({ error: tApi(structure.code) }, { status: 400 }));
    }
    if (structure) blocked(structure.block, id);
  };
  // Lowered `rounds`: no PENDING round above it may hold rows (bye requests,
  // exclusions); the empty ones above it are deleted (review F6,
  // pending-rounds-above.ts). Before the transaction and again under the
  // round locks.
  const lowering = currentTournament !== null && lowersRounds(currentTournament, validated);
  const pendingRule = async (client: Parameters<typeof readPendingRoundsAbove>[0]) => {
    const rule = checkPendingRoundsAbove(validated.rounds, await readPendingRoundsAbove(client, id, validated.rounds));
    if ("block" in rule) blocked(rule.block, id);
    return rule.deleteIds;
  };
  // The stages the FIDE enable rule names a non-Swiss one of (final review,
  // finding 4(a)); read only when the request switches FIDE mode on.
  const fideStages =
    currentTournament?.fideMode === "NONE" && validated.fideMode === "ACTIVE"
      ? await db.stage.findMany({
          where: { tournamentId: id },
          select: { name: true, pairingSystem: true },
          orderBy: { index: "asc" },
        })
      : [];
  const fideTransition = (facts: SettingsRoundFacts) => {
    if (!currentTournament) return null;
    const transition = checkFideModeTransition({
      currentMode: currentTournament.fideMode,
      requestedMode: validated.fideMode ?? currentTournament.fideMode,
      type: validated.type,
      algorithm: validated.pairingAlgorithm ?? currentTournament.pairingAlgorithm,
      hasRounds: facts.roundCount > 0,
      clubProtection: validated.clubProtection,
      accelerationType: validated.accelerationType,
      stages: fideStages,
    });
    if (!transition.ok) {
      exit(NextResponse.json({ error: tApi(transition.code, transition.params) }, { status: 400 }));
    }
    return transition;
  };
  if (currentTournament && roundFacts) {
    // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) stays a private
    // draft outside every event (the event hub is public). `isTestCopy` and
    // `testCopyOfId` are not form fields: the schema strips them, so the
    // settings PUT never writes them.
    const testCopy = checkTestCopySettings(currentTournament, data, body.visibility !== undefined);
    if (testCopy.forceDraft) data.visibility = "DRAFT";
    if (testCopy.block) blocked(testCopy.block, id);

    structureRule(roundFacts);
    if (lowering) await pendingRule(db);

    // --- FIDE Mode (docs/plans/fide-endorsement.md, Workstream A) ---
    // Transition rules first (enable is gated, disable is impossible, REVOKED
    // is permanent), then the hard lock on the settings that FIDE mode
    // freezes. A blocked change throws ApiError (409 + FIDE_MODE_LOCKED) from
    // assertFideModeAllows unless the request carries `breakGlass: true`, in
    // which case the mode is irreversibly revoked inside the same transaction
    // as the settings write.
    const currentMode = currentTournament.fideMode;
    const transition = fideTransition(roundFacts);
    fideModeEnable = transition?.enable === true;
    if (currentMode === "ACTIVE" && !fideModeEnable) {
      const blocked = fideModeBlockedSettingsChange(currentTournament, validated);
      if (
        blocked &&
        assertFideModeAllows(currentTournament, blocked, body.breakGlass === true)
      ) {
        fideModeRevokeAction = blocked;
        // The revoke (below, in the transaction) owns the fideMode write —
        // the form still carries "ACTIVE" and must not resurrect it.
        delete (data as Record<string, unknown>).fideMode;
      }
    }

    // The knockout bracket shape and Chess960, frozen once a round exists.
    const locked = checkSettingsLocks(currentTournament, validated, roundFacts);
    if (locked) blocked(locked, id);
  }

  // Set inside the transaction, fired after its commit (badges, D2).
  let completedNow = false;
  const tournament = await db.$transaction(async (tx) => {
    // Lowering: every round first (global lock order: Round rows before the
    // Tournament row), then the placeholders above the new count read anew.
    let emptyPlaceholders: string[] = [];
    if (lowering) {
      await lockTournamentRounds(tx, id);
      emptyPlaceholders = await pendingRule(tx);
    }
    // Team leagues: the seasons' Tournament rows (ascending id, this one
    // included) and then their Event rows, before the update — the order of
    // every writer over an event's tournaments; the link checks below run
    // under them (review finding 16 of Phase 2b: no 40P01 between two PUTs).
    if (currentTournament) await lockDivisionSeasons(tx, currentTournament, data);
    const before = await tx.tournament.findUnique({
      where: { id },
      select: AUDIT_TOURNAMENT_FIELDS,
    });
    let after = await tx.tournament.update({
      where: { id },
      data,
      select: { ...AUDIT_TOURNAMENT_FIELDS, id: true },
    });
    // League WTO port, phase 1: a team tournament moved into a league season
    // without a league setting of its own gets the SVW WTO defaults
    // (src/lib/league/league-defaults.ts); the audit entry shows them.
    if (data.eventId && data.eventId !== currentTournament?.eventId && (await applyLeagueDefaultsTx(tx, id))) {
      after = await tx.tournament.findUniqueOrThrow({ where: { id }, select: { ...AUDIT_TOURNAMENT_FIELDS, id: true } });
    }
    // Team leagues: the division above and the play-off links once more
    // under the season's locks (two concurrent PUTs cannot close a cycle); a
    // move out of the season clears the links of the divisions below this one.
    if (currentTournament) {
      const refusal = await checkDivisionParentInTx(tx, currentTournament, data);
      if (refusal) exit(NextResponse.json({ error: tApi(refusal) }, { status: 400 }));
    }
    // The round facts once more, under the Tournament row the update holds:
    // a generation that held the row first (its Tournament step) has
    // committed, so a round 1 created after the pre-check — or a PENDING
    // round 1 it turned into the paired one — is visible here. Changed facts
    // (count or latest round number) re-run the round-dependent rules
    // (structure, FIDE enable, bracket / Chess960 locks); their exit rolls
    // the write back. A generation that takes the row after this commit is
    // not met here (the same window as the conversion's re-check,
    // convert-before-rounds.ts).
    if (currentTournament && roundFacts) {
      const counted = await readSettingsRoundFacts(tx, id);
      // A game started meanwhile (a round start does not wait for this row)
      // locks online play as well: counted again here.
      if (!sameSettingsRoundFacts(counted, roundFacts) || changesOnline) {
        const facts = await readRoundFacts(tx, counted);
        structureRule(facts);
        if (fideModeEnable) fideTransition(facts);
        // League mode, as the rules beside it (review finding m10).
        if (leagueLineupsLocked(currentTournament, data, facts.roundCount)) {
          exit(NextResponse.json({ error: tApi("leagueLineupsLockedAfterRound1") }, { status: 400 }));
        }
        const lockedNow = checkSettingsLocks(currentTournament, validated, facts);
        if (lockedNow) blocked(lockedNow, id);
      }
    }
    // The empty placeholders above the lowered count (rows this transaction
    // locked first).
    if (emptyPlaceholders.length > 0) {
      await tx.round.deleteMany({ where: { id: { in: emptyPlaceholders }, status: "PENDING" } });
    }
    if (currentTournament) await carryToStages(tx, currentTournament);
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(authResult.session),
        type: "TOURNAMENT_SETTINGS_UPDATED",
        entity: { type: "tournament", id },
        before: before ?? undefined,
        after,
      },
      tx,
    );
    // A changed round count: the implicit stage mirrors it, and the status
    // is re-derived from it — raising `rounds` after the last round
    // auto-completed the tournament must reopen it (generation refuses a
    // COMPLETED tournament), lowering it to the played count completes it.
    // An unchanged count leaves the status alone (a manual setStatus stays).
    if (before && before.rounds !== after.rounds) {
      await syncSingleStageRounds(tx, id, after.rounds);
      const status = await syncTournamentStatus(id, tx, { scheduleChanged: true });
      if (status) after.status = status;
      completedNow = status === "COMPLETED" && before.status !== "COMPLETED";
    }
    if (fideModeEnable) {
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "FIDE_MODE_ENABLED",
          entity: { type: "tournament", id },
          before: { fideMode: "NONE" },
          after: { fideMode: "ACTIVE" },
        },
        tx,
      );
    }
    if (fideModeRevokeAction) {
      // The answer shows the revoked mode, not the row updated before it.
      Object.assign(
        after,
        await revokeFideMode(tx, id, userActor(authResult.session), fideModeRevokeAction),
      );
    }
    return after;
  }).catch((err: unknown) => {
    // A slug another tournament holds fails the update's unique key: rolled
    // back, answered 409 (no admin alert). Only when the body names a slug —
    // no other unique column is written here.
    if (data.publicSlug !== undefined && isUniqueViolation(err)) {
      exit(
        NextResponse.json(
          { error: tE("slugAlreadyInUse"), code: "PUBLIC_SLUG_TAKEN" },
          { status: 409 },
        ),
      );
    }
    throw err;
  });

  if (completedNow) fireTournamentCompleted(id);
  // More places or a later deadline: the waiting list moves up.
  if (validated.registrationMaxPlayers !== undefined || validated.registrationDeadline !== undefined || validated.registrationOpen !== undefined) await fillFreedPlaces(id);
  // "Play every game" switched over: an open bracket round may be complete now, or open again.
  if (currentTournament && validated.koPlayAllGames !== undefined && validated.koPlayAllGames !== currentTournament.koPlayAllGames) await refreshKoRounds(id);

  if (validated.chiefArbiter) {
    await upsertArbiterAlias(validated.chiefArbiter).catch((e) => {
      console.warn("upsertArbiterAlias failed for tournament update:", e);
    });
  }

  return NextResponse.json(tournament);
}
