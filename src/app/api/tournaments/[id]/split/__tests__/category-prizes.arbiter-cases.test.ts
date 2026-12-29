/**
 * Arbiter cases: a split keeps the categories (with their category prizes,
 * D6.3) that still make sense in each part, and the players' school grade
 * that a GRADE category reads.
 */
import { describe, test, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), userActor: vi.fn(() => ({ type: "user", id: "u1" })) }));
vi.mock("@/lib/slug", () => ({ deriveSlug: vi.fn(() => null) }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/db", () => ({ db: { tournament: { findUnique: vi.fn() }, $transaction: vi.fn() } }));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { POST } from "../route";

let nextId = 0;
const tournamentCreate = vi.fn(async ({ data }: { data: { name: string } }) => ({ id: `t${++nextId}`, name: data.name }));
const playerCreate = vi.fn(async () => ({}));
const categoryCreateMany = vi.fn(async () => ({}));
const prizeCreateMany = vi.fn(async () => ({}));

function p(id: string, over: Partial<{ birthYear: number; sex: string; rating: number; group: string; grade: string }>) {
  return {
    id,
    name: id,
    title: null,
    ratingNational: over.rating ?? 1500,
    ratingInternational: 0,
    fideId: null,
    nationalId: null,
    birthDate: over.birthYear ? new Date(Date.UTC(over.birthYear, 0, 1)) : null,
    klassenstufe: over.grade ?? null,
    federation: null,
    sex: over.sex ?? null,
    club: null,
    clubNumber: null,
    kFactor: null,
    group: over.group ?? null,
    type: null,
    startingRank: 1,
    boardNumberPair: null,
    rankCorrection: null,
    pointsAdd: 0,
    publicRemark: null,
    staffRemark: null,
    active: true,
  };
}

const cat = (name: string, type: string, maxValue: number, extra: Record<string, unknown> = {}) => ({
  id: `c-${name}`,
  tournamentId: "src",
  type,
  name,
  maxValue,
  minValue: null,
  genderFilter: null,
  priority: 0,
  prizeAmounts: [] as number[],
  ...extra,
});

const U10 = cat("U10", "AGE", 2017, { priority: 1, prizeAmounts: [50, 30] });
const WOMEN = cat("Women", "RATING", 9999, { priority: 2, genderFilter: "F", prizeAmounts: [60] });
const S50 = cat("S50", "AGE_MIN", 1976, { priority: 3, prizeAmounts: [40] });
const GRADE = cat("Kl 3-4", "GRADE", 4, { priority: 4, minValue: 3, prizeAmounts: [20] });

let source: Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  nextId = 0;
  source = {
    id: "src",
    name: "Open",
    type: "SWISS",
    publicSlug: "open",
    sortingDisplay: "NATIONAL_RATING",
    players: [
      p("girl", { birthYear: 2018, sex: "F", group: "A", grade: "3b" }),
      p("senior", { birthYear: 1960, group: "A" }),
      p("man", { birthYear: 1990, group: "B" }),
      p("woman", { birthYear: 1990, sex: "F", group: "B" }),
    ],
    tiebreakConfigs: [],
    categoryConfigs: [U10, WOMEN, S50, GRADE],
    roundSchedules: [],
    reportLayouts: [],
    prizeConfigs: [{ place: 1, amount: 100 }],
  };
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  vi.mocked(db.tournament.findUnique).mockImplementation((async () => source) as never);
  (vi.mocked(db.$transaction) as unknown as Mock).mockImplementation(async (cb: (tx: unknown) => unknown) =>
    cb({
      tournament: { create: tournamentCreate },
      player: { create: playerCreate },
      tiebreakConfig: { createMany: vi.fn() },
      roundSchedule: { createMany: vi.fn() },
      reportLayout: { createMany: vi.fn() },
      categoryConfig: { createMany: categoryCreateMany },
      prizeConfig: { createMany: prizeCreateMany },
    }),
  );
});

const post = (splitBy: string) =>
  POST({ json: async () => ({ splitBy }) } as unknown as Request, { params: Promise.resolve({ id: "src" }) }) as unknown as Promise<{
    status: number;
  }>;

/** Part name → categories written for it (name, prizes). */
function categoriesByPart(): Record<string, { name: string; prizeAmounts: number[]; tournamentId: string }[]> {
  const out: Record<string, { name: string; prizeAmounts: number[]; tournamentId: string }[]> = {};
  for (const call of tournamentCreate.mock.calls) out[call[0].data.name] = [];
  for (const call of categoryCreateMany.mock.calls) {
    const rows = (call as unknown as [{ data: { name: string; prizeAmounts: number[]; tournamentId: string }[] }])[0].data;
    const idx = Number(rows[0].tournamentId.slice(1)) - 1;
    out[tournamentCreate.mock.calls[idx][0].data.name] = rows;
  }
  return out;
}

const summary = () =>
  Object.fromEntries(Object.entries(categoriesByPart()).map(([k, rows]) => [k, rows.map((r) => `${r.name}:${r.prizeAmounts.join("/")}`)]));

describe("split by group", () => {
  test("each part keeps the categories one of its players fits, with their prizes", async () => {
    expect((await post("group")).status).toBe(201);
    expect(summary()).toEqual({
      "Open — A": ["U10:50/30", "Women:60", "S50:40", "Kl 3-4:20"],
      "Open — B": ["Women:60"],
    });
  });

  test("the category columns are copied (type, bounds, gender, priority)", async () => {
    await post("group");
    const rows = categoriesByPart()["Open — A"] as unknown as Record<string, unknown>[];
    expect(rows.find((r) => r.name === "Kl 3-4")).toMatchObject({ type: "GRADE", minValue: 3, maxValue: 4, priority: 4, genderFilter: null });
    expect(rows.find((r) => r.name === "Women")).toMatchObject({ type: "RATING", maxValue: 9999, genderFilter: "F", priority: 2 });
  });

  test("place prizes still go to every part as before", async () => {
    await post("group");
    expect(prizeCreateMany).toHaveBeenCalledTimes(2);
  });

  test("the school grade travels with the player (a GRADE category reads it)", async () => {
    await post("group");
    const girl = playerCreate.mock.calls.map((c) => (c as unknown as [{ data: Record<string, unknown> }])[0].data).find((d) => d.name === "girl");
    expect(girl).toMatchObject({ klassenstufe: "3b" });
  });

  test("no category in the original: none written", async () => {
    source.categoryConfigs = [];
    await post("group");
    expect(categoryCreateMany).not.toHaveBeenCalled();
  });

  test("a part nobody of which fits any category gets none", async () => {
    source.players = [p("x", { birthYear: 1990, group: "A" }), p("girl", { birthYear: 2018, sex: "F", group: "B" })];
    await post("group");
    expect(summary()).toEqual({ "Open — A": [], "Open — B": ["U10:50/30", "Women:60"] });
  });
});

describe("split by category", () => {
  test("a part drops its own category; Other keeps none", async () => {
    expect((await post("category")).status).toBe(201);
    expect(summary()).toEqual({
      // girl: first match U10 → part U10 keeps Women and Kl 3-4 (she fits both)
      "Open — U10": ["Women:60", "Kl 3-4:20"],
      // woman: first match Women
      "Open — Women": [],
      "Open — S50": [],
      // man: no category
      "Open — Other": [],
    });
  });
});
