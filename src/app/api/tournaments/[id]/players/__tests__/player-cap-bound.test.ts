/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * RISK-026 (triage needed): CLAUDE.md's pagination rule rests on
 * "in-tournament data is bounded at ≤500 by design", but NO code path
 * enforces that bound — POST /players, POST /players/bulk, registration
 * approval and both importers all add players unconditionally (the TRF
 * validator caps at 2000, not 500). A 501st (or 5000th) player silently
 * breaks the design assumption the unpaginated player lists, pairing engine
 * inputs, exports and standings are built on.
 *
 * The two it.fails below codify the ENFORCED reading (reject with 400 once
 * the bound is reached). They FAIL today because the routes accept the
 * players — flip them when a cap lands. Enforcing the cap changes the
 * successful-path behavior of oversized bulk imports, hence RISKY, not fixed
 * here. Suggested fix: a shared count-guard helper applied to players POST /
 * bulk, registration approval (single + bulk), move (destination), backup
 * import and trf-import, with a single MAX_TOURNAMENT_PLAYERS constant.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue("backup-1"),
}));
vi.mock("@/lib/db", () => ({
  db: {
    player: {
      aggregate: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      createMany: vi.fn(),
    },
    round: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const params = Promise.resolve({ id: "t1" });

function jsonRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  // The tournament already sits AT the designed bound.
  vi.mocked(db.player.count).mockResolvedValue(500 as never);
  vi.mocked(db.player.aggregate).mockResolvedValue({ _max: { startingRank: 500 } } as never);
  vi.mocked(db.round.count).mockResolvedValue(0 as never);
  vi.mocked(db.player.create).mockImplementation(((args: { data: Record<string, unknown> }) =>
    Promise.resolve({ id: "p-new", ...args.data })) as never);
  vi.mocked(db.player.createMany).mockResolvedValue({ count: 1 } as never);
  vi.mocked(db.$transaction).mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      player: {
        create: vi.mocked(db.player.create),
        createMany: vi.mocked(db.player.createMany),
        aggregate: vi.mocked(db.player.aggregate),
      },
      round: { count: vi.mocked(db.round.count) },
    });
  });
});

describe("designed ≤500 in-tournament player bound (RISK-026 — unenforced today)", () => {
  test.fails("POST /players rejects the 501st player with 400", async () => {
    const { POST } = await import("../route");
    const res = (await POST(jsonRequest({ name: "Player 501" }), { params })) as {
      status: number;
    };
    expect(res.status).toBe(400); // actual today: 201
  });

  test.fails("POST /players/bulk rejects a batch that pushes the count past 500", async () => {
    const { POST } = await import("../bulk/route");
    const res = (await POST(jsonRequest({ players: [{ name: "Player 501" }] }), {
      params,
    })) as { status: number };
    expect(res.status).toBe(400); // actual today: 201
  });
});
