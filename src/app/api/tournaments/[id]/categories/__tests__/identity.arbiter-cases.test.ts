/**
 * PUT /categories writes its rows in place, by identity (D6.3; review R1
 * finding 2), and both writers of `prizeAmounts` (this PUT and PUT /prizes)
 * take the Tournament row first, so they run one after the other.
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

/** Every tx statement in order: lock / read / write. */
const log: string[] = [];
const tx = {
  $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
    log.push(strings.join("?").includes('FROM "Tournament"') ? "lock Tournament" : "raw");
    return [{ type: "SWISS" }];
  }),
  categoryConfig: {
    findMany: vi.fn(async (): Promise<unknown[]> => {
      log.push("read categories");
      return [];
    }),
    update: vi.fn(async (a: { where: { id: string }; data: { name?: string } }) => {
      log.push(`update ${a.where.id} ${a.data.name ?? ""}`.trim());
    }),
    deleteMany: vi.fn(async (a: { where: { id: { in: string[] } } }) => {
      log.push(`delete ${a.where.id.in.join(",")}`);
    }),
    create: vi.fn(async (a: { data: { name: string } }) => {
      log.push(`create ${a.data.name}`);
    }),
  },
  prizeConfig: {
    findMany: vi.fn(async () => {
      log.push("read prizes");
      return [];
    }),
    deleteMany: vi.fn(),
    createMany: vi.fn(),
  },
};
vi.mock("@/lib/db", () => ({
  db: {
    prizeConfig: { findMany: vi.fn(async () => []) },
    categoryConfig: { findMany: vi.fn(async () => []) },
    $transaction: async (cb: (t: unknown) => unknown) => cb(tx),
  },
}));

import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { PUT as putCategories } from "../route";
import { PUT as putPrizes } from "../../prizes/route";

const params = Promise.resolve({ id: "t1" });
const req = (json: unknown) => ({ json: vi.fn(async () => json) }) as unknown as Request;

const STORED = [
  { id: "cU14", type: "AGE", name: "U14", maxValue: 2012, minValue: null, priority: 1, genderFilter: null, prizeAmounts: [50, 30] },
  { id: "cW", type: "RATING", name: "Frauen", maxValue: 9999, minValue: null, priority: 1, genderFilter: "F", prizeAmounts: [100] },
];

beforeEach(() => {
  vi.clearAllMocks();
  log.length = 0;
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  vi.mocked(requireConfigPermission).mockResolvedValue(null);
});

describe("PUT /categories keeps rows by id", () => {
  test("a rename keeps the row and its prizes: one update, nothing deleted or created", async () => {
    tx.categoryConfig.findMany.mockImplementationOnce(async () => {
      log.push("read categories");
      return STORED;
    });
    await putCategories(
      req({
        categories: [
          { id: "cU14", type: "AGE", name: "U14 Jugend", maxValue: 2012, priority: 1 },
          { id: "cW", type: "RATING", name: "Frauen", maxValue: 9999, priority: 1, genderFilter: "F" },
        ],
      }),
      { params },
    );
    expect(log).toEqual([
      "lock Tournament",
      "read categories",
      "update cU14 ~parked~cU14",
      "update cU14 U14 Jugend",
      "update cW Frauen",
    ]);
    expect(tx.categoryConfig.update.mock.calls[1][0]).toMatchObject({ data: { name: "U14 Jugend", prizeAmounts: [50, 30] } });
  });

  test("a type change AGE → AGE_MIN by id keeps the prizes", async () => {
    tx.categoryConfig.findMany.mockImplementationOnce(async () => STORED);
    await putCategories(
      req({ categories: [{ id: "cU14", type: "AGE_MIN", name: "U14", maxValue: 1960, priority: 1 }, { id: "cW", type: "RATING", name: "Frauen", maxValue: 9999, priority: 1, genderFilter: "F" }] }),
      { params },
    );
    expect(tx.categoryConfig.update.mock.calls[1][0]).toMatchObject({
      where: { id: "cU14" },
      data: { type: "AGE_MIN", prizeAmounts: [50, 30] },
    });
  });

  test("a removed category is deleted (its prizes with it); the others stay", async () => {
    tx.categoryConfig.findMany.mockImplementationOnce(async () => STORED);
    await putCategories(req({ categories: [{ id: "cW", type: "RATING", name: "Frauen", maxValue: 9999, priority: 1, genderFilter: "F" }] }), {
      params,
    });
    expect(log).toEqual(["lock Tournament", "delete cU14", "update cW Frauen"]);
  });

  test("two categories with the same type and name in one body → 400, nothing written", async () => {
    const res = (await putCategories(
      req({ categories: [{ type: "AGE", name: "U14", maxValue: 2012, priority: 1 }, { type: "AGE", name: "U14", maxValue: 2010, priority: 2 }] }),
      { params },
    )) as unknown as { status: number };
    expect(res.status).toBe(400);
    expect(log).toEqual([]);
  });
});

describe("the two PUTs serialise on the Tournament row", () => {
  test("PUT /prizes locks the Tournament row before it reads or writes", async () => {
    tx.categoryConfig.findMany.mockImplementationOnce(async () => {
      log.push("read categories");
      return [{ id: "cW", prizeAmounts: [] }];
    });
    await putPrizes(req({ prizes: [], categoryPrizes: [{ categoryId: "cW", amounts: [10] }] }), { params });
    expect(log.slice(0, 3)).toEqual(["lock Tournament", "read prizes", "read categories"]);
  });

  test("PUT /categories locks the Tournament row before it reads the stored rows", async () => {
    await putCategories(req({ categories: [] }), { params });
    expect(log[0]).toBe("lock Tournament");
  });
});
