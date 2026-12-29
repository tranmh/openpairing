import type { StagePairingSystem, StageStatus, TournamentType } from "@/generated/prisma/client";
import { ApiError } from "@/lib/api-error";
import { lockTournamentRow } from "@/lib/rounds/lock";
import { ENTRANTS_CHANGED_CODE, ENTRANTS_CHANGED_KEY } from "@/lib/pairing/round-generation/entrants-check";
import type { StageExecutor } from "./types";

/** Minimal shape both helpers need — keeps them callable with a partial select. */
export interface StageStatusRow {
  id: string;
  status: StageStatus;
  rounds: number;
  /**
   * The stage as the generation read it. When given, `markStageActive`
   * compares it with the committed row (a conversion appending a knockout
   * stage ends this stage with a transition rule and keeps the type).
   */
  pairingSystem?: StagePairingSystem;
  transitionRule?: unknown;
}

/**
 * `tournamentApi` key (and `code`) of the refusal below. Exported for
 * src/i18n/__tests__/lib-message-keys.test.ts.
 */
export const TYPE_CHANGED_DURING_GENERATION_KEY = "typeChangedDuringGeneration";
export const TYPE_CHANGED_DURING_GENERATION_CODE = "TOURNAMENT_TYPE_CHANGED";

/**
 * `tournamentApi` key (and `code`) of the participant refusal below: the
 * players the round was paired from are no longer the tournament's (a player
 * moved out or in, was deleted, added, imported or approved while round 1
 * was generated). The message says the player list changed and to generate
 * again. The rounds POST answers the same refusal when a pairing insert
 * fails the foreign key of a player (or team) deleted meanwhile. Exported
 * for src/i18n/__tests__/lib-message-keys.test.ts.
 */
export const PARTICIPANTS_CHANGED_DURING_GENERATION_KEY = "participantsChangedDuringGeneration";
export const PARTICIPANTS_CHANGED_DURING_GENERATION_CODE = "PARTICIPANTS_CHANGED_DURING_GENERATION";

/**
 * `tournamentApi` key (and `code`) of the predecessor refusal below: the
 * round the generation followed on was deleted while it ran. Exported for
 * src/i18n/__tests__/lib-message-keys.test.ts.
 */
export const ROUNDS_CHANGED_DURING_GENERATION_KEY = "roundsChangedDuringGeneration";
export const ROUNDS_CHANGED_DURING_GENERATION_CODE = "ROUNDS_CHANGED_DURING_GENERATION";

/**
 * The generation a round-creating transaction belongs to, as `markStageActive`
 * re-checks it under the Tournament-row lock: the type it dispatched on; for
 * round 1, the participant ids read before any engine input was built
 * (`loadParticipantIds`; `null` from round 2 on — a player move needs an
 * unstarted tournament, so only round-1 generation can meet one); from round
 * 2 on, the round it follows on (the latest non-PENDING round the prelude
 * read; `null` for round 1). Every round also carries the ids of the players
 * that were withdrawn then (`withdrawnParticipantIds`; round 1: the same
 * read): a player withdrawn or reinstated while the round was generated
 * changes the field its pairings were built from (docs/plans/arbiter-
 * flexibility.md, open item "Generation and moves": the round-robin / WAM /
 * knockout first rounds had no such check; Altbach FINDING-13: a
 * reinstatement during a later round). Absent: the active flags are not
 * compared.
 */
export interface GenerationTarget {
  id: string;
  type: TournamentType;
  participantIds: readonly string[] | null;
  withdrawnParticipantIds?: readonly string[] | null;
  /**
   * Team types: the ids of the teams withdrawn at the prelude's read. A team
   * reinstated while the round was generated changes the field its matches
   * were built from, as a player does (FINDING-13, the team twin). Absent or
   * `null` (individual types): not compared.
   */
  withdrawnTeamIds?: readonly string[] | null;
  predecessorRoundId: string | null;
}

/**
 * Every player of the tournament (no filter: withdrawn and inactive players
 * included): their ids and, of those, the withdrawn ones (`active: false`).
 * Read once before round-1 generation builds its engine input and once more
 * under the Tournament-row lock; a different id set means a player move (or
 * deletion, addition) committed in between, a different withdrawn set a
 * withdrawal or reinstatement. One statement for both.
 */
export async function loadParticipantField(
  client: { player: Pick<StageExecutor["player"], "findMany"> },
  tournamentId: string,
): Promise<{ ids: string[]; withdrawn: string[] }> {
  const rows = await client.player.findMany({ where: { tournamentId }, select: { id: true, active: true } });
  return {
    ids: rows.map((r) => r.id),
    // A row read without the flag (older mocks) counts as active.
    withdrawn: rows.filter((r) => (r as { active?: boolean }).active === false).map((r) => r.id),
  };
}

