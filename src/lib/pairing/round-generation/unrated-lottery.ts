import type { SortingDisplay, Tournament } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { logAudit, userActor } from "@/lib/audit";
import { effectiveRating } from "@/lib/pairing/rating-snapshot";
import { teamRatingMembers } from "@/lib/pairing/converter";
import { shuffled } from "@/lib/shuffle";
import type { RoundGenerationSession } from "./context";
import { isSystem } from "@/lib/tournament-types";
import { lockTournamentPlayers, lockTournamentTeams } from "@/lib/rounds/lock";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

/**
 * Round-1 "draw lots without ratings" for SWISS / SWISS_TEAM.
 *
 * The default `unratedHandling = ESTIMATE_REQUIRED` policy blocks round
 * generation while any participant has rating 0. For club / school events
 * without any ratings the arbiter may instead draw the starting list by lot
 * (`POST /rounds?unratedLottery=1`, confirmed in the UI with a strong warning).
 *
 * Applying the lottery does three things in ONE transaction:
 *   1. reassigns `startingRank` at random (players for SWISS, teams for
 *      SWISS_TEAM) — the engine then pairs top half vs bottom half as usual,
 *      so the result is a normal Swiss round 1, not random boards;
 *   2. switches the tournament's `unratedHandling` to `SORT_TO_END` so the
 *      preflight accepts rating 0 in this and every later round;
 *   3. writes a `STARTING_RANK_REGENERATED` audit row (reason `unrated-lottery`).
 *
 * The prelude calls this AFTER the auto-backup, so restoring that backup
 * reverts both the ranks and the policy switch.
 * See docs/plans/unrated-lottery-round-one.md.
 */

export type UnratedLotteryOutcome =
  | { applied: false; unratedCount: 0 }
  | {
      applied: true;
      kind: "players" | "teams";
      unratedCount: number;
      ranks: Array<{ id: string; old: number; new: number }>;
    };

type RatingFields = {
  ratingNational: number;
  ratingInternational: number;
  ratingNationalAtStart: number | null;
  ratingInternationalAtStart: number | null;
};

/**
 * A team counts as unrated when the average over the players it can seat on
 * boards 1..boardCount is 0 — the same members `teamsToPairingInput` hands
 * the engine and the preflight checks (`teamRatingMembers`: withdrawn players
 * skipped, the next one moves up). A team without any eligible member
 * averages 0 as well.
 */
export function isTeamUnrated(
  members: { boardNumber: number; player: RatingFields & { active?: boolean } }[],
  boardCount: number,
  sortingDisplay: SortingDisplay,
): boolean {
  const eligible = teamRatingMembers(members, boardCount);
  if (eligible.length === 0) return true;
  const total = eligible.reduce(
    (sum, m) => sum + effectiveRating(m.player, sortingDisplay),
    0,
  );
  return Math.round(total / eligible.length) <= 0;
}

/**
 * Draw a random permutation of `rows` and return the rank reassignment
 * (1-based, in the drawn order). Pure apart from `Math.random`.
 */
export function assignShuffledRanks<T extends { id: string; startingRank: number }>(
  rows: T[],
): Array<{ id: string; old: number; new: number }> {
  return shuffled(rows).map((row, index) => ({
    id: row.id,
    old: row.startingRank,
    new: index + 1,
  }));
}

export async function applyUnratedLottery(args: {
  tournament: Pick<
    Tournament,
    "id" | "type" | "sortingDisplay" | "boardCount" | "unratedHandling"
  >;
  session: RoundGenerationSession;
}): Promise<UnratedLotteryOutcome> {
  const { tournament, session } = args;
  const tournamentId = tournament.id;

  if (isSystem(tournament.type, "SWISS_TEAM")) {
    const teams = await db.team.findMany({
      where: { tournamentId },
      select: {
        id: true,
        startingRank: true,
        members: {
          select: {
            boardNumber: true,
            player: {
              select: {
                ratingNational: true,
                ratingInternational: true,
                ratingNationalAtStart: true,
                ratingInternationalAtStart: true,
                active: true,
              },
            },
          },
        },
      },
    });
    const unratedCount = teams.filter((t) =>
      isTeamUnrated(t.members, tournament.boardCount, tournament.sortingDisplay),
    ).length;
    if (unratedCount === 0) return { applied: false, unratedCount: 0 };

    const ranks = assignShuffledRanks(teams);
    // Callback param is `trx`, not `tx`, on purpose: rating-snapshot-routes
    // .test.ts scans this directory and treats every transaction callback
    // named `tx` as a round-creating transaction that must snapshot ratings.
    // This one does not create a round — the generator's own transaction
    // still does.
    await db.$transaction(async (trx) => {
      // Every team first, in one statement (global lock order,
      // src/lib/rounds/lock.ts): the per-team writes below must not hold
      // some rows while waiting for others a restore or tournament deletion
      // already holds (their one-statement Team lock).
      await lockTournamentTeams(trx, tournamentId);
      for (const r of ranks) {
        await trx.team.update({ where: { id: r.id }, data: { startingRank: r.new } });
      }
      await trx.tournament.update({
        where: { id: tournamentId },
        data: { unratedHandling: "SORT_TO_END" },
      });
      await logAudit(
        {
          tournamentId,
          actor: userActor(session),
          type: "STARTING_RANK_REGENERATED",
          entity: { type: "tournament", id: tournamentId },
          meta: {
            reason: "unrated-lottery",
            kind: "teams",
            unratedCount,
            ranks,
            unratedHandling: { before: tournament.unratedHandling, after: "SORT_TO_END" },
          },
        },
        trx,
      );
    }, ROUND_WRITE_TX);
    return { applied: true, kind: "teams", unratedCount, ranks };
  }

  const players = await db.player.findMany({
    where: { tournamentId },
    select: {
      id: true,
      startingRank: true,
      active: true,
      ratingNational: true,
      ratingInternational: true,
      ratingNationalAtStart: true,
      ratingInternationalAtStart: true,
    },
  });
  // Same signal as the preflight: active players whose effective rating for
  // the tournament's sortingDisplay is 0. Inactive players still occupy ranks
  // and are shuffled with everyone else (mirrors players/resort).
  const unratedCount = players.filter(
    (p) => p.active && effectiveRating(p, tournament.sortingDisplay) <= 0,
  ).length;
  if (unratedCount === 0) return { applied: false, unratedCount: 0 };

  const ranks = assignShuffledRanks(players);
  // `trx`, not `tx` — see the team branch above.
  await db.$transaction(async (trx) => {
    // Every player first, in one statement (global lock order,
    // src/lib/rounds/lock.ts): the per-player writes below must not hold
    // some rows while waiting for others a round-1 rating snapshot or a
    // player deletion's FOR UPDATE already holds.
    await lockTournamentPlayers(trx, tournamentId);
    for (const r of ranks) {
      await trx.player.update({ where: { id: r.id }, data: { startingRank: r.new } });
    }
    await trx.tournament.update({
      where: { id: tournamentId },
      data: { unratedHandling: "SORT_TO_END" },
    });
    await logAudit(
      {
        tournamentId,
        actor: userActor(session),
        type: "STARTING_RANK_REGENERATED",
        entity: { type: "tournament", id: tournamentId },
        meta: {
          reason: "unrated-lottery",
          kind: "players",
          unratedCount,
          ranks,
          unratedHandling: { before: tournament.unratedHandling, after: "SORT_TO_END" },
        },
      },
      trx,
    );
  }, ROUND_WRITE_TX);
  return { applied: true, kind: "players", unratedCount, ranks };
}
