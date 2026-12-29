/**
 * Seed builders for the player route characterizations
 * (`player-move-*` / `player-id-*`): one event with two tournaments, the
 * signed-in arbiter `u1` owning both, players, rounds and games.
 */
import { world, type Row } from "./world";

export const SRC = "ta";
export const DST = "tb";

/** The arbiter `u1` and the event `e1`. */
export function seedOwner(): void {
  world.seed("user", [{ id: "u1", role: "ARBITER", email: "arbiter@example.org", name: "Arbiter" }]);
  world.seed("event", [{ id: "e1", name: "Event", publicSlug: "event", createdById: "u1" }]);
}

export function seedTournament(id: string, data: Row = {}): Row {
  return world.seed("tournament", [
    {
      id,
      name: `Open ${id.toUpperCase()}`,
      type: "SWISS",
      rounds: 5,
      createdById: "u1",
      publicSlug: `open-${id}`,
      eventId: "e1",
      status: "SETUP",
      ...data,
    },
  ])[0];
}

let ranks = new Map<string, number>();

/** Reset the per-tournament starting-rank counters (call in beforeEach). */
export function resetRanks(): void {
  ranks = new Map();
}

export function seedPlayer(id: string, tournamentId: string, data: Row = {}): Row {
  const rank = (ranks.get(tournamentId) ?? 0) + 1;
  ranks.set(tournamentId, rank);
  return world.seed("player", [
    {
      id,
      tournamentId,
      name: `Player ${id}`,
      startingRank: rank,
      ratingNational: 1500 + rank * 10,
      ratingInternational: 1600 + rank * 10,
      ...data,
    },
  ])[0];
}

export function seedRound(id: string, tournamentId: string, roundNumber: number, status: string, data: Row = {}): Row {
  return world.seed("round", [{ id, tournamentId, roundNumber, status, ...data }])[0];
}

export function seedGame(
  id: string,
  roundId: string,
  boardNumber: number,
  white: string,
  black: string | null,
  result = "NOT_PLAYED",
): Row {
  return world.seed("pairing", [{ id, roundId, boardNumber, whitePlayerId: white, blackPlayerId: black, result }])[0];
}

/** A team with its roster (board order = array order). */
export function seedTeam(id: string, tournamentId: string, members: string[], data: Row = {}): Row {
  const team = world.seed("team", [{ id, tournamentId, name: `Team ${id}`, startingRank: 1, ...data }])[0];
  world.seed(
    "teamMember",
    members.map((playerId, i) => ({ id: `${id}-m${i + 1}`, teamId: id, playerId, boardNumber: i + 1 })),
  );
  return team;
}

/** A past move recorded on `tournamentId` (the move link a move back reads). */
export function seedMoveAudit(
  id: string,
  tournamentId: string,
  meta: { fromTournamentId: string; toTournamentId: string; moves: { sourcePlayerId: string; targetPlayerId: string; mode: string }[] },
): Row {
  return world.seed("tournamentAuditEvent", [
    { id, tournamentId, type: "PLAYER_MOVED", severity: "INFO", actorKind: "USER", payload: { meta } },
  ])[0];
}

/**
 * `next-intl/server` whose translators echo the namespace, key and params
 * (`tournamentApi.x {"round":2}`), so a snapshot pins the params a message
 * gets — the global mock (src/test/setup-intl.ts) drops them.
 */
export function intlWithParamsModule() {
  const translator =
    (ns?: string) =>
    (key: string, params?: Record<string, unknown>) =>
      `${ns ? `${ns}.` : ""}${key}${params && Object.keys(params).length ? ` ${JSON.stringify(params)}` : ""}`;
  return {
    getTranslations: async (arg?: string | { namespace?: string }) =>
      translator(typeof arg === "string" ? arg : arg?.namespace),
    getLocale: async () => "en",
    getMessages: async () => ({}),
    getRequestConfig: (fn: unknown) => fn,
  };
}

/** The audit entries of a trace: `[type, onTx, args]` in order. */
export function auditsOf(log: string[]): { type: string; tx: boolean; args: Record<string, unknown> }[] {
  return log
    .filter((l) => l.startsWith("logAudit ("))
    .map((l) => {
      const tx = l.startsWith("logAudit (tx)");
      const args = (JSON.parse(l.slice(l.indexOf("["))) as Record<string, unknown>[])[0];
      return { type: String(args.type), tx, args };
    });
}
