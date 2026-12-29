/**
 * POST broadcast/games/[gameId]/match — global lock order
 * (src/lib/rounds/lock.ts): Round → rows under it → Tournament.
 *
 * The manual match wrote the BroadcastGame row and then bumped the
 * Tournament's broadcast revision. A break-glass colour swap holds the round,
 * revokes FIDE mode (Tournament row) and then detaches the BroadcastGame rows
 * of the swapped games: BroadcastGame → Tournament here against Tournament →
 * BroadcastGame there is a cycle. The match takes the game's round lock
 * first; a round deleted meanwhile answers the pre-check's 404.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

const calls: string[] = [];
let lockRows: unknown[] = [{ status: "IN_PROGRESS" }];
const tx = {
  $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    calls.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
    return lockRows;
  }),
  broadcastGame: {
    update: vi.fn(async () => {
      calls.push("broadcastGame.update");
      return { id: "bg1", status: "LIVE", pairingId: "pr1", boardPairingId: null };
    }),
  },
  tournament: {
    update: vi.fn(async () => {
      calls.push("tournament.update");
      return {};
    }),
  },
};

vi.mock("@/lib/db", () => ({
  db: {
    broadcastGame: {
      findFirst: vi.fn(async (args: { where: { id: unknown } }) =>
        args.where.id === "bg1"
          ? { id: "bg1", roundId: "round-1", resultTag: null, pairingId: null, boardPairingId: null }
          : null,
      ),
    },
    pairing: { findFirst: vi.fn(async () => ({ id: "pr1" })) },
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
  },
}));

import { POST } from "../route";

const post = (body: unknown) =>
  POST({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1", gameId: "bg1" }),
  }) as unknown as Promise<{ status: number; body: unknown }>;

beforeEach(() => {
  calls.length = 0;
  lockRows = [{ status: "IN_PROGRESS" }];
});

describe("POST broadcast match — round lock first (G3 ii)", () => {
  test("the game's round is locked before the BroadcastGame row and the tournament row", async () => {
    const res = await post({ pairingId: "pr1", boardPairingId: null });

    expect(res.status).toBe(200);
    expect(calls).toEqual([
      '$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]',
      "broadcastGame.update",
      "tournament.update",
    ]);
  });

  test("round deleted while the match waited → the pre-check's 404, nothing written", async () => {
    lockRows = [];
    const res = await post({ pairingId: "pr1", boardPairingId: null });

    expect(res).toEqual({ status: 404, body: { error: "broadcastGameNotFound" } });
    expect(calls).toHaveLength(1);
  });
});
