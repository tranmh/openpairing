import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, exit, parseBody, pass, route } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { stampChess960Positions } from "@/lib/chess960";
import { db } from "@/lib/db";
import { koGamesOfRound, koSectionsOfRound, roundGamesKey } from "@/lib/knockout/round-games";
import { changedMatchFormat } from "@/lib/match-format/change";
import { stampRoundSections } from "@/lib/match-format/stamp";
import { changeEncounterSections } from "@/lib/encounter/change-sections";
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
 * PUT — the games per match of one bracket round (docs/plans/knockout-live-tree.md)
 * or the sections it is played in (docs/plans/match-formats.md). A round not
 * paired yet: the setting alone. A paired one: its matches get the missing
 * games or lose the open surplus ones, and every game its format and weight.
 * With a result in the round the answer is 409 `KO_GAMES_CONFIRM` until
 * `confirm`; a game with a result is never dropped, and a round the next one
 * was paired from stays as it is.
 */
export const PUT = route<Params>("PUT /api/tournaments/[id]/knockout-games", { ns: "common" }, async (request, { id }) => {
  const { permission, session } = authed(await requireTournamentAccess(id));
  pass(await requireConfigPermission(permission));
  const { round: key, games, sections, confirm } = await parseBody(request, knockoutGamesSchema, { ns: "common", key: "validationFailed" });
  const t = await getTranslations("tournamentApi");
  const refuse = (error: string, code?: string) => exit(NextResponse.json({ error, ...(code ? { code } : {}) }, { status: 409 }));

  if (key === "encounter") {
    const outcome = await changeEncounterSections(id, sections ?? null, { confirm: confirm === true, actor: userActor(session) });
    if (outcome === "confirm") refuse(t("matchSectionsConfirm"), "KO_GAMES_CONFIRM");
    if (outcome === "count") refuse(t("encounterSectionsCount"));
    if (outcome === "played") refuse(t("encounterSectionsPlayed"));
    return NextResponse.json({ encounterSections: sections ?? null });
  }

  const change = { key, games, sections };
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id } });
  const changed = { ...tournament, ...changedMatchFormat(tournament, change) };
  const team = isTeamSystem(tournament.type);
  const rounds = await db.round.findMany({
    where: { tournamentId: id, status: { not: "PENDING" }, koTiebreakStage: null, koBracketType: { not: null } },
    orderBy: { roundNumber: "asc" },
  });
  const keyOf = (r: (typeof rounds)[number]) => roundGamesKey(r.koBracketType, r.koRoundIndex, tournament.koTotalRounds);
  const round = rounds.filter((r) => keyOf(r) === key).at(-1) ?? null;
  const gamesNow = round ? koGamesOfRound(changed, round) : 0;
  // A team round keeps its matches with their boards; only formats and weights can change.
  if (round && team && gamesNow !== koGamesOfRound(tournament, round)) refuse(t("koGamesTeamRoundPaired"));
  if (round && rounds.some((r) => r.koBracketType === round.koBracketType && (r.koRoundIndex ?? 0) > (round.koRoundIndex ?? 0))) refuse(t("koGamesLaterRound"));

  if (round && confirm) await createAutoBackup(id, "RESULT_OVERRIDDEN", round.roundNumber);
  await db.$transaction(async (tx) => {
    if (round) {
      const status = await lockRound(tx, round.id);
      if (status === null) exit(NextResponse.json({ error: t("roundNotFound") }, { status: 404 }));
      const rows = team ? [] : await tx.pairing.findMany({ where: { roundId: round.id }, include: { onlineGame: { select: { id: true } } } });
      const entered = team
        ? (await tx.boardPairing.count({ where: { teamPairing: { roundId: round.id, awayTeamId: { not: null } }, blackPlayerId: { not: null }, result: { not: "NOT_PLAYED" } } })) > 0
        : rows.some((r) => r.blackPlayerId !== null && r.result !== "NOT_PLAYED");
      if (!confirm && entered) refuse(t(sections === undefined ? "koGamesConfirm" : "matchSectionsConfirm"), "KO_GAMES_CONFIRM");
      // A tiebreak that was played followed from the regular games as they are.
      const child = { tournamentId: id, koParentRoundNumber: round.roundNumber, koTiebreakStage: { not: null } };
      const tiebreaks = team
        ? await tx.boardPairing.count({ where: { teamPairing: { round: child }, result: { not: "NOT_PLAYED" } } })
        : await tx.pairing.count({ where: { round: child, result: { not: "NOT_PLAYED" } } });
      if (tiebreaks > 0) refuse(t("koGamesTiebreakPlayed"));
      const plan = planRoundGames(rows.map((r) => ({ ...r, online: r.onlineGame !== null })), gamesNow);
      if (!plan.ok) return refuse(t(plan.error, { games: gamesNow }));
      if (plan.removeIds.length > 0) await tx.pairing.deleteMany({ where: { id: { in: plan.removeIds }, result: "NOT_PLAYED" } });
      if (plan.add.length > 0) {
        await tx.pairing.createMany({ data: plan.add.map((g) => ({ ...g, roundId: round.id })) });
        if (tournament.chess960 && tournament.chess960Mode === "GAME") await stampChess960Positions(tx, tournament, [round.id]);
      }
      const before = koSectionsOfRound(tournament, round);
      const after = koSectionsOfRound(changed, round);
      if (before || after) await stampRoundSections(tx, round.id, after, team);
      if (!team) {
        await writeRoundStatus(tx, round.id, disputeIndividualRoundStatus({ ...round, status }, changed, await loadRoundPairings(tx, round.id)));
      }
    }
    await lockTournamentRow(tx, id);
    // Two rounds changed at once: each keeps the other's setting.
    const now = await tx.tournament.findUniqueOrThrow({
      where: { id },
      select: { isMatch: true, koRoundGames: true, koRoundSections: true, matchSections: true },
    });
    const data = changedMatchFormat(now, change);
    await tx.tournament.update({ where: { id }, data });
    const columns = Object.keys(data) as (keyof typeof now)[];
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "TOURNAMENT_SETTINGS_UPDATED",
        entity: { type: "tournament", id },
        before: Object.fromEntries(columns.map((c) => [c, now[c]])),
        after: data,
      },
      tx,
    );
  }, ROUND_WRITE_TX);
  // A match levelled or reopened by the change gets or loses its tiebreak game.
  if (round) await syncKoTiebreaks(id, round.roundNumber);
  const { koRoundGames, koRoundSections, matchSections } = changed;
  return NextResponse.json({ koRoundGames: koRoundGames ?? {}, koRoundSections: koRoundSections ?? null, matchSections: matchSections ?? null });
});
