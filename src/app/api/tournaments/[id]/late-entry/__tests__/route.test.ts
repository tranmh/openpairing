/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/** GET …/late-entry: what adding a participant now means (Phase 4). */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentReadAccess: vi.fn(async () => ({ access: "READ_ONLY" })) }));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/late-entry/context", () => ({ loadLateEntryContext: vi.fn() }));
vi.mock("@/lib/wam/group-names", () => ({ loadWamGroupNames: vi.fn(async () => ["A", "B"]) }));

import { loadLateEntryContext, type LateEntryContext } from "@/lib/late-entry/context";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { lateEntrySituation } from "@/lib/late-entry/missed-rounds";

const ROUNDS = [
  { roundNumber: 1, status: "COMPLETED" as const },
  { roundNumber: 2, status: "PAIRED" as const },
];
function ctx(system: LateEntryContext["system"], entity: "player" | "team", over: Partial<LateEntryContext> = {}): LateEntryContext {
  return {
    system,
    situation: lateEntrySituation({ entity, system, rounds: ROUNDS }),
    rounds: ROUNDS,
    koFirstRoundPaired: false,
    fideMode: "NONE",
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    boardCount: 4,
    ...over,
  };
}

async function get(query = "") {
  const { GET } = await import("../route");
  return (await GET({ url: `http://x/api/tournaments/t1/late-entry${query}` } as Request, {
    params: Promise.resolve({ id: "t1" }),
  })) as unknown as { status: number; body: Record<string, unknown> };
}

beforeEach(() => vi.clearAllMocks());

describe("GET …/late-entry", () => {
  test("F-A5: a WAM lists its groups for the entrant to join (before and after the start)", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("WAM", "player"));
    expect((await get()).body.wamGroups).toEqual(["A", "B"]);
    vi.mocked(loadLateEntryContext).mockResolvedValue({
      ...ctx("WAM", "player"),
      situation: lateEntrySituation({ entity: "player", system: "WAM", rounds: [] }),
      rounds: [],
    });
    expect((await get()).body).toMatchObject({ kind: "before-start", wamGroups: ["A", "B"] });
  });

  test("F-A5: no groups anywhere else", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("SWISS", "player"));
    expect((await get()).body.wamGroups).toEqual([]);
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("ROUND_ROBIN", "player"));
    expect((await get()).body.wamGroups).toEqual([]);
  });

  test("F-A2: a finished tournament — the notice is the ENTRY_TOURNAMENT_COMPLETED block the add would answer", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("SWISS", "player", { status: "COMPLETED", name: "Open A" }));
    const res = await get();
    expect(res.body.notice).toMatchObject({
      code: "ENTRY_TOURNAMENT_COMPLETED",
      overridable: false,
      workarounds: [expect.objectContaining({ id: "reopenTournamentToAdd", href: "/tournaments/t1" })],
    });
  });

  test("F-B10: finished by hand before any round — kind before-start, still the ENTRY_TOURNAMENT_COMPLETED notice", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue({
      ...ctx("SWISS", "player", { status: "COMPLETED", name: "Open A" }),
      situation: lateEntrySituation({ entity: "player", system: "SWISS", rounds: [] }),
      rounds: [],
    });
    expect((await get()).body).toMatchObject({ kind: "before-start", notice: { code: "ENTRY_TOURNAMENT_COMPLETED" } });
  });

  test("Swiss: the completed rounds, all three results, zero by default, the open-round notice (read access)", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("SWISS", "player"));
    const res = await get();
    expect(requireTournamentReadAccess).toHaveBeenCalledWith("t1");
    expect(loadLateEntryContext).toHaveBeenCalledWith("t1", "player");
    expect(res.body).toMatchObject({
      kind: "byes",
      completedRounds: [1],
      openRound: 2,
      allowedResults: ["ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"],
      defaultResult: "ZERO_POINT_BYE",
      notice: { code: "LATE_ENTRY_OPEN_ROUND" },
    });
  });

  test("FIDE mode narrows the results", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("SWISS", "player", { fideMode: "ACTIVE" }));
    expect((await get()).body.allowedResults).toEqual(["ZERO_POINT_BYE", "HALF_POINT_BYE"]);
  });

  test("a team: a bye or nothing", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("SWISS_TEAM", "team"));
    const res = await get("?entity=team");
    expect(loadLateEntryContext).toHaveBeenCalledWith("t1", "team");
    expect(res.body).toMatchObject({ kind: "team-byes", allowedResults: ["ZERO_POINT_BYE", "BYE"] });
  });

  test("a knockout: not paired, the notice", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("KNOCKOUT", "player"));
    expect((await get()).body).toMatchObject({ kind: "not-paired", notice: { code: "LATE_ENTRY_NOT_PAIRED" } });
  });

  test("no tournament context: before start", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(null);
    expect((await get()).body).toMatchObject({ kind: "before-start", notice: null });
  });
});
