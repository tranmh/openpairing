import { stampOwnSections } from "@/lib/match-format/stamp";
import { KO_GAMES_SELECT, koGamesOfRound } from "@/lib/knockout/round-games";
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { stampChess960Positions } from "@/lib/chess960";
import { assertFideModeAllows, revokeFideMode } from "@/lib/fide-mode";
import { ackSearchParams, isAcknowledged, parseAcknowledgements } from "@/lib/blocks/acks";
import type { BlockInstance } from "@/lib/blocks/response";
import { isEditableKoBracketType } from "@/lib/knockout/manual-slots";
import { loadTeamChainHeadRows } from "@/lib/pairing/manual-edit-reads";
import { lockRound, lockTournamentRow, lockTournamentTeams } from "@/lib/rounds/lock";
import {
  groupTeamMatches,
  matchesChangingPairing,
  roundNotPairedBlock,
  validateTeamPairingEdit,
  type TeamMatch,
  type TeamPairingMutation,
} from "@/lib/team/manual-pairings";
import { applyTeamPairingEdit, type TeamEditWarning } from "@/lib/team/manual-pairings-apply";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { OPEN_POSTPONEMENT_STATUSES } from "@/lib/league/postponement";
import { countOpenLeagueMatches } from "@/lib/league/awaiting-lineups";
import { loadStruckTeamsOfRound, NO_STRUCK } from "@/lib/league/struck-matches";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { chainHeadRoundId, loadFieldedLineups } from "@/lib/league/lineup-load";
import { isTeamSystem } from "@/lib/tournament-types";
import {
  isEditableStatus,
  lockedTeamMatchesTouched,
  lockedTeamMatchIds,
  pairingHasResultBlock,
} from "@/lib/pairing/locked-games";
import { loadRoundBoardPairings, writeRoundStatus } from "@/lib/results/apply";
import { teamRoundStatusAfterEntry } from "@/lib/results/round-status";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { teamPairingMutationSchema } from "@/lib/validations/pairing";
import { authed, blocked, exit, parseRoundNumber, readJson, route, validate } from "@/lib/api/route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";
import { fireNextRoundPaired } from "@/lib/push/next-round";

type Params = { id: string; roundNumber: string };

const PLAYER_SELECT = {
  id: true,
  name: true,
  ratingNational: true,
  ratingInternational: true,
  startingRank: true,
} as const;

const TEAM_ROW_SELECT = {
  id: true,
  homeTeamId: true,
  awayTeamId: true,
  koBracketSlot: true,
  koMatchNumber: true,
  isManual: true,
  matchNumber: true,
} as const;

/** A board as the lock of a round under way reads it (`isLockedBoard`). */
const LOCKED_BOARD_SELECT = {
  teamPairingId: true,
  result: true,
  blackPlayerId: true,
  onlineGame: { select: { status: true } },
} as const;

/** The round as the team view reads it after the edit. */
function loadRoundWithTeamPairings(roundId: string) {
  return db.round.findUnique({
    where: { id: roundId },
    include: {
      teamPairings: {
        orderBy: TEAM_MATCH_ORDER,
        include: {
          homeTeam: { select: { id: true, name: true, shortName: true } },
          awayTeam: { select: { id: true, name: true, shortName: true } },
          boardPairings: {
            orderBy: { boardNumber: "asc" },
            include: {
              whitePlayer: { select: PLAYER_SELECT },
              blackPlayer: { select: PLAYER_SELECT },
              onlineGame: { select: { status: true } },
            },
          },
        },
      },
    },
  });
}

