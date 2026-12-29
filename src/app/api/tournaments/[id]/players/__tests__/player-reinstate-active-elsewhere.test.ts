/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * PATCH …/players/[playerId] `{ active: true }` on a row a move withdrew
 * while the person is active in another tournament of the event
 * (docs/plans/arbiter-flexibility.md, Phase 4 — final review): the explained,
 * acknowledgeable PLAYER_ACTIVE_ELSEWHERE block (class i) naming the other
 * tournament, with the way out "move them back from there". Accepting backs
 * up first and writes BLOCK_OVERRIDDEN; the check is repeated under the
 * player's row lock (a move committed meanwhile).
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
  getTranslations: vi.fn(async (ns: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue("b") }));
vi.mock("@/lib/event/active-elsewhere", async (orig) => ({
  ...(await orig<typeof import("@/lib/event/active-elsewhere")>()),
  loadActiveElsewhere: vi.fn(),
}));
// The open-round notice of a reinstatement (FINDING-13) has its own test.
vi.mock("@/lib/late-entry/reinstated", () => ({ loadReinstatedNotice: vi.fn(async () => null) }));
vi.mock("@/lib/db", () => ({
  db: {
    player: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { loadActiveElsewhere } from "@/lib/event/active-elsewhere";

const ELSEWHERE = { playerId: "p1", name: "Anna", otherPlayerId: "b1", tournamentId: "tB", tournamentName: "Open B" };
const found = (entries: (typeof ELSEWHERE)[]) => new Map(entries.map((e) => [e.playerId, e]));

const calls: string[] = [];
const tx = {
  $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
    // The Player row lock first; a reinstatement takes the Tournament row last.
    if (strings.join("?").includes('FROM "Tournament"')) {
      calls.push("lockTournament");
      return [{ type: "SWISS" }];
    }
    calls.push("lockPlayer");
    return [];
  }),
  player: {
    findUnique: vi.fn(async () => ({ active: false, group: null, subgroupId: null, name: "Anna" })),
    update: vi.fn(async () => {
      calls.push("player.update");
      return { id: "p1", active: true };
    }),
  },
};

type Res = { status: number; body: Record<string, unknown> & { block?: Record<string, unknown> } };
async function patch(body: Record<string, unknown>): Promise<Res> {
  const { PATCH } = await import("../[playerId]/route");
  return (await PATCH({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "tA", playerId: "p1" }),
  })) as unknown as Res;
}

const auditTypes = () => vi.mocked(logAudit).mock.calls.map((c) => (c[0] as { type: string }).type);

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  vi.mocked(db.player.findUnique).mockResolvedValue({ active: false } as never);
  vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
  vi.mocked(loadActiveElsewhere).mockReset().mockResolvedValue(found([ELSEWHERE]));
});

describe("reinstating a player who is active in another tournament of the event", () => {
  test("not accepted: the explained block names the other tournament; nothing written, no backup", async () => {
    const res = await patch({ active: true });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("PLAYER_ACTIVE_ELSEWHERE");
    expect(res.body.block).toMatchObject({
      code: "PLAYER_ACTIVE_ELSEWHERE",
      overridable: true,
      ack: "PLAYER_ACTIVE_ELSEWHERE",
      workarounds: [{ id: "moveBackInstead", kind: "link", href: "/tournaments/tB/players" }],
    });
    expect(vi.mocked(loadActiveElsewhere).mock.calls[0][1]).toBe("tA");
    expect(vi.mocked(loadActiveElsewhere).mock.calls[0][2]).toEqual({ playerIds: ["p1"] });
    expect(tx.player.update).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  test("accepted: backup first, reinstated under the row lock, PLAYER_REINSTATED + BLOCK_OVERRIDDEN", async () => {
    const res = await patch({ active: true, acknowledge: ["PLAYER_ACTIVE_ELSEWHERE"] });
    expect(res.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledWith("tA", "BLOCK_OVERRIDE");
    expect(calls).toEqual(["lockPlayer", "player.update", "lockTournament"]);
    expect(auditTypes()).toEqual(["PLAYER_REINSTATED", "BLOCK_OVERRIDDEN"]);
    const override = vi.mocked(logAudit).mock.calls[1][0] as { meta: Record<string, unknown> };
    expect(override.meta).toMatchObject({ block: "PLAYER_ACTIVE_ELSEWHERE", playerIds: ["p1"], tournamentIds: ["tB"] });
  });

  test("a move committed while the reinstate waited for the row: the re-check under the lock refuses (rolled back)", async () => {
    // The pre-check saw nobody elsewhere; under the row lock the move is committed.
    vi.mocked(loadActiveElsewhere).mockResolvedValueOnce(new Map()).mockResolvedValueOnce(found([ELSEWHERE]));
    const res = await patch({ active: true });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code: "PLAYER_ACTIVE_ELSEWHERE" });
    expect(vi.mocked(loadActiveElsewhere).mock.calls[1][0]).toBe(tx);
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("nobody elsewhere: reinstated as before, no backup, no override entry", async () => {
    vi.mocked(loadActiveElsewhere).mockResolvedValue(new Map());
    const res = await patch({ active: true });
    expect(res.status).toBe(200);
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(auditTypes()).toEqual(["PLAYER_REINSTATED"]);
  });

  test("an active row (no reinstatement) and a withdrawal are not judged", async () => {
    vi.mocked(db.player.findUnique).mockResolvedValue({ active: true } as never);
    tx.player.findUnique.mockResolvedValueOnce({ active: true, group: null, subgroupId: null, name: "Anna" });
    expect((await patch({ active: true })).status).toBe(200);
    tx.player.findUnique.mockResolvedValueOnce({ active: true, group: null, subgroupId: null, name: "Anna" });
    expect((await patch({ active: false })).status).toBe(200);
    expect(loadActiveElsewhere).not.toHaveBeenCalled();
  });
});
