/**
 * Category prizes through the routes (D6.3): PUT /prizes takes optional
 * `categoryPrizes` (only the named categories change; a category of another
 * tournament → 400), and PUT /categories, which keeps its rows by identity
 * (id, else type + name), keeps a category's prizes when the body leaves them
 * out.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), userActor: vi.fn(() => ({ type: "user", id: "u1" })) }));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));

const tx = {
  $queryRaw: vi.fn(async () => [{ type: "SWISS" }]),
  prizeConfig: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
  categoryConfig: { findMany: vi.fn(), update: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
};
const dbFind = { prize: vi.fn(), category: vi.fn() };
vi.mock("@/lib/db", () => ({
  db: {
    prizeConfig: { findMany: (...a: unknown[]) => dbFind.prize(...a) },
    categoryConfig: { findMany: (...a: unknown[]) => dbFind.category(...a) },
    $transaction: async (cb: (t: unknown) => unknown) => cb(tx),
  },
}));

import { requireConfigPermission, requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { PUT as putPrizes } from "../route";
import { GET as getCategories, PUT as putCategories } from "../../categories/route";

type Res = { body: Record<string, unknown> & unknown[]; status: number };
const params = Promise.resolve({ id: "t1" });
const req = (json: unknown) => ({ json: vi.fn(async () => json) }) as unknown as Request;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  vi.mocked(requireConfigPermission).mockResolvedValue(null);
  tx.prizeConfig.findMany.mockResolvedValue([]);
  tx.categoryConfig.findMany.mockResolvedValue([]);
  dbFind.prize.mockResolvedValue([]);
  dbFind.category.mockResolvedValue([]);
});

describe("PUT /prizes with categoryPrizes", () => {
  test("place prizes only (the old body): no category is read or written", async () => {
    const res = (await putPrizes(req({ prizes: [{ place: 1, amount: 100 }] }), { params })) as unknown as Res;
    expect(res.status).toBe(200);
    expect(tx.categoryConfig.findMany).not.toHaveBeenCalled();
    expect(tx.categoryConfig.update).not.toHaveBeenCalled();
  });

  test("the named categories get their amounts, scoped to the tournament", async () => {
    tx.categoryConfig.findMany.mockResolvedValue([
      { id: "cW", prizeAmounts: [] },
      { id: "cS", prizeAmounts: [50] },
    ]);
    const body = {
      prizes: [{ place: 1, amount: 300 }],
      categoryPrizes: [
        { categoryId: "cW", amounts: [100, 50] },
        { categoryId: "cS", amounts: [] },
      ],
    };
    const res = (await putPrizes(req(body), { params })) as unknown as Res;
    expect(res.status).toBe(200);
    expect(tx.categoryConfig.findMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1", id: { in: ["cW", "cS"] } },
      select: { id: true, prizeAmounts: true },
    });
    expect(tx.categoryConfig.update.mock.calls).toEqual([
      [{ where: { id: "cW" }, data: { prizeAmounts: [100, 50] } }],
      [{ where: { id: "cS" }, data: { prizeAmounts: [] } }],
    ]);
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({
      type: "PRIZE_CONFIG_UPDATED",
      before: { prizes: [], categoryPrizes: [{ categoryId: "cW", amounts: [] }, { categoryId: "cS", amounts: [50] }] },
      after: { prizes: body.prizes, categoryPrizes: body.categoryPrizes },
    });
  });

  test("a category of another tournament (or deleted) → 400 PRIZE_CATEGORY_UNKNOWN, nothing written", async () => {
    tx.categoryConfig.findMany.mockResolvedValue([{ id: "cW", prizeAmounts: [] }]);
    const res = (await putPrizes(
      req({ prizes: [], categoryPrizes: [{ categoryId: "cW", amounts: [10] }, { categoryId: "foreign", amounts: [5] }] }),
      { params },
    )) as unknown as Res;
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "PRIZE_CATEGORY_UNKNOWN" });
    expect(tx.categoryConfig.update).not.toHaveBeenCalled();
  });

  test.each([
    ["increasing amounts (50 then 100)", [{ categoryId: "cW", amounts: [50, 100] }]],
    ["a negative amount", [{ categoryId: "cW", amounts: [-1] }]],
    ["the same category twice", [{ categoryId: "cW", amounts: [10] }, { categoryId: "cW", amounts: [5] }]],
    ["no category id", [{ categoryId: "", amounts: [10] }]],
    ["amounts not a list", [{ categoryId: "cW", amounts: 10 }]],
  ])("%s → 400 with details", async (_t, categoryPrizes) => {
    const res = (await putPrizes(req({ prizes: [], categoryPrizes }), { params })) as unknown as Res;
    expect(res.status).toBe(400);
    expect(res.body.details).toBeDefined();
    expect(tx.prizeConfig.deleteMany).not.toHaveBeenCalled();
  });

  test.each([
    ["equal amounts", [100, 100]],
    ["a trophy of 0 after money", [100, 0]],
    ["cents", [33.33, 33.32]],
    ["one prize", [1]],
  ])("%s are accepted", async (_t, amounts) => {
    tx.categoryConfig.findMany.mockResolvedValue([{ id: "cW", prizeAmounts: [] }]);
    const res = (await putPrizes(req({ prizes: [], categoryPrizes: [{ categoryId: "cW", amounts }] }), { params })) as unknown as Res;
    expect(res.status).toBe(200);
    expect(tx.categoryConfig.update).toHaveBeenCalledWith({ where: { id: "cW" }, data: { prizeAmounts: amounts } });
  });
});

describe("PUT /categories keeps the prizes of a category the body leaves them out of", () => {
  const stored = [
    { id: "cF", type: "RATING", name: "Frauen", maxValue: 9999, minValue: null, priority: 0, genderFilter: "F", prizeAmounts: [100, 50] },
    { id: "cU", type: "AGE", name: "U18", maxValue: 2008, minValue: null, priority: 1, genderFilter: null, prizeAmounts: [40] },
  ];

  test("no ids sent: same type and name → the stored row and its prizes; another name is a new category", async () => {
    tx.categoryConfig.findMany.mockResolvedValue(stored);
    const res = (await putCategories(
      req({
        categories: [
          { type: "RATING", name: "Frauen", maxValue: 9999, priority: 0, genderFilter: "F" },
          { type: "AGE", name: "U16", maxValue: 2010, priority: 1 },
        ],
      }),
      { params },
    )) as unknown as Res;
    expect(res.status).toBe(200);
    expect(tx.categoryConfig.update.mock.calls.map((c) => [c[0].where.id, c[0].data.name, c[0].data.prizeAmounts])).toEqual([
      ["cF", "Frauen", [100, 50]],
    ]);
    expect(tx.categoryConfig.create.mock.calls.map((c) => [c[0].data.name, c[0].data.prizeAmounts])).toEqual([["U16", []]]);
    expect(tx.categoryConfig.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1", id: { in: ["cU"] } } });
  });

  test("prizeAmounts in the body win (also an empty list)", async () => {
    tx.categoryConfig.findMany.mockResolvedValue(stored);
    await putCategories(
      req({
        categories: [
          { type: "RATING", name: "Frauen", maxValue: 9999, priority: 0, genderFilter: "F", prizeAmounts: [70] },
          { type: "AGE", name: "U18", maxValue: 2008, priority: 1, prizeAmounts: [] },
        ],
      }),
      { params },
    );
    expect(tx.categoryConfig.update.mock.calls.map((c) => c[0].data.prizeAmounts)).toEqual([[70], []]);
  });

  test("no id sent: a type change of the same name is another category, no prizes carried", async () => {
    tx.categoryConfig.findMany.mockResolvedValue(stored);
    await putCategories(req({ categories: [{ type: "AGE_MIN", name: "U18", maxValue: 1966, priority: 0 }] }), { params });
    expect(tx.categoryConfig.create.mock.calls[0][0].data.prizeAmounts).toEqual([]);
  });

  test("increasing prizeAmounts in the body → 400", async () => {
    const res = (await putCategories(
      req({ categories: [{ type: "AGE", name: "U18", maxValue: 2008, priority: 0, prizeAmounts: [10, 20] }] }),
      { params },
    )) as unknown as Res;
    expect(res.status).toBe(400);
  });

  test("GET returns prizeAmounts", async () => {
    vi.mocked(requireTournamentReadAccess).mockResolvedValue({ permission: "READ_ONLY", session: { user: { id: "u2" } } } as never);
    await getCategories(new Request("http://x"), { params });
    expect(dbFind.category.mock.calls[0][0].select).toMatchObject({ prizeAmounts: true });
  });
});
