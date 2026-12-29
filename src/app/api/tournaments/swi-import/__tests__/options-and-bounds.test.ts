import { describe, test, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * POST /api/tournaments/swi-import — options validation, the exact size-cap
 * boundary, and the default tiebreak seeding the happy-path suite does not
 * assert. Mirrors src/app/api/tournaments/trf-import/__tests__/options-and-bounds.test.ts.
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
import { SWI_MAX_FILE_BYTES } from "@/lib/validations/swi-import";
import { POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockTransaction = vi.mocked(db.$transaction);

const FIXTURES = join(__dirname, "../../../../../lib/parsers/__tests__/fixtures");

function buildRequest(
  file: { name: string; content: string },
  opts: Record<string, string> = {},
): Request {
  const fd = new FormData();
  fd.set("file", new Blob([file.content], { type: "application/xml" }), file.name);
  for (const [k, v] of Object.entries(opts)) fd.set(k, v);
  return new Request("http://localhost/api/tournaments/swi-import", {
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
      buildRequest({ name: "t.swi", content: "<tournament name=\"T\"/>" }, { typeOverride: "BLITZ_LADDER" }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("invalidOptions");
    expect(body.details).toBeDefined();
  });

  test("invalid options → details is the Zod issues array", async () => {
    const res = await POST(
      buildRequest({ name: "t.swi", content: "<tournament name=\"T\"/>" }, { typeOverride: "BLITZ_LADDER" }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(Array.isArray(body.details)).toBe(true);
  });

  test("valid typeOverride values pass the options gate (fail later on XML content, not options)", async () => {
    const res = await POST(
      buildRequest({ name: "t.swi", content: "not xml at all <<<" }, { typeOverride: "ROUND_ROBIN" }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).not.toContain("invalidOptions");
    expect(body.error).toContain("invalidSwiFile");
  });
});

describe("size cap boundary", () => {
  test("file of EXACTLY SWI_MAX_FILE_BYTES is not rejected as too large (strict >)", async () => {
    const content = "x".repeat(SWI_MAX_FILE_BYTES);
    const res = await POST(buildRequest({ name: "exact.swi", content }));
    // Proceeds past the cap into parsing (which rejects the junk content) —
    // the point is the status is a parse 400, not the 413.
    expect(res.status).not.toBe(413);
    expect(res.status).toBe(400);
  });

  test("one byte over the cap → 413", async () => {
    const content = "x".repeat(SWI_MAX_FILE_BYTES + 1);
    const res = await POST(buildRequest({ name: "over.swi", content }));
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

    const swiXml = readFileSync(join(FIXTURES, "real/portal64godwz/tournament.swi"), "utf-8");
    const res = await POST(buildRequest({ name: "tournament.swi", content: swiXml }));
    expect(res.status).toBe(201);

    expect(tiebreakCreateMany).toHaveBeenCalledWith({
      data: [
        { tournamentId: "t1", tiebreakType: "POINTS", priority: 1 },
        { tournamentId: "t1", tiebreakType: "BUCHHOLZ", priority: 2 },
        { tournamentId: "t1", tiebreakType: "SONNEBORN_BERGER", priority: 3 },
      ],
    });

    // The single played round with a decisive result infers COMPLETED, never
    // a hardcoded SETUP.
    const created = tournamentCreate.mock.calls[0]![0].data as { status: string };
    expect(["SETUP", "IN_PROGRESS", "COMPLETED"]).toContain(created.status);
    expect(created.status).toBe("COMPLETED");
  });
});
