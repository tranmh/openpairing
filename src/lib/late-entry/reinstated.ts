/**
 * A withdrawn player reinstated while a round is paired (Altbach
 * FINDING-13). A Swiss round paired while they were withdrawn has no row for
 * them: they score nothing in it unless the arbiter acts. The reinstatement
 * goes through (it is not a refusal); its answer carries the explained notice
 * `REINSTATED_OPEN_ROUND`, as a late entrant's add carries
 * `LATE_ENTRY_OPEN_ROUND`.
 *
 * Swiss only: a round robin, WAM or bracket keeps a withdrawn player's rows
 * in the rounds already drawn, and in a team event the player is a roster
 * member (the lineup decides) — neither leaves them out of a paired round.
 * "Activate all" names every player left out in one notice
 * (`REINSTATED_OPEN_ROUND_SEVERAL`, F-A3); a team reinstated while a Swiss
 * team round is paired gets `REINSTATED_OPEN_ROUND` (the team twin, F-A3).
 */
import type { Prisma } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { loadLateEntryContext } from "./context";
import type { LateEntryNotice, LateEntrySituation } from "./missed-rounds";

/**
 * The notice of a reinstatement: the situation of the stage in effect and
 * whether the player has a row in its open round. Pure.
 */
export function reinstatedNotice(
  situation: LateEntrySituation,
  inOpenRound: boolean,
): LateEntryNotice | null {
  if (situation.kind !== "byes" || situation.openRound === null || inOpenRound) return null;
  return { code: "REINSTATED_OPEN_ROUND", params: { round: situation.openRound }, workarounds: ["openPairings"] };
}

type Client = Pick<typeof defaultDb, "tournament" | "stage" | "round"> & Pick<Prisma.TransactionClient, "pairing">;
type TeamClient = Pick<typeof defaultDb, "tournament" | "stage" | "round"> & Pick<Prisma.TransactionClient, "teamPairing">;

/** Reads the situation and the player's row in the open round; the notice or null. */
export async function loadReinstatedNotice(
  tournamentId: string,
  playerId: string,
  client: Client = defaultDb,
): Promise<LateEntryNotice | null> {
  const ctx = await loadLateEntryContext(tournamentId, "player", client);
  if (!ctx || ctx.situation.kind !== "byes" || ctx.situation.openRound === null) return null;
  const rows = await client.pairing.count({
    where: {
      round: { tournamentId, roundNumber: ctx.situation.openRound },
      OR: [{ whitePlayerId: playerId }, { blackPlayerId: playerId }],
    },
  });
  return reinstatedNotice(ctx.situation, rows > 0);
}

/**
 * "Activate all": the reinstated players a paired Swiss round left out, named
 * in one notice (F-A3). `players` are the rows the request reinstated.
 */
export async function loadReinstatedNoticeForMany(
  tournamentId: string,
  players: readonly { id: string; name: string }[],
  client: Client = defaultDb,
): Promise<{ notice: LateEntryNotice | null; notInRound: { id: string; name: string }[] }> {
  const none = { notice: null, notInRound: [] };
  if (players.length === 0) return none;
  const ctx = await loadLateEntryContext(tournamentId, "player", client);
  if (!ctx || ctx.situation.kind !== "byes" || ctx.situation.openRound === null) return none;
  const ids = players.map((p) => p.id);
  const rows = await client.pairing.findMany({
    where: {
      round: { tournamentId, roundNumber: ctx.situation.openRound },
      OR: [{ whitePlayerId: { in: ids } }, { blackPlayerId: { in: ids } }],
    },
    select: { whitePlayerId: true, blackPlayerId: true },
  });
  const seated = new Set(rows.flatMap((r) => [r.whitePlayerId, r.blackPlayerId]));
  const notInRound = players.filter((p) => !seated.has(p.id)).map((p) => ({ id: p.id, name: p.name }));
  if (notInRound.length === 0) return none;
  return {
    notice: {
      code: "REINSTATED_OPEN_ROUND_SEVERAL",
      params: { round: ctx.situation.openRound, names: notInRound.map((p) => p.name).join(", "), count: notInRound.length },
      workarounds: ["openPairings"],
    },
    notInRound,
  };
}

/** A team reinstated while a Swiss team round is paired without it (F-A3, the team twin). */
export async function loadReinstatedTeamNotice(
  tournamentId: string,
  teamId: string,
  client: TeamClient = defaultDb,
): Promise<LateEntryNotice | null> {
  const ctx = await loadLateEntryContext(tournamentId, "team", client);
  if (!ctx || ctx.situation.kind !== "team-byes" || ctx.situation.openRound === null) return null;
  const matches = await client.teamPairing.count({
    where: { round: { tournamentId, roundNumber: ctx.situation.openRound }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
  });
  if (matches > 0) return null;
  return { code: "REINSTATED_OPEN_ROUND", params: { round: ctx.situation.openRound }, workarounds: ["openPairings"] };
}
