/** The games a score sheet can belong to: pairings, boards of a team match, the single games of an encounter. */
import { db } from "@/lib/db";
import { resolveChess960Sp } from "@/lib/chess960/resolve";
import { ENCOUNTER_SELECT, encounterConfigOfRound } from "@/lib/encounter/config";
import { parseEncounterResults } from "@/lib/encounter/games";
import { isPairedColour } from "@/lib/encounter/single-games";
import { loadHallRound } from "@/lib/hall/tables";
import { publicBoardsOf } from "@/lib/league/held-results";
import { startFenFor } from "@/lib/online/rules";
import { mirrorResultForColorSwap } from "@/lib/pairing/color-swap";
import type { GameResult } from "@/generated/prisma/client";
import type { ResultTag } from "./notation";

export interface SheetGame {
  id: string;
  /** From 1; above 1 only in an encounter. */
  no: number;
  /** Several games in this pairing. */
  several: boolean;
  round: number;
  board: number;
  white: { id: string; name: string };
  black: { id: string; name: string };
  /** Null: the Chess960 position is not drawn yet. */
  startFen: string | null;
  /** The official result; null: none yet. */
  official: ResultTag | null;
}

const TAG: Partial<Record<GameResult, ResultTag>> = { WHITE_WIN: "1-0", BLACK_WIN: "0-1", DRAW: "1/2-1/2" };
const NAMES = { whitePlayer: { select: { id: true, name: true } }, blackPlayer: { select: { id: true, name: true } } } as const;
const ROUND = { select: { roundNumber: true, status: true, chess960Sp: true, pairingSystem: true, koRoundIndex: true, stage: { select: { pairingSystem: true } } } } as const;

/**
 * The games played or being played, by the players in them (all with
 * `players` left out). `publicView`: without the boards of a line-up or a
 * result that is not public yet.
 */
export async function loadSheetGames(tournamentId: string, options: { players?: readonly string[]; rounds?: readonly number[]; publicView: boolean }): Promise<SheetGame[]> {
  const seat = options.players ? { OR: [{ whitePlayerId: { in: [...options.players] } }, { blackPlayerId: { in: [...options.players] } }] } : {};
  const round = { tournamentId, ...(options.rounds ? { roundNumber: { in: [...options.rounds] } } : {}) };
  const [tournament, pairings, allBoards] = await Promise.all([
    db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { type: true, onlinePlay: true, chess960: true, chess960Mode: true, chess960Sp: true, ...ENCOUNTER_SELECT } }),
    db.pairing.findMany({ where: { round, blackPlayerId: { not: null }, ...seat }, select: { id: true, boardNumber: true, result: true, encounterResults: true, chess960Sp: true, round: ROUND, ...NAMES } }),
    db.boardPairing.findMany({ where: { teamPairing: { round }, ...seat }, select: { id: true, boardNumber: true, result: true, chess960Sp: true, teamPairing: { select: { reportStatus: true, round: ROUND } }, ...NAMES } }),
  ]);
  // Played in the app: the moves are recorded already.
  if (tournament.onlinePlay) return [];
  let boards = options.publicView ? await publicBoardsOf(tournamentId, allBoards, (b) => b.teamPairing.reportStatus) : allBoards;
  if (options.publicView) {
    const shown = new Set<string>();
    for (const n of new Set(boards.filter((b) => b.result === "NOT_PLAYED").map((b) => b.teamPairing.round.roundNumber))) for (const t of (await loadHallRound(tournamentId, n, true))?.tables ?? []) for (const g of t.games) shown.add(g);
    boards = boards.filter((b) => b.result !== "NOT_PLAYED" || shown.has(b.id));
  }
  const open = (r: { status: string }) => r.status === "PAIRED" || r.status === "IN_PROGRESS";
  const played = (result: GameResult, r: { status: string }) => TAG[result] !== undefined || (result === "NOT_PLAYED" && open(r));
  const fen = (r: { chess960Sp: number | null }, game: { chess960Sp: number | null }): string | null => {
    if (!tournament.chess960) return startFenFor(null);
    const sp = resolveChess960Sp({ tournament, round: r, game });
    return sp === null ? null : startFenFor(sp);
  };
  const games: SheetGame[] = [];
  for (const p of pairings) {
    const base = { id: p.id, round: p.round.roundNumber, board: p.boardNumber, startFen: fen(p.round, p) };
    const config = encounterConfigOfRound(tournament, { pairingSystem: p.round.pairingSystem, stagePairingSystem: p.round.stage?.pairingSystem, koRoundIndex: p.round.koRoundIndex });
    if (!config) {
      if (played(p.result, p.round)) games.push({ ...base, no: 1, several: false, white: p.whitePlayer, black: p.blackPlayer!, official: TAG[p.result] ?? null });
      continue;
    }
    const results = parseEncounterResults(p.encounterResults) ?? [];
    for (let no = 1; no <= config.games; no++) {
      const stored = results[no - 1] ?? "NOT_PLAYED";
      if (!played(stored, p.round)) continue;
      const paired = isPairedColour(no);
      games.push({ ...base, no, several: true, white: paired ? p.whitePlayer : p.blackPlayer!, black: paired ? p.blackPlayer! : p.whitePlayer, official: TAG[paired ? stored : mirrorResultForColorSwap(stored)] ?? null });
    }
  }
  for (const b of boards) {
    const { whitePlayer: white, blackPlayer: black } = b;
    if (white && black && played(b.result, b.teamPairing.round)) games.push({ id: b.id, no: 1, several: false, round: b.teamPairing.round.roundNumber, board: b.boardNumber, startFen: fen(b.teamPairing.round, b), white, black, official: TAG[b.result] ?? null });
  }
  return games.sort((a, b) => a.round - b.round || a.board - b.board || a.no - b.no);
}

/** The game of a sheet: by its id, else (the rows were written anew by a restore) the player's only game of that round and number. */
export function gameOfSheet(games: readonly SheetGame[], sheet: { gameId: string; gameNo: number; playerId: string; roundNumber: number }): SheetGame | null {
  const own = games.filter((g) => g.no === sheet.gameNo && (g.white.id === sheet.playerId || g.black.id === sheet.playerId));
  const byId = own.find((g) => g.id === sheet.gameId);
  if (byId) return byId;
  const round = own.filter((g) => g.round === sheet.roundNumber);
  return round.length === 1 ? round[0] : null;
}
