/**
 * `PATCH /api/tournaments/[id]/rounds/[roundNumber]` with `boardPlayerUpdates`
 * (team types). The round lock and the writes live in src/lib/rounds/lineup.ts.
 */
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { updateBoardPlayersSchema } from "@/lib/validations/round";
import { validateLineupUpdates } from "@/lib/results/validate";
import { LINEUP_PAIRING_INCLUDE } from "@/lib/results/entry";
import { editLineupTx, lineupRefusal } from "@/lib/rounds/lineup";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";
import { getRound, refuse, refusePreCheck, type PatchContext } from "./shared";

/**
 * Team tournaments: change the players on boards that have no result yet.
 *
 * Team leagues (Phase 4 review finding m2): a division in league mode builds
 * its boards from the two lineups of each match (src/lib/league/lineup-apply.ts),
 * which the lineup rules check and the cross-team rules, backups and later
 * submissions read. Changing a board's player here would leave the boards and
 * the stored lineup apart, so it is refused (400 `boardEditUseLineups`): the
 * match's Lineups dialog changes the lineup, and the boards follow.
 */
export async function editLineup(ctx: PatchContext, body: unknown, options: { lineupDivision?: boolean } = {}) {
  const { id, roundNumber, round } = ctx;
  const { boardPlayerUpdates } = updateBoardPlayersSchema.parse(body);
  if (options.lineupDivision) {
    return NextResponse.json({ error: ctx.tApi("boardEditUseLineups"), code: "boardEditUseLineups" }, { status: 400 });
  }

  // Load team pairings with board pairings and team rosters
  const teamPairings = await db.teamPairing.findMany({
    where: { roundId: round.id },
    include: LINEUP_PAIRING_INCLUDE,
  });

  const lineupError = validateLineupUpdates(teamPairings, boardPlayerUpdates);
  if (lineupError) {
    return refusePreCheck(ctx, lineupRefusal(lineupError, teamPairings, boardPlayerUpdates, roundNumber));
  }
  // A lineup entered later is how a team player learns their board.
  const pushBefore = await snapshotRoundPush(round.id);

  await db.$transaction(async (tx) => {
    // The round lock, the boards re-validated as locked, the writes (lib).
    const edited = await editLineupTx(tx, { roundId: round.id, roundNumber, boardPlayerUpdates });
    if (!edited.ok) return refuse(ctx, edited);
  }, ROUND_WRITE_TX);
  fireRoundChanged(pushBefore, round.id);

  const updatedRound = await getRound(id, roundNumber);
  return NextResponse.json(updatedRound);
}
