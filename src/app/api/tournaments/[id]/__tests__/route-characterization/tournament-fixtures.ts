/**
 * Seeds for the tournaments/[id] and create-POST characterization
 * (tournament-*.characterization.test.ts).
 *
 * Users: u1 ARBITER (creator of t1), u2 ARBITER (foreign: read-only),
 * u3 a role the app does not know, u4 ARBITER (OPERATIONS collaborator),
 * u5 ARBITER (FULL collaborator), u6 ADMIN.
 */
import { world, type Row } from "./harness";

export type RoundSpec = number | { n: number; status: string; pairingSystem?: string | null };

export interface TournamentSeed {
  type?: string;
  status?: string;
  rounds?: number;
  /** Active players p1..pN (default 8). */
  players?: number;
  /** Active teams tm1..tmN (default 0). */
  teams?: number;
  /** Rounds r1..: a number = that many COMPLETED rounds. */
  roundsList?: RoundSpec[];
  /** Stage rows (default: one implicit stage mirroring the type). */
  stages?: Row[];
  extra?: Row;
}

/** The users and the event e1 (owned by u1); no tournament. */
export function seedUsers(): void {
  world.seed("user", [
    { id: "u1", role: "ARBITER", email: "u1@x.test", name: "Owner" },
    { id: "u2", role: "ARBITER", email: "u2@x.test", name: "Foreign" },
    { id: "u3", role: "UNKNOWN", email: "u3@x.test", name: "Player" },
    { id: "u4", role: "ARBITER", email: "u4@x.test", name: "Ops" },
    { id: "u5", role: "ARBITER", email: "u5@x.test", name: "Full" },
    { id: "u6", role: "ADMIN", email: "u6@x.test", name: "Admin" },
  ]);
  world.seed("event", [{ id: "e1", name: "Event", publicSlug: "event-1", createdById: "u1" }, { id: "e2", name: "Other", publicSlug: "event-2", createdById: "u2" }]);
}

const STAGE_SYSTEM: Record<string, string> = {
  SWISS: "SWISS",
  ROUND_ROBIN: "ROUND_ROBIN",
  WAM: "WAM",
  KNOCKOUT: "KNOCKOUT",
  SWISS_TEAM: "SWISS_TEAM",
  RR_TEAM: "RR_TEAM",
  KNOCKOUT_TEAM: "KNOCKOUT_TEAM",
};

/** t1 owned by u1, with collaborators u4 (OPERATIONS) and u5 (FULL). */
export function seedTournament(seed: TournamentSeed = {}): Row {
  seedUsers();
  const type = seed.type ?? "SWISS";
  const isKo = type === "KNOCKOUT" || type === "KNOCKOUT_TEAM";
  const [t] = world.seed("tournament", [
    {
      id: "t1",
      name: "Open",
      type,
      status: seed.status ?? "IN_PROGRESS",
      rounds: seed.rounds ?? 5,
      createdById: "u1",
      publicSlug: "open-2026",
      registrationToken: "secret-token",
      ...(isKo ? { koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" } : {}),
      ...(seed.extra ?? {}),
    },
  ]);
  world.seed("tournamentCollaborator", [
    { id: "c4", tournamentId: "t1", userId: "u4", permission: "OPERATIONS" },
    { id: "c5", tournamentId: "t1", userId: "u5", permission: "FULL" },
  ]);
  const players = seed.players ?? 8;
  world.seed(
    "player",
    Array.from({ length: players }, (_, i) => ({
      id: `p${i + 1}`,
      tournamentId: "t1",
      firstName: `F${i + 1}`,
      lastName: `L${i + 1}`,
      startingRank: i + 1,
      ratingNational: 2000 - i * 50,
      ratingInternational: i % 2 === 0 ? 2100 - i * 40 : null,
      email: `p${i + 1}@x.test`,
      claimCode: `claim-${i + 1}`,
      staffRemark: "note",
      active: true,
    })),
  );
  if (seed.teams) {
    world.seed(
      "team",
      Array.from({ length: seed.teams }, (_, i) => ({
        id: `tm${i + 1}`,
        tournamentId: "t1",
        name: `Team ${i + 1}`,
        startingRank: i + 1,
        active: true,
      })),
    );
  }
  const stages = seed.stages ?? [
    { id: "s0", index: 0, name: "Stage", pairingSystem: STAGE_SYSTEM[type], status: "ACTIVE", rounds: seed.rounds ?? 5 },
  ];
  world.seed(
    "stage",
    stages.map((s) => ({ tournamentId: "t1", ...s })),
  );
  const firstStage = stages[0]?.id ?? null;
  world.seed(
    "round",
    (seed.roundsList ?? []).flatMap((spec) => {
      if (typeof spec === "number") {
        return Array.from({ length: spec }, (_, j) => ({
          id: `r${j + 1}`,
          tournamentId: "t1",
          stageId: firstStage,
          roundNumber: j + 1,
          status: "COMPLETED",
          pairingSystem: STAGE_SYSTEM[type],
        }));
      }
      return [
        {
          id: `r${spec.n}`,
          tournamentId: "t1",
          stageId: firstStage,
          roundNumber: spec.n,
          status: spec.status,
          pairingSystem: spec.pairingSystem === undefined ? STAGE_SYSTEM[type] : spec.pairingSystem,
        },
      ];
    }),
  );
  return t;
}

/** Bracket pairings of a played knockout round: p(2k-1) beats p(2k). */
export function seedKoPairings(roundId: string, players: number): void {
  world.seed(
    "pairing",
    Array.from({ length: players / 2 }, (_, k) => ({
      id: `${roundId}-g${k + 1}`,
      roundId,
      boardNumber: k + 1,
      whitePlayerId: `p${2 * k + 1}`,
      blackPlayerId: `p${2 * k + 2}`,
      result: "WHITE_WIN",
      koBracketSlot: k + 1,
      koMatchNumber: 1,
    })),
  );
}

/** Swiss-like pairings of a completed round: board k = p(2k-1) vs p(2k), white wins. */
export function seedSwissPairings(roundId: string, players: number, result = "WHITE_WIN"): void {
  world.seed(
    "pairing",
    Array.from({ length: Math.floor(players / 2) }, (_, k) => ({
      id: `${roundId}-g${k + 1}`,
      roundId,
      boardNumber: k + 1,
      whitePlayerId: `p${2 * k + 1}`,
      blackPlayerId: `p${2 * k + 2}`,
      result,
    })),
  );
}

export const PUT_URL = "/api/tournaments/t1";
export const PARAMS = { id: "t1" };
