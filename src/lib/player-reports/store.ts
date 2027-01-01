/** The players' reports in the database (docs/plans/tournament-day.md). */
import type { Prisma } from "@/generated/prisma/client";
import { logAudit } from "@/lib/audit";
import type { Actor } from "@/lib/audit/actor";
import { db } from "@/lib/db";
import { ENCOUNTER_SELECT } from "@/lib/encounter/config";
import { isEncounterRound } from "@/lib/encounter/player-results";
import { publishHall } from "@/lib/hall/hub";
import type { PlayerReportInput, ReportKind } from "./rules";

type Tx = Prisma.TransactionClient;

const PLAYERS = { whitePlayer: { select: { id: true, name: true } }, blackPlayer: { select: { id: true, name: true } } } as const;
const ROUND = { select: { roundNumber: true, status: true, tournamentId: true, pairingSystem: true, stageId: true, koRoundIndex: true } } as const;

/** A game of an individual round or a board of a team match. */
export interface ReportedGame {
  id: string;
  team: boolean;
  round: number;
  roundOpen: boolean;
  tournamentId: string;
  decided: boolean;
  /** The round as `isEncounterRound` reads it. */
  system: Parameters<typeof isEncounterRound>[2];
  white: { id: string; name: string };
  black: { id: string; name: string } | null;
}

async function loadGames(tx: Pick<Tx, "pairing" | "boardPairing">, ids: string[]): Promise<Map<string, ReportedGame>> {
  const [games, boards] = await Promise.all([
    tx.pairing.findMany({ where: { id: { in: ids } }, select: { id: true, result: true, round: ROUND, ...PLAYERS } }),
    tx.boardPairing.findMany({ where: { id: { in: ids } }, select: { id: true, result: true, teamPairing: { select: { round: ROUND } }, ...PLAYERS } }),
  ]);
  const game = (g: (typeof games)[number] | (typeof boards)[number], round: (typeof games)[number]["round"], team: boolean): [string, ReportedGame] => [
    g.id,
    { id: g.id, team, round: round.roundNumber, roundOpen: round.status === "PAIRED" || round.status === "IN_PROGRESS", tournamentId: round.tournamentId, decided: g.result !== "NOT_PLAYED", system: round, white: g.whitePlayer, black: g.blackPlayer },
  ];
  return new Map([...games.map((g) => game(g, g.round, false)), ...boards.map((b) => game(b, b.teamPairing.round, true))]);
}

export const loadReportedGame = async (tournamentId: string, id: string): Promise<ReportedGame | null> => {
  const game = (await loadGames(db, [id])).get(id);
  return game?.tournamentId === tournamentId ? game : null;
};

/** Several games per pairing: the arbiter enters each of them in the pairing list. */
export async function isEncounterGame(game: ReportedGame): Promise<boolean> {
  if (game.team) return false;
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id: game.tournamentId }, select: { type: true, ...ENCOUNTER_SELECT } });
  return isEncounterRound(db, tournament, game.system);
}

export interface ArbiterReport {
  id: string;
  kind: ReportKind;
  status: "OPEN" | "DONE" | "REVOKED";
  player: { id: string; name: string };
  round: number | null;
  minutes: number | null;
  reason: string | null;
  createdAt: string;
  handledBy: string | null;
  /** The game the report leaves to decide; null: none. */
  game: { id: string; decided: boolean; encounter: boolean; playerIsWhite: boolean; opponent: string } | null;
}

/**
 * What the arbiter sees: open reports, newest first, then the last handled
 * ones. A delay or a cancelled game is settled once the game has a result;
 * a withdrawal once the player is back.
 */
export async function listReports(tournamentId: string): Promise<{ open: ArbiterReport[]; handled: ArbiterReport[] }> {
  const rows = await db.playerReport.findMany({
    where: { tournamentId },
    orderBy: { createdAt: "desc" },
    take: 500,
    include: { player: { select: { id: true, name: true, active: true } } },
  });
  const games = await loadGames(db, rows.flatMap((r) => (r.gameId ? [r.gameId] : [])));
  const encounters = new Map<number, boolean>();
  for (const g of games.values()) if (g.roundOpen && !encounters.has(g.round)) encounters.set(g.round, await isEncounterGame(g));
  const open: ArbiterReport[] = [];
  const handled: ArbiterReport[] = [];
  for (const r of rows) {
    const game = r.gameId ? games.get(r.gameId) : undefined;
    const running = game?.roundOpen === true && !game.decided;
    const stands = r.kind === "WITHDRAW" ? !r.player.active : running;
    const report: ArbiterReport = {
      id: r.id, kind: r.kind as ReportKind, status: r.status as ArbiterReport["status"], player: { id: r.player.id, name: r.player.name }, round: r.roundNumber, minutes: r.minutes, reason: r.reason,
      createdAt: r.createdAt.toISOString(), handledBy: r.handledBy,
      game: game ? { id: game.id, decided: game.decided, encounter: encounters.get(game.round) ?? false, playerIsWhite: game.white.id === r.playerId, opponent: (game.white.id === r.playerId ? game.black?.name : game.white.name) ?? "" } : null,
    };
    if (r.status === "OPEN" && stands) open.push(report);
    else if (r.kind !== "LATE" && r.status === "DONE" && (r.kind === "CANCEL" ? game?.roundOpen === true && game.decided : stands)) handled.push(report);
  }
  return { open, handled: handled.slice(0, 20) };
}

