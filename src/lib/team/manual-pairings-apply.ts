/**
 * The rows written by the team pairing editor's save
 * (PATCH /api/tournaments/[id]/rounds/[roundNumber]/team-pairings), inside the
 * route's transaction after the round lock, the re-checks under it and the
 * TEAM_WITHDRAWN reinstatement. No audit, no backup (src/lib/CLAUDE.md,
 * "Route logic split"); the rules are `manual-pairings.ts`.
 */
import { lineupStageFindingsValue } from "@/lib/league/report-findings";
import { isLineupDivision, pendingLineupBoards } from "@/lib/league/lineup-mode";
import type { KoTiebreakStage, MatchLineup, Prisma, Tournament } from "@/generated/prisma/client";
import { writeLineupBoards } from "@/lib/league/lineup-apply";
import { readLineupEntries } from "@/lib/league/lineup-entries";
import { assignKoSlots, type KoSlotRow } from "@/lib/knockout/manual-slots";
import { deleteOnlineMirror } from "@/lib/online/mirror";
import { getByeResult } from "@/lib/pairing/converter";
import {
  buildManualByeBoards,
  buildManualMatchBoards,
  knockoutGameRows,
  tiebreakGameRows,
  tiebreakSlotOf,
  type TeamMatch,
  type TiebreakHeadRow,
  type TiebreakGameRow,
  type TeamPairingMutation,
  keepsPairing,
} from "@/lib/team/manual-pairings";
import { MATCH_FACT_SELECT } from "@/lib/league/match-facts-load";
import { editedMatchNumbers } from "@/lib/team/match-order";

type Tx = Prisma.TransactionClient;

/** A team that could not staff every board of a match placed by hand (each such board is lost by forfeit). */
export interface TeamEditWarning {
  teamId: string;
  name: string;
  missingBoards: number;
}

/** A team with its roster in board order, as the route reads it before the transaction. */
export interface TeamWithRoster {
  name: string;
  members: readonly { playerId: string; boardNumber: number; player: { active: boolean } }[];
}

/**
 * Drops the replaced and deleted matches (all their games; their boards
 * cascade), then — knockout — rewrites the bracket slots of the kept rows
 * that moved, rewrites the match numbers of the kept rows that moved, and
 * creates the placed matches in the editor's order: the TeamPairing row,
 * then its boards (a team bye outside knockout: the bye boards), then its
 * starting score when a short roster forfeited boards. A team tiebreak
 * sub-round (`tiebreak`, D3.5): a placed match takes the slot of its chain
 * head's match and the tiebreak shape of the round's stage
 * (`tiebreakGameRows`: rapid / blitz two matches on every board, Armageddon
 * board 1 only); the kept matches keep their slots. Returns the placed
 * edits (updates, then additions) and the short-roster warnings.
 */
