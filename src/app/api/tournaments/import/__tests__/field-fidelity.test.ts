/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));

vi.mock("@/lib/api-error", () => ({
  errorResponse: (status: number, message: string) =>
    Response.json({ error: message }, { status }),
}));

vi.mock("@/lib/backup", () => ({
  buildTournamentData: vi.fn((t: Record<string, unknown>) => t),
  buildPlayerData: vi.fn((p: Record<string, unknown>) => p),
  buildTeamData: vi.fn((t: Record<string, unknown>) => t),
  healStagesAfterRestore: vi.fn(async () => {}),
}));

vi.mock("@/lib/slug", () => ({
  generateSlug: vi.fn((name: string) => `${name}-slug`),
}));

vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: vi.fn(async () => undefined),
}));

/** Rows each model's `createMany` received (the import writes in batches). */
const created: Record<string, Array<Record<string, unknown>>> = {};
const rows = (model: string) => created[model] ?? [];
const tournamentCreate = vi.fn(async (args: { data: Record<string, unknown> }) => ({ id: args.data.id }));

const fakeTx = new Proxy({ tournament: { create: tournamentCreate } } as Record<string, unknown>, {
  get(target, model) {
    if (typeof model !== "string") return undefined;
    if (model in target) return target[model];
    return {
      createMany: async (args: { data: Array<Record<string, unknown>> }) => {
        (created[model] ??= []).push(...args.data);
        return { count: args.data.length };
      },
    };
  },
});

const transactionMock = vi.fn(async (cb: (tx: typeof fakeTx) => unknown) => cb(fakeTx));

vi.mock("@/lib/db", () => ({
  db: {
    $transaction: (cb: (tx: typeof fakeTx) => unknown) => transactionMock(cb),
  },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);

function asUser(role: string) {
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role, email: "u@x", name: "U" } as never,
  });
}

function req(body: unknown) {
  return new Request("http://localhost/api/tournaments/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const baseTournament = {
  name: "Test Cup",
  type: "KNOCKOUT",
  status: "IN_PROGRESS",
  timeControlType: "STANDARD",
  rounds: 3,
  ratedFide: false,
  ratedNational: false,
  pointsForBye: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(created)) delete created[k];
  asUser("ADMIN");
  transactionMock.mockImplementation(async (cb) => cb(fakeTx));
});

