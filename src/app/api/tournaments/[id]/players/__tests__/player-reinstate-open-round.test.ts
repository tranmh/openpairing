/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * PATCH …/players/[playerId] `{ active: true }` while a Swiss round is paired
 * (Altbach FINDING-13): the round was paired without the player. The
 * reinstatement goes through, and its answer carries the explained notice
 * REINSTATED_OPEN_ROUND (way out: the pairings), as an add of a late entrant
 * carries LATE_ENTRY_OPEN_ROUND. A withdrawal, or a PATCH that changes no
 * active flag, answers without a notice.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string, params?: Record<string, unknown>) =>
    `${ns}.${key}${params ? JSON.stringify(params) : ""}`),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue("b") }));
vi.mock("@/lib/event/active-elsewhere", async (orig) => ({
  ...(await orig<typeof import("@/lib/event/active-elsewhere")>()),
  loadActiveElsewhere: vi.fn(async () => new Map()),
}));
vi.mock("@/lib/late-entry/reinstated", async (orig) => ({
  ...(await orig<typeof import("@/lib/late-entry/reinstated")>()),
  loadReinstatedNotice: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    player: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { db } from "@/lib/db";
import { loadReinstatedNotice } from "@/lib/late-entry/reinstated";

let activeBefore = false;
const tx = {
  $queryRaw: vi.fn(async () => []),
  player: {
    findUnique: vi.fn(async () => ({ active: activeBefore, group: null, subgroupId: null, name: "Anna" })),
    update: vi.fn(async (args: { data: { active?: boolean } }) => ({ id: "p1", active: args.data.active ?? activeBefore })),
  },
};

type Res = { status: number; body: Record<string, unknown> & { notice?: Record<string, unknown> | null } };
async function patch(body: Record<string, unknown>): Promise<Res> {
  const { PATCH } = await import("../[playerId]/route");
  return (await PATCH({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1", playerId: "p1" }),
  })) as unknown as Res;
}

beforeEach(() => {
  vi.clearAllMocks();
  activeBefore = false;
  vi.mocked(db.player.findUnique).mockImplementation((async () => ({ active: activeBefore })) as never);
  vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
  vi.mocked(loadReinstatedNotice).mockResolvedValue({
    code: "REINSTATED_OPEN_ROUND",
    params: { round: 3 },
    workarounds: ["openPairings"],
  });
});

describe("reinstating a player while a Swiss round is paired (FINDING-13)", () => {
  test("200 with the explained notice: the round, not a refusal, the way out", async () => {
    const res = await patch({ active: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: "p1", active: true });
    expect(loadReinstatedNotice).toHaveBeenCalledWith("t1", "p1");
    expect(res.body.notice).toMatchObject({
      code: "REINSTATED_OPEN_ROUND",
      overridable: false,
      reason: 'blocks.reason.REINSTATED_OPEN_ROUND{"round":3}',
    });
    expect((res.body.notice as { workarounds: { id: string }[] }).workarounds.map((w) => w.id)).toEqual(["openPairings"]);
  });

  test("no round paired without them: notice null", async () => {
    vi.mocked(loadReinstatedNotice).mockResolvedValue(null);
    const res = await patch({ active: true });
    expect(res.status).toBe(200);
    expect(res.body.notice).toBeNull();
  });

  test("a withdrawal, or a player already active: no notice read", async () => {
    activeBefore = true;
    const again = await patch({ active: true });
    expect(again.status).toBe(200);
    expect(again.body).not.toHaveProperty("notice");
    const withdraw = await patch({ active: false });
    expect(withdraw.status).toBe(200);
    expect(withdraw.body).not.toHaveProperty("notice");
    expect(loadReinstatedNotice).not.toHaveBeenCalled();
  });
});