export async function applyTeamPairingEdit(
  tx: Tx,
  {
    roundId,
    mutation,
    lockedRows,
    lockedMatches,
    knockout,
    tournament,
    teamById,
    tiebreak = null,
    fielded = null,
  }: {
    roundId: string;
    mutation: TeamPairingMutation;
    /** The round's TeamPairing rows as read under the round lock, in match order. */
    lockedRows: readonly {
      id: string;
      homeTeamId: string;
      awayTeamId: string | null;
      koBracketSlot: number | null;
      koMatchNumber: number | null;
      isManual: boolean;
      matchNumber: number;
    }[];
    lockedMatches: readonly TeamMatch[];
    knockout: boolean;
    tournament: Pick<
      Tournament,
      "boardCount" | "colorForHome" | "allBoardsSameColor" | "pointsForBye" | "matchPointsForBye" | "koGamesPerMatch"
    > &
      Partial<Pick<Tournament, "type" | "leagueLineups">>;
    teamById: ReadonlyMap<string, TeamWithRoster>;
    /** A tiebreak sub-round: its stage and its chain head's matches (validated: every placed pair is one of them). */
    tiebreak?: { stage: KoTiebreakStage; headRows: readonly TiebreakHeadRow[] } | null;
    /**
     * League mode, a tiebreak sub-round (review finding m3): the lineups the
     * teams fielded in the chain's classical round (`loadFieldedLineups`) —
     * a placed tiebreak match seats them, not the rosters.
     */
    fielded?: { of: (slot: number, teamId: string) => readonly { playerId: string; boardNumber: number }[] } | null;
  },
) {
  const lineup = (teamId: string) =>
    (teamById.get(teamId)?.members ?? []).map((m) => ({
      playerId: m.playerId,
      boardNumber: m.boardNumber,
      active: m.player.active,
    }));
  const byeResult = getByeResult(tournament.pointsForBye);
  // League mode (src/lib/league/lineup-mode.ts): a match placed by hand gets
  // its boards from the two lineups, a bye seats nobody. A tiebreak
  // sub-round keeps seating the members (its own board count).
  const league = !tiebreak && tournament.type !== undefined && isLineupDivision({ type: tournament.type, leagueLineups: tournament.leagueLineups });
  const warnings: TeamEditWarning[] = [];
  const warn = (teamId: string, missingBoards: number) => {
    if (missingBoards > 0 && !warnings.some((w) => w.teamId === teamId)) {
      warnings.push({ teamId, name: teamById.get(teamId)?.name ?? teamId, missingBoards });
    }
  };

  // Deletions and updates drop the whole match (all its games, their boards cascade).
  const replaced = new Set([...mutation.deletions, ...mutation.updates.map((u) => u.teamPairingId)]);
  const dropIds = lockedMatches.filter((m) => replaced.has(m.id)).flatMap((m) => m.rowIds);

  // Team leagues (Phase 3 review finding 5): an update that keeps who plays
  // (the same two teams, home / away swapped or not) is the same match — its
  // rows are written again under their old ids, with their facts, and its
  // postponement requests are put back (the delete cascades them). The
  // calendar UID (`match-<id>`) stays; a swap moves the effective venue and
  // host, so it bumps the change stamp (iCal SEQUENCE, offline copies).
  //
  // League mode (Phase 4 review finding M3): such a match keeps its two
  // lineups too — written back under their ids, the sides following the
  // teams (a swap makes the home lineup the away one) — and its boards are
  // built from them again. A match given other teams loses its lineups (the
  // editor says so, `teamEditor.leagueFactsNote`); one with a board result is
  // refused before (PAIRING_HAS_RESULT).
  const lineupDivision = tournament.type !== undefined && isLineupDivision({ type: tournament.type, leagueLineups: tournament.leagueLineups });
  const carried = await loadCarriedMatches(tx, mutation, lockedMatches, lineupDivision);

  if (dropIds.length > 0) {
    await tx.teamPairing.deleteMany({ where: { id: { in: dropIds } } });
    // Their boards' online games cascaded away; their mirror rows go with them.
    await deleteOnlineMirror(tx, [roundId]);
  }

  // The matches placed by hand, in the editor's order: their game rows.
  const placed = [...mutation.updates, ...mutation.additions];
  const tiebreakSlot = new Map<string, number>();
  const planned = placed.flatMap((edit, index) => {
    const position = edit.position ?? lockedMatches.length + index + 1;
    const slot = tiebreak ? tiebreakSlotOf(edit, tiebreak.headRows) : null;
    const games: { homeTeamId: string; awayTeamId: string | null; koMatchNumber: number | null; boards?: TiebreakGameRow["boards"] }[] =
      tiebreak && slot !== null && edit.awayTeamId !== null
        ? tiebreakGameRows({ homeTeamId: edit.homeTeamId, awayTeamId: edit.awayTeamId }, slot, tiebreak.stage)
        : knockout
          ? knockoutGameRows(edit, tournament.koGamesPerMatch ?? 1)
          : [{ homeTeamId: edit.homeTeamId, awayTeamId: edit.awayTeamId, koMatchNumber: null }];
    return games.map((game, g) => {
      const key = `new-${index}-${g}`;
      if (slot !== null) tiebreakSlot.set(key, slot);
      return { key, index, g, position, game };
    });
  });

  // Knockout: the bracket slots — the editor's order for a round placed
  // by hand, the existing slots kept for an automatic round
  // (assignKoSlots); the kept rows whose slot moved are rewritten.
  const slotOf = new Map<string, number>(tiebreak ? tiebreakSlot : []);
  if (knockout && !tiebreak) {
    const kept: KoSlotRow[] = lockedRows
      .filter((r) => !dropIds.includes(r.id))
      .map((r) => ({
        id: r.id,
        boardNumber: r.koBracketSlot ?? 0,
        whitePlayerId: r.homeTeamId,
        blackPlayerId: r.awayTeamId,
        koBracketSlot: r.koBracketSlot,
        isManual: r.isManual,
      }));
    const fresh: KoSlotRow[] = planned.map((p) => ({
      id: p.key,
      boardNumber: p.position,
      whitePlayerId: p.game.homeTeamId,
      blackPlayerId: p.game.awayTeamId,
      koBracketSlot: null,
      isManual: true,
    }));
    const slots = assignKoSlots([...kept, ...fresh]);
    if ("assignments" in slots) {
      for (const [rowId, slot] of slots.assignments) slotOf.set(rowId, slot.koBracketSlot);
    }
    for (const r of lockedRows) {
      const slot = slotOf.get(r.id);
      if (slot !== undefined && slot !== r.koBracketSlot) {
        await tx.teamPairing.update({ where: { id: r.id }, data: { koBracketSlot: slot } });
      }
    }
  }

  // The match numbers (src/lib/team/match-order.ts): kept rows that moved
  // are rewritten, the new rows created with theirs.
  const numbers = editedMatchNumbers(lockedRows, lockedMatches, dropIds, placed, planned, slotOf, knockout);
  for (const r of lockedRows) {
    const n = numbers.get(r.id);
    if (n !== undefined && n !== r.matchNumber) {
      await tx.teamPairing.update({ where: { id: r.id }, data: { matchNumber: n } });
    }
  }

  const now = new Date();
  for (const { key, index, g, game } of planned) {
    const bye = game.awayTeamId === null;
    // The game's old row when the update keeps who plays (`carried`).
    const kept = carried.byUpdate.get(index)?.rows[g] ?? null;
    const row = await tx.teamPairing.create({
      data: {
        ...(kept ? carriedColumns(kept, kept.homeTeamId !== game.homeTeamId ? now : null) : {}),
        roundId,
        homeTeamId: game.homeTeamId,
        awayTeamId: game.awayTeamId,
        isManual: true,
        matchNumber: numbers.get(key)!,
        // A bye scores like the generators' byes: board points outside
        // knockout, the bye's match points in a knockout bracket.
        ...(bye
          ? knockout
            ? { homeScore: tournament.matchPointsForBye }
            : { homeScore: tournament.boardCount * tournament.pointsForBye, awayScore: 0 }
          : {}),
        ...(knockout ? { koBracketSlot: slotOf.get(key) ?? null, koMatchNumber: game.koMatchNumber } : {}),
      },
    });
    // The lineups of a match that kept its two teams, sides following the teams.
    const keptLineups = kept ? (carried.lineups.get(kept.id) ?? []) : [];
    if (keptLineups.length > 0) {
      const swapped = kept!.homeTeamId !== game.homeTeamId;
      const rows = keptLineups.map((l) => ({ ...l, side: swapped ? (l.side === "HOME" ? "AWAY" : "HOME") : l.side }) as const);
      // The boards are rebuilt (no results): the findings of the lineups'
      // submission stay, those of a report go with its results (league WTO
      // port, phase 4).
      await tx.matchLineup.createMany({
        data: rows.map((l) => ({ ...l, entries: l.entries as Prisma.InputJsonValue, findings: lineupStageFindingsValue(l.findings) })),
      });
      const home = rows.find((l) => l.side === "HOME");
      const away = rows.find((l) => l.side === "AWAY");
      // A lineup waiting for the director (Phase 5, `openBlocks`) builds no boards.
      if (home && away && (home.openBlocks ?? []).length === 0 && (away.openBlocks ?? []).length === 0) {
        await writeLineupBoards(tx, row.id, readLineupEntries(home.entries), readLineupEntries(away.entries), tournament);
      }
      continue;
    }
    if (bye) {
      // A knockout bye advances on its own, without boards (as in round 1).
      if (!knockout && !league) {
        for (const data of buildManualByeBoards(lineup(game.homeTeamId), tournament.boardCount, byeResult)) {
          await tx.boardPairing.create({ data: { ...data, teamPairingId: row.id } });
        }
      }
      continue;
    }
    const slot = tiebreakSlot.get(key) ?? null;
    const seat = (teamId: string) =>
      fielded && slot !== null ? fielded.of(slot, teamId).map((m) => ({ ...m, active: true })) : lineup(teamId);
    // League mode: boards come from the two lineups — except a tiebreak
    // sub-round's, seated from the tied match's lineups (`fielded`).
    const built = league && !(fielded && slot !== null)
      ? pendingLineupBoards()
      : buildManualMatchBoards(seat(game.homeTeamId), seat(game.awayTeamId!), game.boards ?? tournament);
    warn(game.homeTeamId, built.shortHome);
    warn(game.awayTeamId!, built.shortAway);
    for (const bp of built.boards) {
      await tx.boardPairing.create({
        data: {
          teamPairingId: row.id,
          boardNumber: bp.boardNumber,
          whitePlayerId: bp.whitePlayerId,
          blackPlayerId: bp.blackPlayerId,
          // A board the short side cannot staff is lost by forfeit.
          result: bp.result,
          whiteIsHome: bp.whiteIsHome,
        },
      });
    }
    if (built.homeScore !== 0 || built.awayScore !== 0) {
      await tx.teamPairing.update({
        where: { id: row.id },
        data: { homeScore: built.homeScore, awayScore: built.awayScore },
      });
    }
  }

  // The postponement requests of the matches that kept who plays, under their old ids.
  if (carried.requests.length > 0) await tx.postponementRequest.createMany({ data: carried.requests });

  return { placed, warnings };
}

