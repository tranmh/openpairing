import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, exit, parseBody, pass, route } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { stampChess960Positions } from "@/lib/chess960";
import { db } from "@/lib/db";
import { readRoundGames, roundGamesKey } from "@/lib/knockout/round-games";
import { planRoundGames } from "@/lib/knockout/round-games-change";
import { syncKoTiebreaks } from "@/lib/pairing/round-generation/ko-tiebreak-auto";
import { loadRoundPairings, writeRoundStatus } from "@/lib/results/apply";
import { disputeIndividualRoundStatus } from "@/lib/results/round-status";
import { lockRound, lockTournamentRow } from "@/lib/rounds/lock";
import { isTeamSystem } from "@/lib/tournament-types";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { knockoutGamesSchema } from "@/lib/validations/knockout-games";

type Params = { id: string };

/**
 * PUT — the games per match of one bracket round (docs/plans/knockout-live-tree.md).
 * A round not paired yet: the setting alone. A paired one: its matches get the
 * missing games or lose the open surplus ones. With a result in the round the
 * answer is 409 `KO_GAMES_CONFIRM` until `confirm`; a game with a result is
 * never dropped, and a round the next one was paired from stays as it is.
 */
export const PUT = route<Params>("PUT /api/tournaments/[id]/knockout-games", { ns: "common" }, async (request, { id }) => {
  const { permission, session } = authed(await requireTournamentAccess(id));
  pass(await requireConfigPermission(permission));
  const { round: key, games, confirm } = await parseBody(request, knockoutGamesSchema, { ns: "common", key: "validationFailed" });
  const t = await getTranslations("tournamentApi");
  const refuse = (error: string, code?: string) => exit(NextResponse.json({ error, ...(code ? { code } : {}) }, { status: 409 }));

  const tournament = await db.tournament.findUniqueOrThrow({ where: { id } });
  const rounds = await db.round.findMany({
    where: { tournamentId: id, status: { not: "PENDING" }, koTiebreakStage: null, koBracketType: { not: null } },
    orderBy: { roundNumber: "asc" },
  });
  const keyOf = (r: (typeof rounds)[number]) => roundGamesKey(r.koBracketType, r.koRoundIndex, tournament.koTotalRounds);
  const round = rounds.filter((r) => keyOf(r) === key).at(-1) ?? null;
  if (round && isTeamSystem(tournament.type)) refuse(t("koGamesTeamRoundPaired"));
  if (round && rounds.some((r) => r.koBracketType === round.koBracketType && (r.koRoundIndex ?? 0) > (round.koRoundIndex ?? 0))) refuse(t("koGamesLaterRound"));

  if (round && confirm) await createAutoBackup(id, "RESULT_OVERRIDDEN", round.roundNumber);
  await db.$transaction(async (tx) => {
    const stored = { ...readRoundGames(tournament.koRoundGames), [key]: games };
    if (round) {
      const status = await lockRound(tx, round.id);
      if (status === null) exit(NextResponse.json({ error: t("roundNotFound") }, { status: 404 }));
      const rows = await tx.pairing.findMany({ where: { roundId: round.id }, include: { onlineGame: { select: { id: true } } } });
      if (!confirm && rows.some((r) => r.blackPlayerId !== null && r.result !== "NOT_PLAYED")) refuse(t("koGamesConfirm"), "KO_GAMES_CONFIRM");
      // A tiebreak that was played followed from the regular games as they are.
      const tiebreaks = await tx.pairing.count({
        where: { round: { tournamentId: id, koParentRoundNumber: round.roundNumber, koTiebreakStage: { not: null } }, result: { not: "NOT_PLAYED" } },
      });
      if (tiebreaks > 0) refuse(t("koGamesTiebreakPlayed"));
      const change = planRoundGames(rows.map((r) => ({ ...r, online: r.onlineGame !== null })), games);
      if (!change.ok) return refuse(t(change.error, { games }));
      if (change.removeIds.length > 0) await tx.pairing.deleteMany({ where: { id: { in: change.removeIds }, result: "NOT_PLAYED" } });
      if (change.add.length > 0) {
        await tx.pairing.createMany({ data: change.add.map((g) => ({ ...g, roundId: round.id })) });
        if (tournament.chess960 && tournament.chess960Mode === "GAME") await stampChess960Positions(tx, tournament, [round.id]);
      }
      await writeRoundStatus(
        tx,
        round.id,
        disputeIndividualRoundStatus({ ...round, status }, { ...tournament, koRoundGames: stored }, await loadRoundPairings(tx, round.id)),
      );
    }
    await lockTournamentRow(tx, id);
    // Two rounds changed at once: each keeps the other's number.
    const now = await tx.tournament.findUniqueOrThrow({ where: { id }, select: { koRoundGames: true } });
    await tx.tournament.update({ where: { id }, data: { koRoundGames: { ...readRoundGames(now.koRoundGames), [key]: games } } });
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "TOURNAMENT_SETTINGS_UPDATED",
        entity: { type: "tournament", id },
        before: { koRoundGames: readRoundGames(tournament.koRoundGames) },
        after: { koRoundGames: stored },
      },
      tx,
    );
  }, ROUND_WRITE_TX);
  // A match levelled or reopened by the change gets or loses its tiebreak game.
  if (round) await syncKoTiebreaks(id, round.roundNumber);
  return NextResponse.json({ koRoundGames: { ...readRoundGames(tournament.koRoundGames), [key]: games } });
});
