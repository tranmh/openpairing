import { describe, test, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * POST /api/tournaments/trf-import — options validation, the exact size-cap
 * boundary, and the default tiebreak seeding the happy-path suite does not
 * assert. (The RISK-019/RISK-020 result-code deviations live in
 * src/lib/trf/result-mapping and are already it.fails-documented there; this
 * route inherits them through trfToTournamentInput.)
 */

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));
vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn(),
  },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { TRF_MAX_FILE_BYTES } from "@/lib/validations/trf-import";
import { POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockTransaction = vi.mocked(db.$transaction);

const FIXTURES = join(__dirname, "../../../../../lib/trf/__tests__/fixtures");

function buildRequest(
  file: { name: string; content: string },
  opts: Record<string, string> = {},
): Request {
  const fd = new FormData();
  fd.set("file", new Blob([file.content], { type: "text/plain" }), file.name);
  for (const [k, v] of Object.entries(opts)) fd.set(k, v);
  return new Request("http://localhost/api/tournaments/trf-import", {
    method: "POST",
    body: fd,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role: "ARBITER", email: "a@b", name: "A" } as never,
  });
});

describe("options validation", () => {
  test("junk typeOverride → 400 invalidOptions with details (checked BEFORE parsing the file)", async () => {
    const res = await POST(
      buildRequest({ name: "t.trf", content: "012 Test\n" }, { typeOverride: "BLITZ_LADDER" }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("invalidOptions");
    expect(body.details).toBeDefined();
  });

  test("invalid options → details is the Zod issues array", async () => {
    const res = await POST(
      buildRequest({ name: "t.trf", content: "012 Test\n" }, { typeOverride: "BLITZ_LADDER" }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(Array.isArray(body.details)).toBe(true);
  });

  test("valid typeOverride values pass the options gate (fail later on TRF content, not options)", async () => {
    const res = await POST(
      buildRequest({ name: "t.trf", content: "garbage\n" }, { typeOverride: "ROUND_ROBIN" }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).not.toContain("invalidOptions");
  });
});

describe("size cap boundary", () => {
  test("file of EXACTLY TRF_MAX_FILE_BYTES is not rejected as too large (strict >)", async () => {
    const content = "x".repeat(TRF_MAX_FILE_BYTES);
    const res = await POST(buildRequest({ name: "exact.trf", content }));
    // Proceeds past the cap into parsing (which rejects the junk content) —
    // the point is the status is a parse 400, not the 413.
    expect(res.status).not.toBe(413);
    expect(res.status).toBe(400);
  });

  test("one byte over the cap → 413", async () => {
    const content = "x".repeat(TRF_MAX_FILE_BYTES + 1);
    const res = await POST(buildRequest({ name: "over.trf", content }));
    expect(res.status).toBe(413);
  });
});

describe("import wiring", () => {
  test("seeds the default individual tiebreak triple and persists the inferred status", async () => {
    const tiebreakCreateMany = vi.fn(async () => ({ count: 3 }));
    const tournamentCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "t1",
      publicSlug: "imported",
      ...data,
    }));
    mockTransaction.mockImplementation((async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        tournament: { create: tournamentCreate },
        player: {
          create: vi.fn(async ({ data }: { data: { startingRank: number } }) => ({
            id: `p${data.startingRank}`,
          })),
        },
        round: {
          create: vi.fn(async ({ data }: { data: { roundNumber: number } }) => ({
            id: `r${data.roundNumber}`,
          })),
        },
        pairing: { create: vi.fn(async () => ({ id: "pair" })) },
        tiebreakConfig: { createMany: tiebreakCreateMany },
      })) as never);

    const trfText = readFileSync(join(FIXTURES, "real/echecs-trf/dutch_2025_C5.trf"), "utf-8");
    const res = await POST(buildRequest({ name: "dutch.trf", content: trfText }));
    expect(res.status).toBe(201);

    expect(tiebreakCreateMany).toHaveBeenCalledWith({
      data: [
        { tournamentId: "t1", tiebreakType: "POINTS", priority: 1 },
        { tournamentId: "t1", tiebreakType: "BUCHHOLZ", priority: 2 },
        { tournamentId: "t1", tiebreakType: "SONNEBORN_BERGER", priority: 3 },
      ],
    });

    // The create must carry the transform's inferred status (reconciled again
    // post-commit by syncTournamentStatus), never a hardcoded SETUP.
    const created = tournamentCreate.mock.calls[0]![0].data as { status: string };
    expect(["SETUP", "IN_PROGRESS", "COMPLETED"]).toContain(created.status);
    expect(created.status).not.toBe("SETUP");
  });
});