describe("POST /api/tournaments/import — KO tiebreak + Chess960 field fidelity", () => {
  test("KO tiebreak backup: restores koTiebreakStage, koParentRoundNumber, koManualResolutions on round", async () => {
    const body = {
      version: "1.0",
      exportedAt: new Date().toISOString(),
      tournament: baseTournament,
      players: [
        { startingRank: 1, name: "Alice", active: true },
        { startingRank: 2, name: "Bob", active: true },
      ],
      teams: [],
      rounds: [
        {
          roundNumber: 4,
          status: "COMPLETED",
          koBracketType: "WINNER",
          koRoundIndex: 2,
          koTiebreakStage: "RAPID",
          koParentRoundNumber: 3,
          koManualResolutions: { "slot-1": "player-1" },
          chess960Sp: 518,
          pairings: [
            {
              boardNumber: 1,
              whitePlayerRank: 1,
              blackPlayerRank: 2,
              result: "WHITE_WIN",
              isManual: false,
              koBracketSlot: 1,
              koMatchNumber: 1,
              chess960Sp: 518,
            },
          ],
          teamPairings: [],
        },
      ],
    };

    const res = await POST(req(body));
    expect((res as unknown as { status?: number }).status).toBe(201);

    expect(rows("round")).toHaveLength(1);
    const roundArgs = rows("round")[0];
    expect(roundArgs).toMatchObject({
      koBracketType: "WINNER",
      koRoundIndex: 2,
      koTiebreakStage: "RAPID",
      koParentRoundNumber: 3,
      chess960Sp: 518,
    });
    // Not the `[{ slotNumber, winnerId }]` shape: kept as the file holds it.
    expect(roundArgs.koManualResolutions).toEqual({ "slot-1": "player-1" });
    expect(rows("pairing")[0]).toMatchObject({ koBracketSlot: 1, koMatchNumber: 1, chess960Sp: 518 });
  });

  test("imports Round.pairingSystem (absent → the column default, NULL)", async () => {
    const body = {
      version: "1.0",
      exportedAt: new Date().toISOString(),
      tournament: { ...baseTournament },
      players: [{ startingRank: 1, name: "Alice", active: true }],
      rounds: [
          { roundNumber: 1, status: "COMPLETED", pairingSystem: "ROUND_ROBIN", pairings: [] },
          { roundNumber: 2, status: "PAIRED", pairingSystem: "SWISS", pairings: [] },
          { roundNumber: 3, status: "PAIRED", pairings: [] },
        ],
    };
    const res = await POST(req(body));
    expect((res as unknown as { status?: number }).status).toBe(201);
    const systems = rows("round").map((r) => r.pairingSystem);
    expect(systems).toEqual(["ROUND_ROBIN", "SWISS", undefined]);
    expect(rows("round")[2]).not.toHaveProperty("pairingSystem");
  });

  test("team backup: imports TeamPairing.isManual (absent → the column default, false)", async () => {
    const body = {
      version: "1.0",
      exportedAt: new Date().toISOString(),
      tournament: { ...baseTournament, type: "SWISS_TEAM" },
      players: [
        { startingRank: 1, name: "Alice", active: true },
        { startingRank: 2, name: "Bob", active: true },
      ],
      teams: [
        { startingRank: 1, name: "Team A", members: [{ boardNumber: 1, playerRank: 1 }] },
        { startingRank: 2, name: "Team B", active: false, members: [{ boardNumber: 1, playerRank: 2 }] },
      ],
      rounds: [
        {
          roundNumber: 1,
          status: "PAIRED",
          pairings: [],
          teamPairings: [
            { homeTeamRank: 1, awayTeamRank: 2, isManual: true, boardPairings: [] },
            { homeTeamRank: 2, awayTeamRank: null, boardPairings: [] },
          ],
        },
      ],
    };

    const res = await POST(req(body));
    expect((res as unknown as { status?: number }).status).toBe(201);
    expect(rows("teamPairing")[0]).toMatchObject({ isManual: true });
    expect(rows("teamPairing")[1]).not.toHaveProperty("isManual");
    // The withdrawn team stays withdrawn; the other takes the column default (active).
    expect(rows("team").map((t) => t.active)).toEqual([undefined, false]);
  });

  // Final review, finding 4: a backup taken before TeamPairing.matchNumber
  // existed numbers its matches by their order in the file.
  test("team backup: imports TeamPairing.matchNumber (absent → the order in the file)", async () => {
    const team = (rank: number) => ({ startingRank: rank, name: `Team ${rank}`, members: [{ boardNumber: 1, playerRank: rank }] });
    const players = [1, 2, 3, 4].map((r) => ({ startingRank: r, name: `P${r}`, active: true }));
    const body = (teamPairings: unknown[]) => ({
      version: "1.0",
      exportedAt: new Date().toISOString(),
      tournament: { ...baseTournament, type: "SWISS_TEAM" },
      players,
      teams: [team(1), team(2), team(3), team(4)],
      rounds: [{ roundNumber: 1, status: "PAIRED", pairings: [], teamPairings }],
    });

    await POST(req(body([
      { homeTeamRank: 3, awayTeamRank: 4, boardPairings: [] },
      { homeTeamRank: 1, awayTeamRank: 2, boardPairings: [] },
    ])));
    expect(rows("teamPairing").map((r) => r.matchNumber)).toEqual([1, 2]);

    delete created.teamPairing;
    await POST(req(body([
      { homeTeamRank: 3, awayTeamRank: 4, matchNumber: 2, boardPairings: [] },
      { homeTeamRank: 1, awayTeamRank: 2, matchNumber: 1, boardPairings: [] },
    ])));
    expect(rows("teamPairing").map((r) => r.matchNumber)).toEqual([2, 1]);
  });

  test("control: plain Swiss backup imports without error and without spurious KO fields", async () => {
    const body = {
      version: "1.0",
      exportedAt: new Date().toISOString(),
      tournament: { ...baseTournament, type: "SWISS" },
      players: [
        { startingRank: 1, name: "Alice", active: true },
        { startingRank: 2, name: "Bob", active: true },
      ],
      teams: [],
      rounds: [
        {
          roundNumber: 1,
          status: "COMPLETED",
          koBracketType: null,
          koRoundIndex: null,
          koTiebreakStage: null,
          koParentRoundNumber: null,
          koManualResolutions: null,
          chess960Sp: null,
          pairings: [
            {
              boardNumber: 1,
              whitePlayerRank: 1,
              blackPlayerRank: 2,
              result: "WHITE_WIN",
              isManual: false,
              koBracketSlot: null,
              koMatchNumber: null,
              chess960Sp: null,
            },
          ],
          teamPairings: [],
        },
      ],
    };

    const res = await POST(req(body));
    expect((res as unknown as { status?: number }).status).toBe(201);

    expect(rows("round")).toHaveLength(1);
    const roundArgs = rows("round")[0];
    expect(roundArgs).toMatchObject({
      koBracketType: null,
      koRoundIndex: null,
      koTiebreakStage: null,
      koParentRoundNumber: null,
      chess960Sp: null,
    });
  });
});
