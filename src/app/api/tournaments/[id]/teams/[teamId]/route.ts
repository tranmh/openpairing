import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { teamPatchSchema } from "@/lib/validations/team";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { authed, blocked, exit, isRecordNotFound, parseBody, route } from "@/lib/api/route";
import { roundList } from "@/lib/blocks/params";
import { noticePayload } from "@/lib/api/late-entry";
import { loadReinstatedTeamNotice } from "@/lib/late-entry/reinstated";
import { lockTournamentRow } from "@/lib/rounds/lock";
import { lockForTeamDeletion } from "@/lib/rounds/team-deletion";
import { rerunOnRoundSetChange, RERUN } from "@/lib/rounds/tournament-wide";
import { lockTournamentRounds } from "@/lib/rounds/lock";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";
import { syncTournamentStatus } from "@/lib/tournament-status";
import {
  recomputeWithdrawalRounds,
  roundsWithOpenTeamMatch,
  teamWithdrawalTx,
  withdrawalRuleOn,
  type WithdrawalOutcome,
  type WithdrawalStep,
} from "@/lib/league/team-withdrawal-apply";

type Params = { id: string; teamId: string };

/**
 * The stored withdrawal round (Team leagues, Phase 2b, finding P7): stored
 * only when the director names it (the withdraw dialog's round, or a later
 * correction of a withdrawn team) — the results up to it stand (SVW WTO
 * § 8 (2)). A withdrawal without a round stores nothing: every table keeps
 * inferring the cutoff from the team's last appearance (`withStoredCutoffs`,
 * the rule of `tiebreak/withdrawal.ts`), exactly as before the column. A
 * reinstatement clears it. Answers the 400 of a round outside the
 * tournament's rounds or of a round named for a team that stays active.
 */
async function withdrawalRound(
  tx: Prisma.TransactionClient,
  tournamentId: string,
  body: { active?: boolean; withdrawnAfterRound?: number | null },
  before: { active: boolean } | null,
): Promise<{ withdrawnAfterRound?: number | null }> {
  if (!before) return {};
  if (body.active === true) return { withdrawnAfterRound: null };
  const round = body.withdrawnAfterRound;
  if (round === undefined || round === null) return {};
  const withdrawnAfter = body.active === false || !before.active;
  const tApi = () => getTranslations("tournamentApi");
  if (!withdrawnAfter) {
    exit(NextResponse.json({ error: (await tApi())("withdrawnAfterRoundActiveTeam") }, { status: 400 }));
  }
  const [tournament, last] = await Promise.all([
    tx.tournament.findUnique({ where: { id: tournamentId }, select: { rounds: true } }),
    tx.round.findFirst({ where: { tournamentId }, orderBy: { roundNumber: "desc" }, select: { roundNumber: true } }),
  ]);
  const max = Math.max(tournament?.rounds ?? 0, last?.roundNumber ?? 0);
  if (round > max) {
    exit(NextResponse.json({ error: (await tApi())("withdrawnAfterRoundOutOfRange", { max }) }, { status: 400 }));
  }
  return {};
}

/**
 * The § 8 (2) step a PATCH asks for (league WTO port, phase 5): withdraw an
 * active team, name the round of a withdrawn team again, or reinstate it.
 * Null: the PATCH changes neither (a rename, an unchanged flag).
 */
function withdrawalStepOf(
  body: { active?: boolean; withdrawnAfterRound?: number | null },
  before: { active: boolean; withdrawnAfterRound: number | null },
): WithdrawalStep | null {
  if (body.active === true) return before.active ? null : { kind: "reinstate" };
  const round = body.withdrawnAfterRound === undefined ? before.withdrawnAfterRound : body.withdrawnAfterRound;
  if (body.active === false && before.active) return { kind: "withdraw", withdrawnAfterRound: round };
  if (!before.active && body.withdrawnAfterRound !== undefined && body.withdrawnAfterRound !== before.withdrawnAfterRound) {
    return { kind: "correct", withdrawnAfterRound: round };
  }
  return null;
}

