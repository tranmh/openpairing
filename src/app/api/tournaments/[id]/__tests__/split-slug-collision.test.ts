/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * BUG-010 (Batch 15 carry-over note): POST /split calls
 * deriveSlug(source.publicSlug, groupName) once per group inside a loop.
 * deriveSlug's uniqueness component is Date.now().toString(36) — constant
 * within a millisecond — so two groups whose names slugify to the same label
 * ("U 10" vs "U-10", "A." vs "A!") produced IDENTICAL publicSlug values.
 * publicSlug is a `@unique` column and all children are created in one
 * $transaction, so the second create threw P2002 and the WHOLE split failed
 * with a 500 (crash class, rule 1).
 *
 * Fix: track slugs assigned within the request and re-derive with a numbered
 * label on collision. Non-colliding splits are byte-identical to before.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

const txMock = {
  tournament: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: `new-${data.publicSlug}`,
      ...data,
    })),
  },
  player: { create: vi.fn(async () => ({ id: "np" })) },
  tiebreakConfig: { createMany: vi.fn() },
  roundSchedule: { createMany: vi.fn() },
  reportLayout: { createMany: vi.fn() },
  prizeConfig: { createMany: vi.fn() },
};

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockAuth = vi.mocked(auth);
const mockUserFindUnique = vi.mocked(db.user.findUnique);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockTransaction = vi.mocked(db.$transaction);

type MockResponse = { status: number; body?: unknown };

function makePlayer(rank: number, group: string) {
  return {
    id: `p${rank}`,
    name: `Player ${rank}`,
    title: null,
    ratingNational: 1500 + rank,
    ratingInternational: 0,
    fideId: null,
    nationalId: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    clubNumber: null,
    kFactor: null,
    group,
    type: null,
    startingRank: rank,
    boardNumberPair: null,
    rankCorrection: null,
    pointsAdd: null,
    active: true,
  };
}

const SOURCE = {
  id: "t1",
  createdById: "owner-id",
  name: "Jugend Open",
  type: "SWISS",
  publicSlug: "jugend-open",
  // Two DISTINCT group strings that slugify to the same label "u-10":
  players: [makePlayer(1, "U 10"), makePlayer(2, "U 10"), makePlayer(3, "U-10"), makePlayer(4, "U-10")],
  tiebreakConfigs: [],
  categoryConfigs: [],
  roundSchedules: [],
  reportLayouts: [],
  prizeConfigs: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    user: { id: "owner-id", role: "ARBITER", email: "o@x", name: "O" },
  } as never);
  mockUserFindUnique.mockResolvedValue({
    id: "owner-id",
    role: "ARBITER",
    email: "o@x",
    name: "O",
  } as never);
  mockTournamentFindUnique.mockResolvedValue(SOURCE as never);
  mockTransaction.mockImplementation(async (arg: unknown) => {
    if (typeof arg === "function") return (arg as (tx: unknown) => unknown)(txMock);
    return arg;
  });
});

const idParams = Promise.resolve({ id: "t1" });

async function splitByGroup(): Promise<MockResponse> {
  const { POST } = await import("../split/route");
  return (await POST(
    {
      url: "http://localhost/api/tournaments/t1/split",
      json: () => Promise.resolve({ splitBy: "group" }),
    } as unknown as Request,
    { params: idParams },
  )) as MockResponse;
}

describe("POST /split — same-ms slug collisions between label-equivalent groups", () => {
  test("groups 'U 10' and 'U-10' in the same millisecond get DISTINCT publicSlugs", async () => {
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_750_000_000_000);
    try {
      const res = await splitByGroup();
      expect(res.status).toBe(201);

      const slugs = txMock.tournament.create.mock.calls.map(
        (c) => (c[0] as { data: { publicSlug: string } }).data.publicSlug,
      );
      expect(slugs).toHaveLength(2);
      expect(new Set(slugs).size).toBe(2); // P2002 in production when equal
      // Both stay derived from the source slug + label.
      for (const slug of slugs) {
        expect(slug).toMatch(/^jugend-open-u-10/);
      }
    } finally {
      nowSpy.mockRestore();
    }
  });

  test("near-80-char source slug (labels truncated away) still terminates with distinct <=80-char slugs", async () => {
    // deriveSlug truncates the label entirely for max-length source slugs, so
    // EVERY group derives the same base slug — the dedupe must suffix the
    // slug itself rather than re-derive with a new label (which would loop
    // forever).
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_750_000_000_000);
    try {
      mockTournamentFindUnique.mockResolvedValue({
        ...SOURCE,
        publicSlug: "x".repeat(80),
        players: [makePlayer(1, "A"), makePlayer(2, "B"), makePlayer(3, "C")],
      } as never);
      const res = await splitByGroup();
      expect(res.status).toBe(201);

      const slugs = txMock.tournament.create.mock.calls.map(
        (c) => (c[0] as { data: { publicSlug: string } }).data.publicSlug,
      );
      expect(slugs).toHaveLength(3);
      expect(new Set(slugs).size).toBe(3);
      for (const slug of slugs) {
        expect(slug.length).toBeLessThanOrEqual(80);
        expect(slug).toMatch(/^[a-z0-9-]+$/);
      }
    } finally {
      nowSpy.mockRestore();
    }
  });

  test("non-colliding labels keep the original deriveSlug output (no format change)", async () => {
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_750_000_000_000);
    try {
      mockTournamentFindUnique.mockResolvedValue({
        ...SOURCE,
        players: [makePlayer(1, "A"), makePlayer(2, "B")],
      } as never);
      const res = await splitByGroup();
      expect(res.status).toBe(201);

      const suffix = (1_750_000_000_000).toString(36);
      const slugs = txMock.tournament.create.mock.calls.map(
        (c) => (c[0] as { data: { publicSlug: string } }).data.publicSlug,
      );
      expect(slugs).toEqual([`jugend-open-a-${suffix}`, `jugend-open-b-${suffix}`]);
    } finally {
      nowSpy.mockRestore();
    }
  });
});
