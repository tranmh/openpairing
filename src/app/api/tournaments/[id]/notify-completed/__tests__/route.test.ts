/**
 * POST /api/tournaments/[id]/notify-completed — the arbiter's "send reports
 * now" (docs/plans/player-journey-bundle.md, C1): the same mail and the same
 * once-per-email record as the daily cron, refused before the tournament is
 * COMPLETED, unpublished or a test copy, audited as
 * TOURNAMENT_COMPLETED_MAIL_SENT (non-public) with the counts.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());

const { requireTournamentAccess, findUnique, notify } = vi.hoisted(() => ({
  requireTournamentAccess: vi.fn(),
  findUnique: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess }));
vi.mock("@/lib/db", () => ({ db: { tournament: { findUnique } } }));
vi.mock("@/lib/notify/tournament-completed", () => ({ notifyTournamentCompleted: notify }));

import { logAudit } from "@/lib/audit";
import { POST } from "../route";

type Res = { status: number; body: Record<string, unknown> };
const call = () =>
  POST({ json: () => Promise.reject(new Error("no body expected")) } as unknown as Request, {
    params: Promise.resolve({ id: "t1" }),
  }) as unknown as Promise<Res>;

const session = { user: { id: "u1", role: "ARBITER" } };

beforeEach(() => {
  vi.clearAllMocks();
  requireTournamentAccess.mockResolvedValue({ permission: "OWNER", session });
  findUnique.mockResolvedValue({ status: "COMPLETED", isTestCopy: false, visibility: "PUBLISHED" });
  notify.mockResolvedValue({ sent: 3, skipped: 1, failed: 0 });
});

describe("POST /notify-completed", () => {
  it("the mutation guard answers first (read-only arbiters, players, strangers)", async () => {
    requireTournamentAccess.mockResolvedValue({ error: { status: 403, body: { error: "forbidden" } } });
    const res = await call();
    expect(res).toEqual({ status: 403, body: { error: "forbidden" } });
    expect(requireTournamentAccess).toHaveBeenCalledWith("t1");
    expect(notify).not.toHaveBeenCalled();
  });

  it("a tournament not yet COMPLETED → 409 TOURNAMENT_NOT_COMPLETED, nothing sent", async () => {
    findUnique.mockResolvedValue({ status: "IN_PROGRESS", isTestCopy: false, visibility: "PUBLISHED" });
    const res = await call();
    expect(res).toEqual({
      status: 409,
      body: { error: "tournamentApi.notifyCompletedNotFinished", code: "TOURNAMENT_NOT_COMPLETED" },
    });
    expect(notify).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("a test copy → 409 TEST_COPY_NO_MAIL, nothing sent", async () => {
    findUnique.mockResolvedValue({ status: "COMPLETED", isTestCopy: true, visibility: "DRAFT" });
    const res = await call();
    expect(res).toEqual({
      status: 409,
      body: { error: "tournamentApi.notifyCompletedTestCopy", code: "TEST_COPY_NO_MAIL" },
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it("an unpublished (DRAFT) tournament → 409 TOURNAMENT_NOT_PUBLISHED, nothing sent", async () => {
    findUnique.mockResolvedValue({ status: "COMPLETED", isTestCopy: false, visibility: "DRAFT" });
    const res = await call();
    expect(res).toEqual({
      status: 409,
      body: { error: "tournamentApi.notifyCompletedNotPublished", code: "TOURNAMENT_NOT_PUBLISHED" },
    });
    expect(findUnique.mock.calls[0][0].select).toMatchObject({ visibility: true });
    expect(notify).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("a missing tournament → 404", async () => {
    findUnique.mockResolvedValue(null);
    expect((await call()).status).toBe(404);
  });

  it("sends through the notifier and answers { sent, skipped, failed }, audited", async () => {
    const res = await call();
    expect(notify).toHaveBeenCalledWith("t1");
    expect(res).toEqual({ status: 200, body: { sent: 3, skipped: 1, failed: 0 } });
    expect(logAudit).toHaveBeenCalledWith({
      tournamentId: "t1",
      actor: { kind: "USER", id: "u1" },
      type: "TOURNAMENT_COMPLETED_MAIL_SENT",
      entity: { type: "tournament", id: "t1" },
      meta: { sent: 3, skipped: 1, failed: 0 },
    });
  });
});