/**
 * PATCH /api/tournaments/[id]/rounds/[roundNumber]/team-pairings — the team
 * pairing editor (docs/plans/arbiter-flexibility.md, Phase 2), for SWISS_TEAM,
 * RR_TEAM and KNOCKOUT_TEAM rounds: a round made by hand (`POST
 * /rounds?manual=1`) is filled here, an automatic one can be changed.
 *
 * Body `{ additions: [{ homeTeamId, awayTeamId | null, position? }],
 * deletions: [teamPairingId], updates: [{ teamPairingId, homeTeamId,
 * awayTeamId | null, position? }] }` — null away = a team bye. An update
 * replaces the match. The server builds the boards from the active rosters
 * with the generators' board builder (board swaps stay with the lineup edit
 * of the rounds PATCH). Knockout: a match is `koGamesPerMatch` game rows
 * sharing a bracket slot; the slots follow the editor's order
 * (`assignKoSlots`), so advancement reads the winners as usual. A team
 * tiebreak sub-round only takes matches between the two teams of a match of
 * its classical round (400 `koTiebreakPairNotInMatch` otherwise), written in
 * the round's tiebreak shape.
 *
 * While the round is PAIRED, or IN_PROGRESS with every match that has a
 * board result left as it is (PAIRING_HAS_RESULT otherwise; a COMPLETED
 * round answers ROUND_NOT_PAIRED). Round lock first, the matches and their
 * results re-read and re-validated under it. A withdrawn team is
 * the acknowledgeable TEAM_WITHDRAWN block: accepting reinstates it.
 * Auto-backup before the transaction; PAIRING_EDITED_MANUALLY (and
 * BLOCK_OVERRIDDEN) inside it. The answer is the round with its matches plus
 * `warnings`: teams that could not staff every board (each such board is lost by forfeit).
 *
 * Team leagues (Phase 3 review finding 5): an update that keeps the match's
 * two teams (home / away swapped or not) keeps its id, facts and postponement
 * requests (`applyTeamPairingEdit`); a match removed or given other teams
 * starts without them, and is refused (TEAM_EDIT_OPEN_POSTPONEMENT, class ii)
 * while it has an open postponement request.
 */
