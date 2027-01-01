/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Final review, finding 10: the settings PUT's bare refusals are explained
 * blocks (docs/plans/arbiter-flexibility.md, "Shared mechanism"):
 *
 * - KO bracket shape after round 1 → KO_BRACKET_LOCKED
 * - Chess960 settings once a round exists → CHESS960_LOCKED
 * - `rounds` below a round that exists → ROUNDS_BELOW_EXISTING (was 400)
 * - online play / its time control while games run → ONLINE_SETTINGS_LOCKED
 *   (docs/plans/online-play.md; the chat switch stays free)
 *
 * All class ii, 409 `{ error, code, block }` with the legacy `error` kept and
 * workarounds that really resolve them: reset (the settings' danger zone),
 * copy (the overview's Duplicate), the pairings page.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireConfigPermission: vi.fn().mockResolvedValue(null),
  requireOwnerPermission: vi.fn().mockResolvedValue(null),
  assertEventAttachable: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: { findUnique: vi.fn(), update: vi.fn() },
    round: {
      count: vi.fn(),
      findFirst: vi.fn(),
      // readSettingsRoundFacts: the count and latest round number of the
      // rounds that count, answered from the count / findFirst mocks.
      async aggregate(this: { count: () => Promise<number>; findFirst?: () => Promise<{ roundNumber: number } | null> }) {
        const count = (await this.count()) ?? 0;
        const latest = this.findFirst ? await this.findFirst() : null;
        return { _count: { _all: count }, _max: { roundNumber: latest?.roundNumber ?? (count > 0 ? count : null) } };
      },
    },
    // countRunningOnlineGames: the ACTIVE / PAUSED games of the tournament.
    onlineGame: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/arbiter/upsert-alias", () => ({ upsertArbiterAlias: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/audit/fields/tournament", () => ({ AUDIT_TOURNAMENT_FIELDS: { id: true, name: true } }));
vi.mock("@/lib/validations/tournament-data", () => ({
  toTournamentDbData: vi.fn((v: Record<string, unknown>) => v),
  toTournamentUpdateData: vi.fn((v: Record<string, unknown>) => v),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const base = {
  name: "T",
  timeControlType: "STANDARD" as const,
  sortingDisplay: "NAT_THEN_INT_RATING" as const,
  colorForHome: "WHITE" as const,
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0" as const,
  ratedFide: false,
  ratedNational: false,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
};

const ko = {
  ...base,
  type: "KNOCKOUT" as const,
  rounds: 3,
  koBracketFormat: "SINGLE_ELIMINATION" as const,
  koGamesPerMatch: 1,
  koSeedingMethod: "BY_RATING" as const,
  koThirdPlaceMatch: false,
  koTiebreakPolicy: "FIDE_FULL" as const,
};

const stored = {
  id: "t1",
  type: "KNOCKOUT",
  rounds: 3,
  fideMode: "NONE",
  isTestCopy: false,
  eventId: null,
  koGamesPerMatch: 1,
  koBracketFormat: "SINGLE_ELIMINATION",
  koSeedingMethod: "BY_RATING",
  chess960: false,
  chess960Mode: null,
  chess960Sp: null,
  onlinePlay: true,
  onlineBaseMinutes: 15,
  onlineIncrementSeconds: 10,
  onlineChatEnabled: true,
};

type Res = {
  status: number;
  body: { error: string; code: string; block: { code: string; overridable: boolean; workarounds: { id: string; href?: string }[] } };
};

async function put(body: unknown): Promise<Res> {
  const { PUT } = await import("../route");
  return PUT(
    { json: () => Promise.resolve(body), url: "https://test/api/tournaments/t1" } as Request,
    { params: Promise.resolve({ id: "t1" }) },
  ) as unknown as Promise<Res>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1", role: "ARBITER" } },
  } as never);
  vi.mocked(db.round.count).mockResolvedValue(1 as never);
  vi.mocked(db.round.findFirst).mockResolvedValue({ roundNumber: 1 } as never);
});

describe("settings PUT — explained blocks instead of bare refusals", () => {
  test("knockout bracket shape after round 1: KO_BRACKET_LOCKED, reset or copy", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(stored as never);
    const res = await put({ ...ko, koGamesPerMatch: 3 });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "tournamentApi.knockoutConfigLockedAfterRound1",
      code: "KO_BRACKET_LOCKED",
      block: { code: "KO_BRACKET_LOCKED", overridable: false },
    });
    expect(res.body.block.workarounds).toEqual([
      expect.objectContaining({ id: "resetTournament", href: "/tournaments/t1/edit?tab=other" }),
      expect.objectContaining({ id: "copyTournament", href: "/tournaments/t1" }),
    ]);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("Chess960 settings once a round exists: CHESS960_LOCKED, reset, copy or the pairings (per-round position)", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ ...stored, type: "SWISS" } as never);
    const res = await put({ ...base, type: "SWISS", rounds: 3, chess960: true, chess960Mode: "ROUND" });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "tournamentApi.chess960ConfigLockedAfterRound1",
      code: "CHESS960_LOCKED",
      block: { code: "CHESS960_LOCKED", overridable: false },
    });
    expect(res.body.block.workarounds.map((w) => w.id)).toEqual(["resetTournament", "copyTournament", "openPairings"]);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("rounds below a round that exists: ROUNDS_BELOW_EXISTING naming both numbers (was a bare 400)", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ ...stored, type: "SWISS", rounds: 7 } as never);
    vi.mocked(db.round.findFirst).mockResolvedValue({ roundNumber: 5 } as never);
    const res = await put({ ...base, type: "SWISS", rounds: 3 });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "tournamentApi.cannotShrinkRoundsBelowExisting",
      code: "ROUNDS_BELOW_EXISTING",
      block: { code: "ROUNDS_BELOW_EXISTING", overridable: false },
    });
    expect((res.body.block as unknown as { reason: string }).reason).toBe("blocks.reason.ROUNDS_BELOW_EXISTING");
    expect(res.body.block.workarounds.map((w) => w.id)).toEqual(["openPairings", "resetTournament"]);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("settings PUT — online play while games run (ONLINE_SETTINGS_LOCKED)", () => {
  const swiss = { ...base, type: "SWISS" as const, rounds: 3 };
  const online = { onlinePlay: true, onlineBaseMinutes: 15, onlineIncrementSeconds: 10, onlineChatEnabled: true };

  beforeEach(() => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ ...stored, type: "SWISS" } as never);
  });

  test.each([
    ["switched off", { onlinePlay: false }],
    ["base time changed", { onlineBaseMinutes: 5 }],
    ["increment changed", { onlineIncrementSeconds: 0 }],
  ])("%s while 2 games run: 409, the Online tab as the way out, nothing written", async (_label, change) => {
    vi.mocked(db.onlineGame.count).mockResolvedValue(2 as never);
    const res = await put({ ...swiss, ...online, ...change });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "tournamentApi.onlinePlayLockedWhileGamesRun",
      code: "ONLINE_SETTINGS_LOCKED",
      block: { code: "ONLINE_SETTINGS_LOCKED", overridable: false },
    });
    expect(res.body.block.workarounds).toEqual([
      expect.objectContaining({ id: "openOnline", href: "/tournaments/t1/online" }),
    ]);
    expect(vi.mocked(db.onlineGame.count).mock.calls[0][0]).toEqual({
      where: { tournamentId: "t1", status: { in: ["ACTIVE", "PAUSED"] } },
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("no game runs: the change goes through", async () => {
    vi.mocked(db.onlineGame.count).mockResolvedValue(0 as never);
    vi.mocked(db.$transaction).mockResolvedValueOnce({ id: "t1" } as never);
    const res = await put({ ...swiss, ...online, onlineBaseMinutes: 5 });
    expect(res.status).toBe(200);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  test("the chat switch is free while games run: the running games are not even counted", async () => {
    vi.mocked(db.onlineGame.count).mockResolvedValue(3 as never);
    vi.mocked(db.$transaction).mockResolvedValueOnce({ id: "t1" } as never);
    const res = await put({ ...swiss, ...online, onlineChatEnabled: false });
    expect(res.status).toBe(200);
    expect(db.onlineGame.count).not.toHaveBeenCalled();
  });
});