/** The player's current game: the first open round where theirs is not decided, else the first open round they are in. */
export async function currentGames(tournamentId: string, playerIds: readonly string[]): Promise<Map<string, ReportedGame>> {
  const ids = [...playerIds];
  const seat = { OR: [{ whitePlayerId: { in: ids } }, { blackPlayerId: { in: ids } }] };
  const open = { tournamentId, status: { in: ["PAIRED" as const, "IN_PROGRESS" as const] } };
  const [games, boards] = await Promise.all([
    db.pairing.findMany({ where: { round: open, ...seat }, select: { id: true } }),
    db.boardPairing.findMany({ where: { teamPairing: { round: open }, ...seat }, select: { id: true } }),
  ]);
  const all = [...(await loadGames(db, [...games, ...boards].map((g) => g.id))).values()].sort((a, b) => a.round - b.round);
  const current = new Map<string, ReportedGame>();
  for (const id of ids) {
    const own = all.filter((g) => g.white.id === id || g.black?.id === id);
    const game = own.find((g) => !g.decided) ?? own[0];
    if (game) current.set(id, game);
  }
  return current;
}

export type ReportOutcome = "ok" | "notFound" | "over" | "already";

/**
 * A delay or a cancelled game. The caller has checked that the visitor is
 * this player. A second delay replaces the first; neither touches the game.
 */
export async function reportGame(tournamentId: string, input: Extract<PlayerReportInput, { kind: "LATE" | "CANCEL" }>): Promise<ReportOutcome> {
  const outcome = await db.$transaction(async (tx): Promise<ReportOutcome> => {
    const player = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Player" WHERE "id" = ${input.playerId} AND "tournamentId" = ${tournamentId} FOR UPDATE`;
    if (player.length === 0) return "notFound";
    const game = (await loadGames(tx, [input.gameId])).get(input.gameId);
    if (!game || game.tournamentId !== tournamentId || !game.black || (game.white.id !== input.playerId && game.black.id !== input.playerId)) return "notFound";
    if (!game.roundOpen || game.decided) return "over";
    const open = await tx.playerReport.findMany({ where: { playerId: input.playerId, gameId: input.gameId, status: "OPEN" }, select: { id: true, kind: true } });
    if (open.some((r) => r.kind === "CANCEL")) return "already";
    const late = open.find((r) => r.kind === "LATE");
    const data = { minutes: input.kind === "LATE" ? input.minutes : null, reason: input.reason || null };
    if (late && input.kind === "LATE") {
      await tx.playerReport.update({ where: { id: late.id }, data: { ...data, createdAt: new Date() } });
      return "ok";
    }
    // Who does not come is not late.
    if (late) await tx.playerReport.update({ where: { id: late.id }, data: { status: "REVOKED", handledAt: new Date() } });
    await tx.playerReport.create({ data: { tournamentId, playerId: input.playerId, roundNumber: game.round, gameId: game.id, kind: input.kind, ...data } });
    return "ok";
  });
  if (outcome === "ok") publishHall(tournamentId);
  return outcome;
}

/**
 * The player leaves the tournament: at once out of every round paired from now
 * on (`active` is what the engines read); games played stay. The running
 * game, if any, is left to the arbiter.
 */
export async function withdrawPlayer(tournamentId: string, playerId: string, reason: string | undefined, actor: Actor): Promise<"ok" | "notFound" | "already"> {
  const game = (await currentGames(tournamentId, [playerId])).get(playerId);
  const outcome = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Player" WHERE "id" = ${playerId} FOR UPDATE`;
    const player = await tx.player.findFirst({ where: { id: playerId, tournamentId }, select: { name: true, active: true, withdrawnAt: true } });
    if (!player) return "notFound" as const;
    if (player.withdrawnAt || !player.active) return "already" as const;
    await tx.player.update({ where: { id: playerId }, data: { withdrawnAt: new Date(), withdrawnReason: reason || null, active: false } });
    await tx.playerReport.create({ data: { tournamentId, playerId, roundNumber: game?.round ?? null, gameId: game?.id ?? null, kind: "WITHDRAW", reason: reason || null } });
    // No reason: PLAYER_WITHDRAWN is public, and the reason (often health) is the arbiter's only.
    await logAudit(
      { tournamentId, actor, type: "PLAYER_WITHDRAWN", entity: { type: "player", id: playerId }, before: { active: player.active }, after: { active: false }, meta: { name: player.name, source: "portal" } },
      tx,
    );
    return "ok" as const;
  });
  if (outcome === "ok") publishHall(tournamentId);
  return outcome;
}

export async function settleReport(tournamentId: string, id: string, status: "DONE" | "REVOKED", handledBy: string): Promise<void> {
  await db.playerReport.updateMany({ where: { id, tournamentId }, data: { status, handledBy, handledAt: new Date() } });
  publishHall(tournamentId);
}