/** The columns of a match row an update that keeps who plays carries over. */
const CARRIED_SELECT = {
  id: true,
  homeTeamId: true,
  ...MATCH_FACT_SELECT,
} as const satisfies Prisma.TeamPairingSelect;

type CarriedRow = Prisma.TeamPairingGetPayload<{ select: typeof CARRIED_SELECT }>;

/**
 * The rows (by game, in the match's row order) of each update that keeps who
 * plays, keyed by the update's index in `mutation.updates` (= its index in
 * the placed edits, updates first), and their postponement requests as rows
 * to write back.
 */
async function loadCarriedMatches(
  tx: Tx,
  mutation: TeamPairingMutation,
  lockedMatches: readonly TeamMatch[],
  lineupDivision: boolean,
): Promise<{
  byUpdate: Map<number, { rows: CarriedRow[] }>;
  requests: Prisma.PostponementRequestCreateManyInput[];
  /** League mode: each kept match row's lineups (by the row's id). */
  lineups: Map<string, MatchLineup[]>;
}> {
  const byMatch = new Map(lockedMatches.map((m) => [m.id, m]));
  const keep = new Map<number, TeamMatch>();
  mutation.updates.forEach((u, index) => {
    const m = byMatch.get(u.teamPairingId);
    if (m && keepsPairing(m, u)) keep.set(index, m);
  });
  const rowIds = [...keep.values()].flatMap((m) => m.rowIds);
  if (rowIds.length === 0) return { byUpdate: new Map(), requests: [], lineups: new Map() };
  const [rows, requests, lineupRows] = await Promise.all([
    tx.teamPairing.findMany({ where: { id: { in: rowIds } }, select: CARRIED_SELECT }),
    tx.postponementRequest.findMany({ where: { teamPairingId: { in: rowIds } } }),
    // Only a division in league mode has lineups (no query otherwise).
    lineupDivision ? tx.matchLineup.findMany({ where: { teamPairingId: { in: rowIds } } }) : Promise.resolve([] as MatchLineup[]),
  ]);
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const byUpdate = new Map<number, { rows: CarriedRow[] }>();
  for (const [index, m] of keep) {
    byUpdate.set(index, { rows: m.rowIds.map((id) => rowById.get(id)).filter((r): r is CarriedRow => r !== undefined) });
  }
  const lineups = new Map<string, MatchLineup[]>();
  for (const l of lineupRows) lineups.set(l.teamPairingId, [...(lineups.get(l.teamPairingId) ?? []), l]);
  return { byUpdate, requests, lineups };
}

/** A kept row's id and facts for its new row; `changedAt`: a home / away swap (the effective venue and host may move). */
function carriedColumns(row: CarriedRow, changedAt: Date | null) {
  const { homeTeamId: _home, ...columns } = row;
  void _home;
  return changedAt ? { ...columns, factsChangedAt: changedAt } : columns;
}
