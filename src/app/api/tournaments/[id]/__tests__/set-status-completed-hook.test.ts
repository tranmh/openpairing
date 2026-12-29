import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The manual setStatus (PUT { action: "setStatus" }): marking a tournament
 * COMPLETED by hand fires the completion hook (badges, D2) after the write;
 * reopening, or a status that does not change, does not.
 */
vi.mock("next/server", () => ({
  NextResponse: { json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })) },
}));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
const { findUnique, update, fire } = vi.hoisted(() => ({ findUnique: vi.fn(), update: vi.fn(), fire: vi.fn() }));
// COMPLETED needs a played round (playedRoundWhere): one is played here.
vi.mock("@/lib/db", () => ({ db: { tournament: { findUnique, update }, round: { count: vi.fn(async () => 1) } } }));
vi.mock("@/lib/tournament-completed-hooks", () => ({ fireTournamentCompleted: fire }));

import { setStatus } from "../_actions/set-status";

const ctx = (status: string) =>
  ({
    id: "t1",
    body: { action: "setStatus", status },
    authResult: { session: { user: { id: "u1" } } },
    tc: (k: string) => k,
  }) as never;

beforeEach(() => vi.clearAllMocks());

describe("setStatus — the completion hook", () => {
  it("IN_PROGRESS → COMPLETED fires it after the update", async () => {
    findUnique.mockResolvedValue({ status: "IN_PROGRESS" });
    await setStatus(ctx("COMPLETED"));
    expect(update).toHaveBeenCalled();
    expect(fire).toHaveBeenCalledWith("t1");
    expect(fire.mock.invocationCallOrder[0]).toBeGreaterThan(update.mock.invocationCallOrder[0]);
  });

  it("already COMPLETED, or reopening: nothing fires", async () => {
    findUnique.mockResolvedValue({ status: "COMPLETED" });
    await setStatus(ctx("COMPLETED"));
    await setStatus(ctx("IN_PROGRESS"));
    expect(fire).not.toHaveBeenCalled();
  });

  it("stamps completedAt on COMPLETED and clears it on a reopen, in the status write", async () => {
    findUnique.mockResolvedValue({ status: "IN_PROGRESS" });
    await setStatus(ctx("COMPLETED"));
    expect(update).toHaveBeenLastCalledWith({ where: { id: "t1" }, data: { status: "COMPLETED", completedAt: expect.any(Date) } });
    findUnique.mockResolvedValue({ status: "COMPLETED" });
    await setStatus(ctx("IN_PROGRESS"));
    expect(update).toHaveBeenLastCalledWith({ where: { id: "t1" }, data: { status: "IN_PROGRESS", completedAt: null } });
  });
});
