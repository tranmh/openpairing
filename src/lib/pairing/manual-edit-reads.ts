/**
 * The reads of the individual pairing editor's save
 * (PATCH /api/tournaments/[id]/rounds/[roundNumber]/pairings) that decide a
 * block or a knockout slot, and the round it answers with. They read through
 * `db`, outside the transaction (`lockedGamesTouchedBlock` also while it is
 * open: names only, for the text; both name reads take an optional client,
 * so a caller can read through its `tx`). The rules themselves are pure:
 * `manual-edit.ts`, `locked-games.ts`.
 */
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { loadRound } from "@/lib/rounds/load-round";
import type { BlockInstance } from "@/lib/blocks/response";
import {
  gamesLabel,
  isLockingOnlineGame,
  lockedRowsTouched,
  pairingHasResultBlock,
  type OnlineGameRef,
} from "@/lib/pairing/locked-games";
import { wamCrossGroupGames, type EditableRow, type PairingMutation } from "@/lib/pairing/manual-edit";

/**
 * The round with its pairings, players and matched broadcast games, as the
 * editor reads it after the save: the round GET's shape
 * (src/lib/rounds/load-round.ts) without the team matches. The view replaces
 * its round with it (use-pairing-editor.ts), so the live badge stays.
 */
export async function loadRoundWithPairings(tournamentId: string, roundNumber: number) {
  return loadRound(tournamentId, roundNumber, { teamMatches: false });
}

/**
 * The client of the name read: `db` (default), or the caller's transaction
 * client when it asks from inside its transaction. A plain SELECT of names
 * takes no lock and sees the same committed rows either way; through `tx`
 * it does not need a second connection — the offline profile's database
 * (PGlite) has only one, and the global `db` would wait for the open
 * transaction (docs/plans/offline-single-binary.md, finding 3).
 */
type NameReader = Pick<Prisma.TransactionClient, "player">;

/** The online game of each pairing, for the lock of a started game (`isLockedGame`). */
export const PAIRING_ONLINE_GAME = { onlineGame: { select: { status: true } } } as const;

/**
 * PAIRING_HAS_RESULT (class ii) when the edit deletes or re-pairs a game with
 * an entered result or a started online game (rows read with
 * `PAIRING_ONLINE_GAME`); null otherwise. Names the games by their players.
 */
export async function lockedGamesTouchedBlock(
  tournamentId: string,
  roundNumber: number,
  rows: readonly {
    id: string;
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
    onlineGame?: OnlineGameRef;
  }[],
  mutation: PairingMutation,
  client: NameReader = db,
): Promise<BlockInstance | null> {
  return namedPairingHasResultBlock(tournamentId, roundNumber, lockedRowsTouched(rows, mutation), client);
}

/**
 * PAIRING_HAS_RESULT for the rows among `rows` whose online game has started
 * (`isLockingOnlineGame`: ACTIVE, PAUSED, FINISHED); null when there is none.
 * For the edits that keep an entered result but would move the seats of a
 * game played in the browser (the colour swap: its moves belong to the seats
 * it was started with).
 */
export async function startedOnlineGamesBlock(
  tournamentId: string,
  roundNumber: number,
  rows: readonly { whitePlayerId: string; blackPlayerId: string | null; onlineGame?: OnlineGameRef }[],
  client: NameReader = db,
): Promise<BlockInstance | null> {
  return namedPairingHasResultBlock(
    tournamentId,
    roundNumber,
    rows.filter((r) => isLockingOnlineGame(r.onlineGame)),
    client,
  );
}

async function namedPairingHasResultBlock(
  tournamentId: string,
  roundNumber: number,
  touched: readonly { whitePlayerId: string; blackPlayerId: string | null }[],
  client: NameReader,
): Promise<BlockInstance | null> {
  if (touched.length === 0) return null;
  const ids = [...new Set(touched.flatMap((r) => (r.blackPlayerId ? [r.whitePlayerId, r.blackPlayerId] : [r.whitePlayerId])))];
  // Names only (for the text): no lock taken, inside a transaction or not.
  const players = await client.player.findMany({ where: { id: { in: ids }, tournamentId }, select: { id: true, name: true } });
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  return pairingHasResultBlock(roundNumber, gamesLabel(touched, (id) => nameOf.get(id) ?? "?"));
}

/** The rows of the classical round a tiebreak sub-round belongs to (walking koParentRoundNumber up). */
export async function loadChainHeadRows(tournamentId: string, parentRoundNumber: number | null) {
  let cursor = parentRoundNumber;
  let head: { koParentRoundNumber: number | null; pairings: EditableRow[] } | null = null;
  for (let depth = 0; cursor !== null && depth < 8; depth++) {
    head = await db.round.findUnique({
      where: { tournamentId_roundNumber: { tournamentId, roundNumber: cursor } },
      include: { pairings: true },
    });
    if (!head) return null;
    cursor = head.koParentRoundNumber;
  }
  return head?.pairings ?? null;
}

/**
 * The team matches of the classical round a team tiebreak sub-round belongs
 * to (walking koParentRoundNumber up), for the team pairing editor
 * (`validateTeamPairingEdit`'s `tiebreakHeadRows`); null when not found.
 */
export async function loadTeamChainHeadRows(tournamentId: string, parentRoundNumber: number | null) {
  let cursor = parentRoundNumber;
  let head: {
    koParentRoundNumber: number | null;
    teamPairings: { homeTeamId: string; awayTeamId: string | null; koBracketSlot: number | null }[];
  } | null = null;
  for (let depth = 0; cursor !== null && depth < 8; depth++) {
    head = await db.round.findUnique({
      where: { tournamentId_roundNumber: { tournamentId, roundNumber: cursor } },
      select: {
        koParentRoundNumber: true,
        teamPairings: { orderBy: TEAM_MATCH_ORDER, select: { homeTeamId: true, awayTeamId: true, koBracketSlot: true } },
      },
    });
    if (!head) return null;
    cursor = head.koParentRoundNumber;
  }
  return head?.teamPairings ?? null;
}

/** WAM_CROSS_GROUP_GAME for the games of the edited round that pair two groups; null when none do. */
export async function wamCrossGroupBlock(
  tournamentId: string,
  rows: readonly { whitePlayerId: string; blackPlayerId: string | null }[],
): Promise<BlockInstance | null> {
  const ids = [...new Set(rows.flatMap((r) => (r.blackPlayerId ? [r.whitePlayerId, r.blackPlayerId] : [])))];
  if (ids.length === 0) return null;
  const players = await db.player.findMany({
    where: { id: { in: ids }, tournamentId },
    select: { id: true, name: true, group: true },
  });
  const groupOf = new Map(players.map((p) => [p.id, p.group ?? null]));
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const cross = wamCrossGroupGames(rows, groupOf);
  if (cross.length === 0) return null;
  const names = cross
    .map((g) => `${nameOf.get(g.whitePlayerId) ?? "?"} – ${nameOf.get(g.blackPlayerId!) ?? "?"}`)
    .join(", ");
  return {
    code: "WAM_CROSS_GROUP_GAME",
    error: { ns: "tournamentApi", key: "wamCrossGroupGame" },
    params: { count: cross.length, names },
  };
}
