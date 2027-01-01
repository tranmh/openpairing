/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/public/events/[slug] (also behind the MCP tool get_public_event)
 * must not return DRAFT tournaments — they 404 on every public URL. The db
 * fake applies the nested `tournaments.where` like Prisma would.
 */

type Row = Record<string, unknown>;
let tournaments: Row[];

const mockFindFirst = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    event: { findFirst: (...a: unknown[]) => mockFindFirst(...a) } },
}));

import { GET } from "../route";
import { LISTED_TOURNAMENT_WHERE } from "@/lib/main-tournament/where";

const trn = (id: string, name: string, visibility: string, players: number): Row => ({
  id,
  name,
  visibility,
  isTestCopy: false,
  type: "SWISS",
  status: "SETUP",
  publicSlug: id,
  dateFrom: null,
  dateTo: null,
  registrationOpen: false,
  timeControlType: "STANDARD",
  _count: { players },
});

beforeEach(() => {
  vi.clearAllMocks();
  tournaments = [
    trn("pub", "Published Open", "PUBLISHED", 12),
    trn("draft", "Secret Draft Cup", "DRAFT", 30),
  ];
  mockFindFirst.mockImplementation(
    async (args: { select: { tournaments: { where?: Record<string, unknown> } } }) => {
      const where = args.select.tournaments.where;
      return {
        id: "ev1",
        name: "Summer Series",
        publicSlug: "summer",
        tournaments: tournaments.filter(
          (t) => !where || Object.entries(where).every(([k, v]) => (k === "followUpOf" || t[k] === v)),
        ),
      };
    },
  );
});

async function get(slug = "summer") {
  const res = await GET(new Request(`http://x/api/public/events/${slug}`), {
    params: Promise.resolve({ slug }),
  });
  return { status: res.status, body: await res.json() };
}

describe("GET /api/public/events/[slug] — DRAFT tournaments", () => {
  it("returns only the non-DRAFT tournament", async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.tournaments.map((t: { id: string }) => t.id)).toEqual(["pub"]);
    expect(JSON.stringify(body)).not.toContain("Secret Draft Cup");
  });

  it("uses the shared public visibility rule", async () => {
    await get();
    expect(mockFindFirst.mock.calls[0][0].select.tournaments.where).toEqual(
      LISTED_TOURNAMENT_WHERE,
    );
  });

  it("an all-DRAFT event returns 200 with an empty tournament list", async () => {
    tournaments = [trn("d1", "Hidden One", "DRAFT", 3)];
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.tournaments).toEqual([]);
    expect(JSON.stringify(body)).not.toContain("Hidden One");
  });
});