/** The audit meta of the treatment (SVW WTO § 8 (2)): which rule, the count, what was written or reset. */
function withdrawalMeta(w: WithdrawalOutcome | null): Record<string, unknown> {
  if (!w || (w.treatment === null && w.reset === 0)) return {};
  return { withdrawalTreatment: { treatment: w.treatment, finished: w.finished, total: w.total, forfeited: w.forfeited, reset: w.reset } };
}

/**
 * Prisma P2025 (record to update/delete not found) → 404 teamNotFound, as
 * the hand-written catch blocks of both handlers did.
 */
async function teamNotFoundOnP2025(error: unknown): Promise<Response | undefined> {
  if (isRecordNotFound(error)) {
    const tApi = await getTranslations("tournamentApi");
    return NextResponse.json({ error: tApi("teamNotFound") }, { status: 404 });
  }
  return undefined;
}

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/teams/[teamId]",
  {
    ns: "common",
    validation: { ns: "common", key: "validationFailed", details: false },
    onError: teamNotFoundOnP2025,
  },
  async (request, { id, teamId }) => {
    const authResult = authed(await requireTournamentAccess(id));

    const validated = await parseBody(request, teamPatchSchema, {
      ns: "common",
      key: "validationFailed",
      details: false,
    });

    const { acknowledge, ...fields } = validated;
    const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body: { acknowledge } });
    // League WTO port, phase 5 (SVW WTO § 8 (2)): withdrawing, re-naming the
    // round of or reinstating a team of a team round robin with a threshold
    // runs the treatment (struck / forfeit rest) under every round's lock.
    const touchesWithdrawal = fields.active !== undefined || fields.withdrawnAfterRound !== undefined;

    let reinstated = false;
    let withdrawal: WithdrawalOutcome | null = null;
    let roundsChanged = false;
    const team = await db.$transaction(async (tx) => {
      // A plain read (no lock) decides whether the step runs; then the
      // tournament-wide order (src/lib/rounds/lock.ts): every round first.
      const rule = touchesWithdrawal
        ? withdrawalRuleOn(await tx.tournament.findUnique({ where: { id }, select: { type: true, leagueStrikeWithdrawnPercent: true } }))
        : false;
      if (rule) await lockTournamentRounds(tx, id);
      const before = await tx.team.findUnique({
        where: { id: teamId, tournamentId: id },
        select: { name: true, shortName: true, startingRank: true, active: true, withdrawnAfterRound: true },
      });
      const step = rule && before ? withdrawalStepOf(fields, before) : null;
      if (step) {
        const done = await teamWithdrawalTx(tx, { tournamentId: id, teamId, step, acks });
        if (!done.ok) blocked(done.block, id);
        withdrawal = done.outcome;
      }
      const updated = await tx.team.update({
        where: { id: teamId, tournamentId: id },
        data: { ...fields, ...(await withdrawalRound(tx, id, fields, before)) },
      });
      if (step && withdrawal) {
        const reopen = step.kind === "reinstate" ? await roundsWithOpenTeamMatch(tx, id, teamId) : undefined;
        roundsChanged = await recomputeWithdrawalRounds(tx, id, withdrawal.roundIds, { lineupDivision: withdrawal.lineupDivision, reopen });
      }
      if (before) {
        // Withdrawing / reinstating is marked, so the activity log names it.
        const activeChanged = validated.active !== undefined && validated.active !== before.active;
        reinstated = activeChanged && updated.active;
        // A reinstatement meets a team round generation at the Tournament
        // row (last, after the Team row: src/lib/rounds/lock.ts; before the
        // audit entry, whose insert takes its key share). A generation
        // holding it is waited for, so the notice below sees its round; one
        // that comes second re-reads the withdrawn teams under that lock and
        // refuses (409 entrantsChangedDuringGeneration; FINDING-13, team twin).
        if (reinstated) await lockTournamentRow(tx, id);
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "TEAM_UPDATED",
            entity: { type: "team", id: teamId },
            before,
            after: {
              name: updated.name,
              shortName: updated.shortName,
              startingRank: updated.startingRank,
              active: updated.active,
              withdrawnAfterRound: updated.withdrawnAfterRound,
            },
            ...(activeChanged || withdrawal
              ? { meta: { ...(activeChanged ? (updated.active ? { reinstated: true } : { withdrawn: true }) : {}), ...withdrawalMeta(withdrawal) } }
              : {}),
          },
          tx,
        );
      }
      return updated;
    });
    // A round the treatment completed or reopened: the tournament's status follows.
    if (roundsChanged) await syncTournamentStatus(id);

    // Reinstated while a Swiss team round is paired without the team: the
    // answer says so (REINSTATED_OPEN_ROUND), as for a player (F-A3).
    if (reinstated) {
      const notice = await noticePayload(await loadReinstatedTeamNotice(id, teamId), id);
      return NextResponse.json({ ...team, notice });
    }
    return NextResponse.json(team);
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/teams/[teamId]",
  { ns: "common", onError: teamNotFoundOnP2025 },
  async (_request, { id, teamId }) => {
    const authResult = authed(await requireTournamentAccess(id));

    // Check-and-delete in the global lock order (src/lib/rounds/
    // team-deletion.ts): the rounds, every player, the team row FOR UPDATE,
    // the Tournament row, then the guard as new statements. A round
    // generated while this waited for a lock answers in the guard (it paired
    // the team) or, when it is not among the locked rounds, re-runs the
    // transaction so its rows are locked first.
    //
    // A team that was paired keeps its matches in its opponents' results, so
    // it is never deleted — the explained DELETE_TEAM_WITH_GAMES block (class
    // ii) offers withdrawing it instead (docs/plans/arbiter-flexibility.md,
    // Phase 4); thrown inside the transaction, nothing is written.
    await rerunOnRoundSetChange((finalAttempt) =>
      db.$transaction(async (tx) => {
        const lock = await lockForTeamDeletion(tx, id, teamId);
        if (lock.teamId === null) {
          const tApi = await getTranslations("tournamentApi");
          exit(NextResponse.json({ error: tApi("teamNotFound") }, { status: 404 }));
        }
        if (lock.roundsChanged && !finalAttempt) return RERUN;

        // Matches only: a bye row (no away team — a late team's missed round,
        // a pairing bye) affects no other team; it is deleted with the team.
        const matches = await tx.teamPairing.findMany({
          where: {
            OR: [{ homeTeamId: teamId, awayTeamId: { not: null } }, { awayTeamId: teamId }],
          },
          select: { round: { select: { roundNumber: true } } },
        });
        const before = await tx.team.findUnique({
          where: { id: teamId, tournamentId: id },
          select: { name: true, shortName: true, startingRank: true },
        });
        if (matches.length > 0) {
          blocked(
            {
              code: "DELETE_TEAM_WITH_GAMES",
              error: { ns: "tournamentApi", key: "cannotDeleteTeamWithPairings" },
              params: {
                name: before?.name ?? teamId,
                rounds: roundList(matches.map((m) => m.round.roundNumber)),
              },
            },
            id,
          );
        }
        // The home foreign key restricts: the team's bye rows go first (their
        // board rows cascade). Rows under rounds this transaction holds.
        await tx.teamPairing.deleteMany({ where: { homeTeamId: teamId, awayTeamId: null } });
        await tx.team.delete({
          where: { id: teamId, tournamentId: id },
        });
        if (before) {
          await logAudit(
            {
              tournamentId: id,
              actor: userActor(authResult.session),
              type: "TEAM_REMOVED",
              entity: { type: "team", id: teamId },
              before,
            },
            tx,
          );
        }
        return "deleted" as const;
      }),
    );

    return NextResponse.json({ success: true });
  },
);
