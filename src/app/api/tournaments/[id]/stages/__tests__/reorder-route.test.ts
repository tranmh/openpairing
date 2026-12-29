import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * PUT /api/tournaments/[id]/stages/reorder.
 *
 * `Stage.index` is under `@@unique([tournamentId, index])`, so rewriting the
 * whole pipeline's indices one row at a time collides with an index a *sibling*
 * still holds — a swap of [0, 1] can never be expressed as two sequential
 * updates. The fake `db` below enforces that unique constraint (a plain
 * `vi.fn()` mock cannot reproduce the bug), so these specs fail with a 500
 * against a naive single-phase implementation and pass only with a
 * collision-free (two-phase) write.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));

interface FakeStage {
  id: string;
  tournamentId: string;
  index: number;
  name: string;
  pairingSystem: string;
  transitionRule: unknown;
  config: unknown;
}

let store: FakeStage[] = [];
/** Every (id, index) pair ever written, in write order. */
let writes: Array<[string, number]> = [];

class FakeUniqueViolation extends Error {
  code = "P2002";
  constructor() {
    super("Unique constraint failed on the fields: (`tournamentId`,`index`)");
  }
}

function stageUpdate(args: { where: { id: string }; data: { index?: number } }) {
  const row = store.find((s) => s.id === args.where.id);
  if (!row) throw new Error(`no such stage ${args.where.id}`);
  if (args.data.index !== undefined) {
    const clash = store.some(
      (s) =>
        s.id !== row.id &&
        s.tournamentId === row.tournamentId &&
        s.index === args.data.index,
    );
    if (clash) throw new FakeUniqueViolation();
    row.index = args.data.index;
    writes.push([row.id, args.data.index]);
  }
  return Promise.resolve({ ...row });
}

const roundFindFirst = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: vi.fn(async () => ({ status: "SETUP" })),
    },
    round: {
      count: vi.fn(async () => 0),
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
    },
    stage: {
      findMany: vi.fn(async () =>
        [...store]
          .sort((a, b) => a.index - b.index)
          .map((s) => ({ ...s, _count: { groups: 0 } })),
      ),
      update: (args: never) => stageUpdate(args),
    },
    $transaction: async (arg: unknown) => {
      if (Array.isArray(arg)) return Promise.all(arg);
      return (arg as (tx: unknown) => Promise<unknown>)({
        stage: { update: (a: never) => stageUpdate(a) },
      });
    },
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";

const topK = (k: number) => ({
  kind: "TOP_K" as const,
  k,
  seeding: "PRESERVE_RANK" as const,
  tieAtCut: "TIEBREAK" as const,
});

function seedPipeline() {
  store = [
    {
      id: "s0",
      tournamentId: "t1",
      index: 0,
      name: "A",
      pairingSystem: "SWISS",
      transitionRule: topK(8),
      config: {},
    },
    {
      id: "s1",
      tournamentId: "t1",
      index: 1,
      name: "B",
      pairingSystem: "SWISS",
      transitionRule: topK(4),
      config: {},
    },
    {
      id: "s2",
      tournamentId: "t1",
      index: 2,
      name: "C",
      pairingSystem: "KNOCKOUT",
      transitionRule: null,
      config: {},
    },
  ];
}

function callReorder(orderedStageIds: string[]) {
  return import("../reorder/route").then(({ PUT }) =>
    PUT(
      new Request("http://x", {
        method: "PUT",
        body: JSON.stringify({ orderedStageIds }),
      }),
      { params: Promise.resolve({ id: "t1" }) },
    ) as unknown as Promise<{ body: Record<string, unknown>; status: number }>,
  );
}

function indexById(): Record<string, number> {
  return Object.fromEntries(store.map((s) => [s.id, s.index]));
}

beforeEach(() => {
  vi.clearAllMocks();
  writes = [];
  seedPipeline();
  roundFindFirst.mockResolvedValue(null);
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
});

describe("PUT stages/reorder", () => {
  test("swapping the first two stages succeeds (no unique-index collision)", async () => {
    const res = await callReorder(["s1", "s0", "s2"]);

    expect(res.status).toBe(200);
    expect(indexById()).toEqual({ s1: 0, s0: 1, s2: 2 });
  });

  test("the resulting indices are dense and 0-based", async () => {
    await callReorder(["s2", "s1", "s0"]);
    const indices = [...store].map((s) => s.index).sort((a, b) => a - b);
    expect(indices).toEqual([0, 1, 2]);
  });

  test("an identity reorder succeeds too (every row rewritten, nothing collides)", async () => {
    const res = await callReorder(["s0", "s1", "s2"]);
    expect(res.status).toBe(200);
    expect(indexById()).toEqual({ s0: 0, s1: 1, s2: 2 });
  });

  test("no intermediate write ever targets an index a sibling still holds", async () => {
    await callReorder(["s1", "s0", "s2"]);
    // Whatever scheme the route uses, replaying the writes against the initial
    // state must never hit the constraint — already proven by the 200 above;
    // this pins that the parking phase is not a no-op (a single write per
    // stage cannot express a swap).
    expect(writes.length).toBeGreaterThanOrEqual(store.length + 2);
  });

  test("a malformed JSON body → 400 invalidJson (route helpers), not 500, nothing written", async () => {
    const { PUT } = await import("../reorder/route");
    const res = (await PUT(new Request("http://x", { method: "PUT", body: "{not json" }), {
      params: Promise.resolve({ id: "t1" }),
    })) as unknown as { body: Record<string, unknown>; status: number };
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalidJson" });
    expect(writes).toEqual([]);
  });

  test("400 when the id list is not a permutation of the existing stages", async () => {
    const res = await callReorder(["s0", "s1"]);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "reorderNotPermutation" });
  });

  test("400 when the requested order breaks the pipeline", async () => {
    // Moving the terminal KO stage to the front leaves it non-terminal with a
    // null transitionRule.
    const res = await callReorder(["s2", "s0", "s1"]);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "pipelineInvalid" });
  });

  test("409 once a real round exists", async () => {
    roundFindFirst.mockResolvedValue({ id: "r1" });
    const res = await callReorder(["s1", "s0", "s2"]);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "pipelineLocked" });
  });
});