/**
 * The withdrawn teams (`Team.active = false`) of a team tournament: read before
 * a team generation builds its entrants and once more under the Tournament-row
 * lock (`markStageActive`), like the withdrawn players of `loadParticipantField`.
 */
export async function loadWithdrawnTeamIds(
  client: { team: Pick<StageExecutor["team"], "findMany"> },
  tournamentId: string,
): Promise<string[]> {
  const rows = await client.team.findMany({ where: { tournamentId, active: false }, select: { id: true, active: true } });
  // As `loadParticipantField`: a row read without the flag counts as active.
  return rows.filter((r) => (r as { active?: boolean }).active === false).map((r) => r.id);
}

/** The ids of `loadParticipantField`. */
export async function loadParticipantIds(
  client: { player: Pick<StageExecutor["player"], "findMany"> },
  tournamentId: string,
): Promise<string[]> {
  return (await loadParticipantField(client, tournamentId)).ids;
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

/**
 * Flip a stage to ACTIVE (and optionally sync its planned round count) as part
 * of the transaction that creates a round.
 *
 * Called by every round-creating transaction of the generators
 * (src/lib/pairing/round-generation/), after the round's rows and the
 * tournament's own writes (SETUP → IN_PROGRESS, koTotalRounds, the
 * round-robin length), so stage and tournament start together or not at all.
 *
 * `plannedRounds` exists because the RR / Scheveningen / Simultaneous / WAM
 * generators recompute `Tournament.rounds` from the real schedule length when
 * they materialize it; the stage mirror must not keep the stale planned value.
 * KO stages pass nothing — `rounds = 0` means "derived from the bracket".
 *
 * The Tournament step of every round-creating transaction, all seven types
 * and every knockout configuration (global lock order, src/lib/rounds/
 * lock.ts: round rows, Player rows, then the Tournament row, then Stage
 * rows). It locks the Tournament row first — already held when the
 * transaction wrote the row (round 1, a knockout's koTotalRounds, a
 * round-robin length), otherwise taken here — and holds it until commit.
 * Then, each a new statement read after the lock:
 *
 * - The type must still be `tournament.type`, the type the generation
 *   pre-read and dispatched on. A brand-new round has no round row a type
 *   conversion could meet it at; they meet here. If the conversion wrote the
 *   row first, this lock waits until it committed and sees the new type →
 *   409 `typeChangedDuringGeneration` (the throw rolls the round back). If
 *   the generation got the row first, the conversion's Tournament write
 *   waits until the generation committed, and the conversion repeats its "no
 *   started round" guard after its writes → 400.
 * - Round 1 (`participantIds` set): the participant ids must be the ones the
 *   engine input was built from. A player move takes this row last, after
 *   its Player writes, and repeats its "not started" guards; a player
 *   deletion takes it after locking the player rows. If either holds the
 *   row, this lock waits until it committed and the re-read sees the change
 *   → 409 `participantsChangedDuringGeneration` /
 *   PARTICIPANTS_CHANGED_DURING_GENERATION. If the generation got the row
 *   first, they wait and then see the round.
 * - Every round (`withdrawnParticipantIds` set): no player withdrawn at the
 *   prelude's read was reinstated meanwhile — the round was built without
 *   them → 409 `entrantsChangedDuringGeneration` /
 *   ENTRANTS_CHANGED_DURING_GENERATION (Altbach FINDING-13; round 1 also
 *   refuses a newly withdrawn player the round seats).
 * - Team types (`withdrawnTeamIds` set): no team withdrawn at the prelude's
 *   read was reinstated meanwhile — the same 409 (the team twin; the team
 *   PATCH and the team pairing editor take this row after their Team rows).
 * - Round 2+ (`predecessorRoundId` set): the round it follows on must still
 *   exist. A rounds DELETE locks its round and then this row before it
 *   re-reads the latest round: if it got the row first and deleted the
 *   predecessor, this re-read sees it gone → 409
 *   `roundsChangedDuringGeneration` / ROUNDS_CHANGED_DURING_GENERATION; if
 *   the generation got it first, the DELETE waits and then sees the new
 *   round (400 `canOnlyDeleteLatestRound`).
 * - Round 1 again: the tournament must not be in SETUP once its round 1
 *   exists. The generators move SETUP → IN_PROGRESS themselves when the
 *   prelude read SETUP; one that read IN_PROGRESS (set by hand without a
 *   round) writes nothing, and a reset (src/app/api/tournaments/[id]/reset)
 *   that committed while this waited has set SETUP meanwhile — its other
 *   effects leave the generation valid (same type, same players, no round
 *   to follow on), so the status is re-read and moved to IN_PROGRESS here
 *   instead of committing a round 1 in a SETUP tournament.
 *
 * The Stage write happens only when something changes.
 */
export async function markStageActive(
  client: StageExecutor,
  tournament: GenerationTarget,
  stage: StageStatusRow,
  plannedRounds?: number,
): Promise<void> {
  const committedType = await lockTournamentRow(client, tournament.id);
  if (committedType !== tournament.type) {
    throw new ApiError(409, TYPE_CHANGED_DURING_GENERATION_KEY, TYPE_CHANGED_DURING_GENERATION_CODE);
  }
  // A conversion that appends a knockout stage keeps the type but ends this
  // stage (transition rule) — it writes the Tournament row first, so after
  // the lock above a fresh statement sees its stage write. A generation that
  // dispatched on the stage before must not add a round to it.
  if (stage.pairingSystem !== undefined && "transitionRule" in stage) {
    const rows = await client.$queryRaw<{ pairingSystem?: StagePairingSystem; hasRule?: boolean }[]>`SELECT "pairingSystem", COALESCE(jsonb_typeof("transitionRule"), 'null') <> 'null' AS "hasRule" FROM "Stage" WHERE "id" = ${stage.id}`;
    const committed = rows?.[0];
    if (
      committed?.pairingSystem !== undefined &&
      (committed.pairingSystem !== stage.pairingSystem ||
        (committed.hasRule === true && stage.transitionRule == null))
    ) {
      throw new ApiError(409, TYPE_CHANGED_DURING_GENERATION_KEY, TYPE_CHANGED_DURING_GENERATION_CODE);
    }
  }
  const roundOne = Array.isArray(tournament.participantIds);
  // From round 2 on only a reinstatement is looked for: nobody withdrawn at
  // the prelude's read, nothing to read again.
  if (roundOne || (tournament.withdrawnParticipantIds?.length ?? 0) > 0) {
    const field = await loadParticipantField(client, tournament.id);
    if (roundOne && !sameIds(tournament.participantIds!, field.ids)) {
      throw new ApiError(409, PARTICIPANTS_CHANGED_DURING_GENERATION_KEY, PARTICIPANTS_CHANGED_DURING_GENERATION_CODE);
    }
    // The same players, but one withdrawn or reinstated meanwhile: the
    // field the pairings were built from changed. The withdraw / reinstate
    // writers are single statements outside the order: one that commits
    // after this read is a change after the round, as if it came later.
    if (Array.isArray(tournament.withdrawnParticipantIds)) {
      const before = new Set(tournament.withdrawnParticipantIds);
      const now = new Set(field.withdrawn);
      const ids = new Set(field.ids);
      // Reinstated (every round; Altbach FINDING-13 for round 2 on): the
      // round was built without them. A row deleted meanwhile is no
      // reinstatement (round 1 refuses the changed id set above).
      const reinstated = [...before].some((pid) => !now.has(pid) && ids.has(pid));
      // Withdrawn, round 1: only when the round gives them a game, a board or
      // a bye that is not their own requested bye (final review finding 7).
      // From round 2 on a newly withdrawn player is the Swiss generators'
      // check of the new round's rows (`refuseWithdrawnInNewRound`); the
      // rows of earlier rounds would make this count meaningless there.
      const withdrawn = roundOne ? [...now].filter((pid) => !before.has(pid)) : [];
      if (reinstated || (withdrawn.length > 0 && (await roundOneSeatsAny(client, tournament.id, withdrawn)))) {
        throw new ApiError(409, ENTRANTS_CHANGED_KEY, ENTRANTS_CHANGED_CODE);
      }
    }
  }
  // Team types: a team withdrawn at the prelude's read and reinstated
  // meanwhile — the round (a Swiss team round, the round-robin schedule, the
  // bracket, the round made by hand) was built without it: the same refusal
  // as a reinstated player. The team PATCH takes this row last, after its
  // Team row: one that comes first is seen here; one that comes second waits
  // until this round committed and answers the open-round notice (Swiss
  // team), as a reinstatement after the round does. A team deleted meanwhile
  // is not in the re-read: no reinstatement (the team DELETE has its own
  // refusal). Nothing withdrawn at the prelude's read: nothing to read again.
  if (tournament.withdrawnTeamIds && tournament.withdrawnTeamIds.length > 0) {
    const rows = await client.team.findMany({
      where: { id: { in: [...tournament.withdrawnTeamIds] } },
      select: { id: true, active: true },
    });
    const asked = new Set(tournament.withdrawnTeamIds);
    if (rows.some((t) => asked.has(t.id) && t.active === true)) {
      throw new ApiError(409, ENTRANTS_CHANGED_KEY, ENTRANTS_CHANGED_CODE);
    }
  }
  if (tournament.predecessorRoundId !== null && !(await roundExists(client, tournament.predecessorRoundId))) {
    throw new ApiError(409, ROUNDS_CHANGED_DURING_GENERATION_KEY, ROUNDS_CHANGED_DURING_GENERATION_CODE);
  }
  if (Array.isArray(tournament.participantIds) && (await tournamentStatus(client, tournament.id)) === "SETUP") {
    // eslint-disable-next-line tournament-status/completed-at-with-status -- SETUP → IN_PROGRESS: every write to SETUP clears completedAt, so it is NULL here; the pinned write log stays
    await client.tournament.update({ where: { id: tournament.id }, data: { status: "IN_PROGRESS" } });
  }

  const data: { status?: StageStatus; rounds?: number } = {};
  if (stage.status !== "ACTIVE") data.status = "ACTIVE";
  if (plannedRounds !== undefined && plannedRounds !== stage.rounds) {
    data.rounds = plannedRounds;
  }
  if (Object.keys(data).length === 0) return;
  await client.stage.update({ where: { id: stage.id }, data });
}

/**
 * Whether the round-1 rows written by this transaction (every round of the
 * tournament: round 1's or a round robin's whole schedule, a reused
 * placeholder included) seat one of `playerIds`: a game, a team board, or a
 * bye that is not the player's requested bye of that round (an AUTO /
 * APPROVED exclusion — written whatever the player's status, the player's
 * own announced absence).
 */
async function roundOneSeatsAny(client: StageExecutor, tournamentId: string, playerIds: string[]): Promise<boolean> {
  const games = await client.pairing.count({
    where: {
      round: { tournamentId },
      OR: [{ whitePlayerId: { in: playerIds }, blackPlayerId: { not: null } }, { blackPlayerId: { in: playerIds } }],
    },
  });
  if (games > 0) return true;
  const boards = await client.boardPairing.count({
    where: {
      teamPairing: { round: { tournamentId } },
      OR: [{ whitePlayerId: { in: playerIds } }, { blackPlayerId: { in: playerIds } }],
    },
  });
  if (boards > 0) return true;
  const byes = await client.pairing.findMany({
    where: { round: { tournamentId }, whitePlayerId: { in: playerIds }, blackPlayerId: null },
    select: { roundId: true, whitePlayerId: true },
  });
  for (const bye of byes) {
    const requested = await client.excludedRound.count({
      where: { roundId: bye.roundId, playerId: bye.whitePlayerId, status: { in: ["AUTO", "APPROVED"] } },
    });
    if (requested === 0) return true;
  }
  return false;
}

/** The tournament's status as this transaction sees it now (a plain read, a new statement). */
async function tournamentStatus(client: Pick<StageExecutor, "$queryRaw">, tournamentId: string): Promise<string | null> {
  const rows = await client.$queryRaw<{ status: string }[]>`SELECT "status" FROM "Tournament" WHERE "id" = ${tournamentId}`;
  return rows?.[0]?.status ?? null;
}

/** Whether the round row exists as committed now (a plain read, a new statement). */
async function roundExists(client: Pick<StageExecutor, "$queryRaw">, roundId: string): Promise<boolean> {
  const rows = await client.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Round" WHERE "id" = ${roundId}`;
  return (rows ?? []).length > 0;
}

/**
 * Flip a stage to COMPLETED. Only sound where the caller has established that
 * the stage itself is finished.
 *
 * TODO(Phase 4): in a real pipeline, "the active stage is finished" must trigger
 * the transition (rank → qualifiers → next stage ACTIVE) instead of completing
 * the tournament. The rounds route only calls this from its knockout
 * "tournament decided" branches, where completing the tournament and completing
 * the stage are the same event for a single-stage tournament.
 */
export async function markStageCompleted(
  client: StageExecutor,
  stage: StageStatusRow,
): Promise<void> {
  if (stage.status === "COMPLETED") return;
  await client.stage.update({
    where: { id: stage.id },
    data: { status: "COMPLETED" },
  });
}