export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/rounds/[roundNumber]/team-pairings",
  { ns: "common" },
  async (request, { id, roundNumber: roundNumberStr }) => {
    const tApi = await getTranslations("tournamentApi");
    const { session } = authed(await requireTournamentAccess(id));
    const roundNumber = parseRoundNumber(roundNumberStr);

    const round = await db.round.findUnique({
      where: { tournamentId_roundNumber: { tournamentId: id, roundNumber } },
      include: { teamPairings: { orderBy: TEAM_MATCH_ORDER, select: TEAM_ROW_SELECT } },
    });
    if (!round) return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });

    const tournament = await db.tournament.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        type: true,
        boardCount: true,
        colorForHome: true,
        allBoardsSameColor: true,
        pointsForBye: true,
        matchPointsForBye: true,
        ...KO_GAMES_SELECT,
        fideMode: true,
        chess960: true,
        chess960Mode: true,
        chess960Sp: true,
        onlinePlay: true,
        // League mode (Phase 4): a match placed by hand waits for its lineups.
        leagueLineups: true,
        // League WTO port, phase 5: a struck team's match holds nothing open.
        leagueStrikeWithdrawnPercent: true,
      },
    });
    if (!isTeamSystem(tournament.type)) {
      return NextResponse.json({ error: tApi("teamPairingsTeamTournamentOnly") }, { status: 400 });
    }
    if (!isEditableStatus(round.status)) blocked(roundNotPairedBlock(roundNumber, round.status), id);

    const body = await readJson(request);
    const mutation: TeamPairingMutation = validate(teamPairingMutationSchema, body, {
      ns: "common",
      key: "validationFailed",
    });
    const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });

    const knockout = isEditableKoBracketType(round.koBracketType);
    const teams = await db.team.findMany({
      where: { tournamentId: id },
      select: {
        id: true,
        name: true,
        active: true,
        members: {
          orderBy: { boardNumber: "asc" },
          select: { playerId: true, boardNumber: true, player: { select: { id: true, active: true } } },
        },
      },
    });
    const teamById = new Map(teams.map((t) => [t.id, t]));

    // A team tiebreak sub-round (D3.5): a placed match must be one of its
    // classical round's matches (the chain's slot), written in the round's
    // tiebreak shape (two matches on every board, or the Armageddon board).
    const tiebreak =
      knockout && round.koTiebreakStage !== null
        ? { stage: round.koTiebreakStage, headRows: (await loadTeamChainHeadRows(id, round.koParentRoundNumber)) ?? [] }
        : null;

    // League mode, a tiebreak sub-round (review finding m3): the placed
    // matches seat the lineups the teams fielded in the tied match.
    const fieldedHead =
      tiebreak && isLineupDivision(tournament) ? await chainHeadRoundId(db, id, round.koParentRoundNumber) : null;
    const fielded = fieldedHead ? await loadFieldedLineups(db, fieldedHead) : null;

    const check = (matches: readonly TeamMatch[]) => {
      const verdict = validateTeamPairingEdit(matches, mutation, teams, tiebreak?.headRows);
      if (verdict.error) {
        exit(NextResponse.json({ error: tApi(verdict.error.code, verdict.error.params ?? {}) }, { status: 400 }));
      }
      return verdict.withdrawnTeamIds;
    };
    const withdrawn = check(groupTeamMatches(round.teamPairings, knockout));

    // A round under way: the matches with an entered board result are locked
    // (PAIRING_HAS_RESULT, class ii). Decided again under the round lock. An
    // online tournament's boards also lock by a started game (`isLockedBoard`),
    // which a round still PAIRED may already have.
    const checksLockedBoards = (status: string | null) => status === "IN_PROGRESS" || tournament.onlinePlay;
    const refuseLockedMatchesTouched = (
      matches: readonly TeamMatch[],
      roundBoards: readonly {
        teamPairingId: string;
        result: string;
        blackPlayerId: string | null;
        onlineGame: { status: string } | null;
      }[],
    ) => {
      const touched = lockedTeamMatchesTouched(lockedTeamMatchIds(matches, roundBoards), mutation);
      if (touched.length === 0) return;
      const nameOf = (teamId: string | null) => (teamId ? (teamById.get(teamId)?.name ?? "?") : "");
      const games = matches
        .filter((m) => touched.includes(m.id))
        .map((m) => (m.awayTeamId ? `${nameOf(m.homeTeamId)} – ${nameOf(m.awayTeamId)}` : nameOf(m.homeTeamId)))
        .join(", ");
      blocked(pairingHasResultBlock(roundNumber, games), id);
    };
    if (checksLockedBoards(round.status)) {
      refuseLockedMatchesTouched(
        groupTeamMatches(round.teamPairings, knockout),
        await db.boardPairing.findMany({
          where: { teamPairing: { roundId: round.id } },
          select: LOCKED_BOARD_SELECT,
        }),
      );
    }
    // Team leagues (Phase 3 review finding 5): a match the edit removes or
    // gives other teams loses its date, venue and remarks; while it has an open
    // postponement request the edit is refused (class ii: answer or withdraw
    // the request first). A match keeping its two teams keeps everything.
    const refuseOpenPostponements = async (
      client: Pick<typeof db, "postponementRequest">,
      matches: readonly TeamMatch[],
    ) => {
      const changing = matchesChangingPairing(matches, mutation);
      if (changing.length === 0) return;
      const open = await client.postponementRequest.findMany({
        where: { teamPairingId: { in: changing.flatMap((m) => m.rowIds) }, status: { in: [...OPEN_POSTPONEMENT_STATUSES] } },
        select: { teamPairingId: true },
      });
      if (open.length === 0) return;
      const openIds = new Set(open.map((r) => r.teamPairingId));
      const nameOf = (teamId: string | null) => (teamId ? (teamById.get(teamId)?.name ?? "?") : "");
      const names = changing
        .filter((m) => m.rowIds.some((rid) => openIds.has(rid)))
        .map((m) => `${nameOf(m.homeTeamId)} – ${nameOf(m.awayTeamId)}`)
        .join(", ");
      blocked(
        {
          code: "TEAM_EDIT_OPEN_POSTPONEMENT",
          error: { ns: "tournamentApi", key: "teamEditOpenPostponement" },
          params: { matches: names },
        },
        id,
      );
    };
    await refuseOpenPostponements(db, groupTeamMatches(round.teamPairings, knockout));

    const withdrawnBlock: BlockInstance | null =
      withdrawn.length > 0
        ? {
            code: "TEAM_WITHDRAWN",
            error: { ns: "tournamentApi", key: "teamWithdrawnCannotBePaired" },
            params: { names: withdrawn.map((tid) => teamById.get(tid)?.name ?? tid).join(", ") },
          }
        : null;
    if (withdrawnBlock && !isAcknowledged(withdrawnBlock, acks)) blocked(withdrawnBlock, id);

    // FIDE mode: hand-placed pairings override the engine (as the individual
    // editor); `breakGlass: true` irreversibly revokes the mode.
    const fideModeRevoke = assertFideModeAllows(
      tournament,
      "MANUAL_PAIRING",
      (body as { breakGlass?: unknown }).breakGlass === true,
    );

    await createAutoBackup(id, "PAIRING_EDITED", roundNumber);
    const pushBefore = await snapshotRoundPush(round.id);

    // Teams that could not staff every board of a match placed by hand.
    let warnings: TeamEditWarning[] = [];

    let roundCompleted = false;
    await db.$transaction(async (tx) => {
      // Round lock first (src/lib/rounds/lock.ts): this writes TeamPairing and
      // BoardPairing rows of the round; a result writer takes the round first.
      const lockedStatus = await lockRound(tx, round.id);
      if (lockedStatus === null) exit(NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 }));
      if (!isEditableStatus(lockedStatus)) blocked(roundNotPairedBlock(roundNumber, lockedStatus), id);
      // Another edit may have changed the matches meanwhile: decide on them as locked.
      const lockedRows = await tx.teamPairing.findMany({
        where: { roundId: round.id },
        orderBy: TEAM_MATCH_ORDER,
        select: TEAM_ROW_SELECT,
      });
      const lockedMatches = groupTeamMatches(lockedRows, knockout);
      check(lockedMatches);
      // A board result entered meanwhile locks its match: the block, rolled back.
      if (checksLockedBoards(lockedStatus)) {
        refuseLockedMatchesTouched(
          lockedMatches,
          await tx.boardPairing.findMany({
            where: { teamPairing: { roundId: round.id } },
            select: LOCKED_BOARD_SELECT,
          }),
        );
      }

      // A postponement request opened meanwhile: the block, rolled back.
      await refuseOpenPostponements(tx, lockedMatches);

      if (withdrawnBlock) {
        // Several Team rows written one by one: every team of the tournament
        // in one statement first (global lock order, src/lib/rounds/lock.ts;
        // after the round, before the Tournament row).
        await lockTournamentTeams(tx, id);
        for (const teamId of withdrawn) {
          await tx.team.update({ where: { id: teamId, tournamentId: id }, data: { active: true } });
          await logAudit(
            {
              tournamentId: id,
              actor: userActor(session),
              type: "TEAM_UPDATED",
              entity: { type: "team", id: teamId },
              before: { active: false },
              after: { active: true },
              meta: { reinstated: true },
            },
            tx,
          );
        }
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(session),
            type: "BLOCK_OVERRIDDEN",
            entity: { type: "round", id: String(roundNumber) },
            meta: { block: "TEAM_WITHDRAWN", action: "editTeamPairings", roundNumber, teamIds: withdrawn },
          },
          tx,
        );
      }

      // The match and board rows (applyTeamPairingEdit): drop, slots, match numbers, creates.
      const edit = await applyTeamPairingEdit(tx, {
        roundId: round.id,
        mutation,
        lockedRows,
        lockedMatches,
        knockout,
        tournament: { ...tournament, koGamesPerMatch: koGamesOfRound(tournament, round) },
        teamById,
        tiebreak,
        fielded,
      });
      warnings = edit.warnings;
      // A match of several formats: the edited games get the section of their number.
      await stampOwnSections(tx, tournament, round, true);

      // The FIDE break-glass revoke writes the Tournament row: after the match
      // and board writes, which take the key share of the teams and players
      // they name (global lock order, src/lib/rounds/lock.ts: Player rows
      // before the Tournament row), as in the individual pairing edit.
      if (fideModeRevoke) await revokeFideMode(tx, id, userActor(session), "MANUAL_PAIRING");
      // TEAM_WITHDRAWN accepted: the reinstatement meets a team round
      // generation at the Tournament row, at the same place (after the match
      // and board writes): a generation in flight either sees it under that
      // lock and refuses (409 entrantsChangedDuringGeneration) or is waited
      // for (FINDING-13, the team twin).
      if (withdrawnBlock) await lockTournamentRow(tx, id);

      await stampChess960Positions(tx, tournament, [round.id]);

      // A round under way: removing its last open match completes it — the
      // round-status rule of team result entry decides (never back to PAIRED).
      if (lockedStatus === "IN_PROGRESS") {
        // League mode (review finding M1): a match placed without lineups keeps the round open.
        const struck = tournament.leagueStrikeWithdrawnPercent ? await loadStruckTeamsOfRound(tx, round.id) : NO_STRUCK;
        const open = await countOpenLeagueMatches(tx, round.id, isLineupDivision(tournament), struck);
        const status = teamRoundStatusAfterEntry(lockedStatus, await loadRoundBoardPairings(tx, round.id, struck), open);
        await writeRoundStatus(tx, round.id, status);
        roundCompleted = status === "COMPLETED";
      }

      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "PAIRING_EDITED_MANUALLY",
          entity: { type: "round", id: String(roundNumber) },
          meta: {
            roundNumber,
            teamPlay: true,
            updatedCount: mutation.updates.length,
            deletedCount: mutation.deletions.length,
            addedCount: mutation.additions.length,
            matches: edit.placed.map((e) => ({ homeTeamId: e.homeTeamId, awayTeamId: e.awayTeamId })),
          },
        },
        tx,
      );
    }, ROUND_WRITE_TX);
    fireRoundChanged(pushBefore, round.id);

    // The edit completed the final round: the tournament status follows.
    if (roundCompleted) await syncTournamentStatus(id);
    if (roundCompleted) fireNextRoundPaired(id, roundNumber);

    const updated = await loadRoundWithTeamPairings(round.id);
    return NextResponse.json({ ...updated, warnings });
  },
);
