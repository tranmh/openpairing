import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Bug 2: Tiebreak config saves but the UI reloads stale data.
 *
 * Cause: The PUT handler at /api/tournaments/[id]/tiebreaks writes to the DB,
 * but never invalidates the Next.js server cache. The tournament edit page
 * (a Server Component) keeps serving the previous initialConfig until the
 * cache expires, so a fresh reload feels like the save was lost.
 *
 * Fix: call `revalidatePath` from `next/cache` for the affected pages after
 * the transaction commits successfully.
 *
 * This file has two layers:
 *   1. A source-level guard so the wiring can't be silently removed in a
 *      refactor (mirrors the audit-instrumentation tests).
 *   2. A behavioural test that invokes the PUT handler against fully mocked
 *      auth/db/audit boundaries and asserts revalidatePath is called.
 */

// --- Mocks for the behavioural test -----------------------------------------
const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
  revalidateTag: vi.fn(),
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T): T => fn,
}));

const mockFindMany = vi.fn();
const mockDeleteMany = vi.fn();
const mockCreateMany = vi.fn();
const mockTransaction = vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
  // Pass-through transaction: hand the same mock methods through `tx`.
  return cb({
    tiebreakConfig: {
      findMany: mockFindMany,
      deleteMany: mockDeleteMany,
      createMany: mockCreateMany,
    },
  });
});

vi.mock("@/lib/db", () => ({
  db: {
    tiebreakConfig: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      deleteMany: (...a: unknown[]) => mockDeleteMany(...a),
      createMany: (...a: unknown[]) => mockCreateMany(...a),
    },
    $transaction: (cb: (tx: unknown) => Promise<unknown>) =>
      mockTransaction(cb),
  },
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(async () => ({
    session: { user: { id: "user-1", email: "a@b.c" } },
    user: { id: "user-1", role: "ARBITER" },
  })),
  requireTournamentAccess: vi.fn(async () => ({
    session: { user: { id: "user-1", email: "a@b.c" } },
    tournament: { id: "tour-1", createdById: "user-1" },
    permission: "OWNER" as const,
  })),
  requireConfigPermission: vi.fn(async () => null),
  canManageTournaments: vi.fn(() => true),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  userActor: vi.fn(() => ({ id: "user-1", email: "a@b.c" })),
}));

// IMPORTANT: import the route AFTER the mocks above.
import { PUT } from "../route";

function makeRequest(body: unknown): Request {
  return new Request("http://localhost/api/tournaments/tour-1/tiebreaks", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const params = Promise.resolve({ id: "tour-1" });

beforeEach(() => {
  revalidatePathMock.mockClear();
  mockFindMany.mockReset();
  mockDeleteMany.mockReset();
  mockCreateMany.mockReset();
  // The route does two findMany calls: one inside the tx for `before`,
  // one after the tx for the response body.
  mockFindMany.mockResolvedValue([]);
  mockDeleteMany.mockResolvedValue({ count: 0 });
  mockCreateMany.mockResolvedValue({ count: 2 });
});

describe("PUT /api/tournaments/[id]/tiebreaks — cache revalidation (Bug 2)", () => {
  it("calls revalidatePath after a successful save", async () => {
    const res = await PUT(
      makeRequest({
        tiebreaks: [
          { type: "POINTS", priority: 1 },
          { type: "BUCHHOLZ", priority: 2, parameters: { cutBest: 0, cutWorst: 0 } },
        ],
      }),
      { params },
    );

    expect(res?.status).toBe(200);
    expect(revalidatePathMock).toHaveBeenCalled();
    // The edit page is the one that demonstrably renders stale config, so it
    // MUST be in the revalidated set.
    const allCalls = revalidatePathMock.mock.calls.map((c) => c[0] as string);
    expect(allCalls).toEqual(
      expect.arrayContaining(["/tournaments/tour-1/edit"]),
    );
  });

  it("does NOT revalidate when the payload fails validation", async () => {
    const res = await PUT(
      makeRequest({ tiebreaks: [{ type: "POINTS" /* missing priority */ }] }),
      { params },
    );
    expect(res?.status).toBe(400);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});

describe("PUT /api/tournaments/[id]/tiebreaks — source-level wiring guard", () => {
  // If the import/call is silently dropped in a future refactor, this
  // regresses Bug 2 invisibly. Mirror the audit-instrumentation guards.
  const source = readFileSync(join(__dirname, "..", "route.ts"), "utf-8");

  it("imports revalidatePath from next/cache", () => {
    expect(source).toMatch(/from\s+["']next\/cache["']/);
    expect(source).toContain("revalidatePath");
  });

  it("revalidates the dashboard edit page after save", () => {
    expect(source).toMatch(/revalidatePath\([^)]*\/tournaments\/\$\{id\}\/edit/);
  });
});
