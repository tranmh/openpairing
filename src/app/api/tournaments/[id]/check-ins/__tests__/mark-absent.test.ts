/**
 * POST /check-ins/mark-absent — withdraws every active player without a
 * check-in, only before a round was played. Afterwards it would withdraw
 * players who already have results: the explained MARK_ABSENT_AFTER_ROUND
 * block (409, class ii, workaround openPlayers;
 * docs/plans/arbiter-flexibility.md, Phase 4). Before: 400.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

const roundFindFirst = vi.fn();
const playerFindMany = vi.fn();
const playerUpdateMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    round: { findFirst: (...a: unknown[]) => roundFindFirst(...a) },
    player: {
      findMany: (...a: unknown[]) => playerFindMany(...a),
      updateMany: (...a: unknown[]) => playerUpdateMany(...a),
    },
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  roundFindFirst.mockResolvedValue(null);
  playerFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
  playerUpdateMany.mockResolvedValue({ count: 2 });
});

async function callMarkAbsent() {
  const { POST } = await import("../mark-absent/route");
  return POST({} as Request, { params: Promise.resolve({ id: "t1" }) }) as Promise<{ body: unknown; status: number }>;
}

describe("POST mark-absent", () => {
  test("before any played round: withdraws everyone not checked in, audited", async () => {
    const res = await callMarkAbsent();
    expect(res).toEqual({ status: 200, body: { markedInactive: 2 } });
    expect(playerUpdateMany).toHaveBeenCalledWith({ where: { id: { in: ["p1", "p2"] } }, data: { active: false } });
    expect(vi.mocked(logAudit)).toHaveBeenCalledWith(expect.objectContaining({ type: "CHECKIN_MARKED_ABSENT" }));
  });

  test("after a played round: 409 MARK_ABSENT_AFTER_ROUND, nobody withdrawn", async () => {
    roundFindFirst.mockResolvedValue({ id: "r1" });
    const res = await callMarkAbsent();
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: "cannotMarkAbsentAfterRounds",
      code: "MARK_ABSENT_AFTER_ROUND",
      block: {
        code: "MARK_ABSENT_AFTER_ROUND",
        reason: "reason.MARK_ABSENT_AFTER_ROUND",
        consequence: null,
        overridable: false,
        ack: null,
        workarounds: [
          { id: "openPlayers", kind: "link", label: "workaround.openPlayers", href: "/tournaments/t1/players" },
        ],
      },
    });
    expect(roundFindFirst).toHaveBeenCalledWith({
      where: { tournamentId: "t1", status: "COMPLETED" },
      select: { id: true },
    });
    expect(playerUpdateMany).not.toHaveBeenCalled();
    expect(vi.mocked(logAudit)).not.toHaveBeenCalled();
  });
});
