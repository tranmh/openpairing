/**
 * Behavioral pins for /tiebreaks beyond the revalidate suite: GET uses the
 * READ-tier guard and returns priority-ordered configs; PUT is replace-all
 * (deleteMany + createMany in one tx) with a before/after audit; an empty
 * list clears the config without a createMany.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => {}),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));

const configFindMany = vi.fn();
const transaction = vi.fn();
const txFindMany = vi.fn();
const txDeleteMany = vi.fn();
const txCreateMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tiebreakConfig: { findMany: (...a: unknown[]) => configFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import {
  requireTournamentAccess,
  requireTournamentReadAccess,
} from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { GET, PUT } from "../route";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockReadAuth = vi.mocked(requireTournamentReadAccess);
const mockAudit = vi.mocked(logAudit);

const ctx = { params: Promise.resolve({ id: "t1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockReadAuth.mockResolvedValue({
    permission: "READ_ONLY",
    session: { user: { id: "u2" } },
  } as never);
  configFindMany.mockResolvedValue([
    { id: "c1", tiebreakType: "BUCHHOLZ", priority: 1, parameters: null },
  ]);
  txFindMany.mockResolvedValue([
    { tiebreakType: "SONNEBORN_BERGER", priority: 1, parameters: null },
  ]);
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      tiebreakConfig: {
        findMany: txFindMany,
        deleteMany: txDeleteMany,
        createMany: txCreateMany,
      },
    })
  );
});

function putReq(body: unknown) {
  return new Request("http://x/api/tournaments/t1/tiebreaks", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("GET tiebreaks", () => {
  test("read-tier guard + priority-ordered select", async () => {
    const res = (await GET(new Request("http://x"), ctx)) as { status: number; body?: unknown };
    // Route returns NextResponse (unmocked next/server) — normalize.
    const real = res as unknown as Response;
    expect(real.status).toBe(200);
    expect(await real.json()).toEqual([
      { id: "c1", tiebreakType: "BUCHHOLZ", priority: 1, parameters: null },
    ]);
    expect(mockReadAuth).toHaveBeenCalledWith("t1");
    expect(mockAuth).not.toHaveBeenCalled();
    expect(configFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: "t1" },
        orderBy: { priority: "asc" },
      })
    );
  });
});

describe("PUT tiebreaks — replace-all semantics", () => {
  test("deletes every existing config, recreates from the payload, audits before/after", async () => {
    const res = (await PUT(
      putReq({ tiebreaks: [{ type: "BUCHHOLZ", priority: 1 }] }),
      ctx
    )) as unknown as Response;
    expect(res.status).toBe(200);
    expect(txDeleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
    expect(txCreateMany).toHaveBeenCalledWith({
      data: [
        {
          tournamentId: "t1",
          tiebreakType: "BUCHHOLZ",
          priority: 1,
          parameters: undefined,
        },
      ],
    });
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "TIEBREAK_CONFIG_UPDATED",
        before: {
          tiebreaks: [{ tiebreakType: "SONNEBORN_BERGER", priority: 1, parameters: null }],
        },
        after: { tiebreaks: [{ type: "BUCHHOLZ", priority: 1 }] },
      }),
      expect.anything()
    );
  });

  test("an empty tiebreaks list clears the config without a createMany", async () => {
    const res = (await PUT(putReq({ tiebreaks: [] }), ctx)) as unknown as Response;
    expect(res.status).toBe(200);
    expect(txDeleteMany).toHaveBeenCalled();
    expect(txCreateMany).not.toHaveBeenCalled();
  });

  test("Zod failure → 400 { error, details } and the transaction never runs", async () => {
    const res = (await PUT(
      putReq({ tiebreaks: [{ type: "NOT_A_TIEBREAK", priority: 1 }] }),
      ctx
    )) as unknown as Response;
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("validationFailed");
    expect(Array.isArray(body.details)).toBe(true);
    expect(transaction).not.toHaveBeenCalled();
  });
});
