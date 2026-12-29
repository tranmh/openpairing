import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Characterization of "which stage is on show / in effect" at every site that
 * picks it (docs/plans/entropy-refactoring-round-2.md, Issue 5, step 0), so the
 * move onto one `pickActiveStage` can be proven behaviour-preserving.
 *
 * Sites, each driven through its exported entry point:
 *
 *  - `resolve`     — `resolveActiveStage` (`active-stage.ts`): round generation;
 *                    THROWS on an inconsistent pipeline;
 *  - `manage`      — `loadStagePipelineSummary` (`manage-surface.ts`): the
 *                    arbiter's stepper, `resolveActiveStage` with its errors
 *                    swallowed;
 *  - `public`      — `loadPublicStagePipeline(...).activeStageId`
 *                    (`public-surface.ts`);
 *  - `publicView`  — `resolveStageView(pipeline, undefined)`: the stage a public
 *                    page shows without `?stage=`;
 *  - `kiosk`       — `activeStageId` of a kiosk snapshot (`loadKioskStages` in
 *                    `kiosk/snapshots.ts`);
 *  - `route`       — `GET /api/tournaments/[id]/standings` without parameters:
 *                    the stage handed to `loadStageStandings`, or `classic`;
 *  - `lateEntry`   — `stageInEffect` (`late-entry/context.ts`).
 *
 * A value is the picked stage id, `null` for "no stage", `classic` for the
 * standings route's single-stage path, or `{ error }` for a thrown StageError.
 */

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));
const loadStageStandings = vi.fn();
vi.mock("@/lib/stages/standings", () => ({
  loadStageStandings: (...a: unknown[]) => loadStageStandings(...a),
  loadEntrantNames: vi.fn(async () => ({})),
}));
const loadClassicStandings = vi.fn();
vi.mock("@/lib/standings/classic-standings", () => ({
  loadClassicStandings: (...a: unknown[]) => loadClassicStandings(...a),
}));

import { db } from "@/lib/db";
import type { Tournament } from "@/generated/prisma/client";
import { resolveActiveStage } from "@/lib/stages/active-stage";
import { loadStagePipelineSummary } from "@/lib/stages/manage-surface";
import { loadPublicStagePipeline, resolveStageView } from "@/lib/stages/public-surface";
import { isStageError } from "@/lib/stages/types";
import { getLatestResultsSnapshot } from "@/lib/kiosk/snapshots";
import { stageInEffect } from "@/lib/late-entry/context";
import { GET } from "@/app/api/tournaments/[id]/standings/route";
import {
  PLAYERS,
  TEAMS,
  installPipeline,
  stage,
  type FakeStage,
} from "./helpers/pipeline-fixture";

type Stub = Parameters<typeof installPipeline>[0];
const stub = db as unknown as Stub;

const TOURNAMENT = { id: "t1", name: "Pick Open", type: "SWISS", rounds: 5, chess960: false };

function install(stages: FakeStage[]) {
  installPipeline(stub, {
    tournament: TOURNAMENT,
    stages,
    rounds: [],
    slots: [],
    groups: [],
    players: PLAYERS,
    teams: TEAMS,
  });
}

type Pick = string | null | "classic" | { error: string };

async function sites(stages: FakeStage[]): Promise<Record<string, Pick>> {
  install(stages);
  const out: Record<string, Pick> = {};

  try {
    out.resolve = (await resolveActiveStage("t1", db as never)).stage.id;
  } catch (err) {
    if (!isStageError(err)) throw err;
    out.resolve = { error: err.code };
  }

  out.manage = (await loadStagePipelineSummary(TOURNAMENT as unknown as Tournament, db as never))
    .activeStageId;

  const pipeline = await loadPublicStagePipeline("t1", db as never);
  out.public = pipeline.activeStageId;
  const view = resolveStageView(pipeline, undefined);
  out.publicView = view.view === "stage" ? view.stage.id : null;

  const snap = await getLatestResultsSnapshot("t1");
  out.kiosk = snap.activeStageId ?? null;

  loadStageStandings.mockClear();
  loadClassicStandings.mockClear();
  await GET(new Request("https://x/api/tournaments/t1/standings"), {
    params: Promise.resolve({ id: "t1" }),
  });
  out.route =
    loadStageStandings.mock.calls.length > 0
      ? (loadStageStandings.mock.calls[0][1] as { id: string }).id
      : loadClassicStandings.mock.calls.length > 0
        ? "classic"
        : null;

  out.lateEntry = stageInEffect(stages)?.id ?? null;
  return out;
}

beforeEach(() => {
  vi.clearAllMocks();
  loadStageStandings.mockResolvedValue({ variant: "score" });
  loadClassicStandings.mockResolvedValue({ standings: { rows: [] } });
});

const s = (id: string, index: number, status: FakeStage["status"]) => stage({ id, index, status });

describe("active-stage pick, the same pipeline at every site", () => {
  test("no stage row at all", async () => {
    // PIN (difference to verify: active-stage pick). Only round generation
    // refuses; every read site degrades to "no stage" (the route to its classic
    // single-stage path).
    expect(await sites([])).toEqual({
      resolve: { error: "NO_STAGES" },
      manage: null,
      public: null,
      publicView: null,
      kiosk: null,
      route: "classic",
      lateEntry: null,
    });
  });

  test.each(["PENDING", "ACTIVE", "COMPLETED"] as const)(
    "one implicit stage, %s",
    async (status) => {
      // PIN (difference to verify: active-stage pick). With one stage,
      // `resolveActiveStage` and `stageInEffect` answer it whatever its status;
      // the read surfaces answer "no stage" (single-stage = classic) — the
      // manage surface included, which never calls `resolveActiveStage` then.
      expect(await sites([s("s0", 0, status)])).toEqual({
        resolve: "s0",
        manage: null,
        public: null,
        publicView: null,
        kiosk: null,
        route: "classic",
        lateEntry: "s0",
      });
    },
  );

  test("all PENDING: the lowest-index PENDING stage everywhere", async () => {
    expect(await sites([s("s0", 0, "PENDING"), s("s1", 1, "PENDING")])).toEqual({
      resolve: "s0",
      manage: "s0",
      public: "s0",
      publicView: "s0",
      kiosk: "s0",
      route: "s0",
      lateEntry: "s0",
    });
  });

  test("one ACTIVE: that stage everywhere", async () => {
    expect(
      await sites([s("s0", 0, "COMPLETED"), s("s1", 1, "ACTIVE"), s("s2", 2, "PENDING")]),
    ).toEqual({
      resolve: "s1",
      manage: "s1",
      public: "s1",
      publicView: "s1",
      kiosk: "s1",
      route: "s1",
      lateEntry: "s1",
    });
  });

  test("an ACTIVE stage after a PENDING one: ACTIVE wins everywhere", async () => {
    expect(await sites([s("s0", 0, "PENDING"), s("s1", 1, "ACTIVE")])).toEqual({
      resolve: "s1",
      manage: "s1",
      public: "s1",
      publicView: "s1",
      kiosk: "s1",
      route: "s1",
      lateEntry: "s1",
    });
  });

  test("several ACTIVE (a half-applied transition; no constraint forbids it)", async () => {
    // PIN (difference to verify: active-stage pick). `resolveActiveStage`
    // refuses (AMBIGUOUS_ACTIVE_STAGE) and the manage surface swallows that into
    // "no active stage"; every other site takes the lowest-index ACTIVE stage.
    expect(
      await sites([s("s0", 0, "ACTIVE"), s("s1", 1, "ACTIVE"), s("s2", 2, "PENDING")]),
    ).toEqual({
      resolve: { error: "AMBIGUOUS_ACTIVE_STAGE" },
      manage: null,
      public: "s0",
      publicView: "s0",
      kiosk: "s0",
      route: "s0",
      lateEntry: "s0",
    });
  });

  test("all COMPLETED", async () => {
    // PIN (difference to verify: active-stage pick). Generation refuses
    // (ALL_STAGES_COMPLETED), the manage surface has no active stage; every read
    // site and the late entry fall back to the LAST stage.
    expect(await sites([s("s0", 0, "COMPLETED"), s("s1", 1, "COMPLETED")])).toEqual({
      resolve: { error: "ALL_STAGES_COMPLETED" },
      manage: null,
      public: "s1",
      publicView: "s1",
      kiosk: "s1",
      route: "s1",
      lateEntry: "s1",
    });
  });

  test("a reopened stage (close undone: this stage ACTIVE again, the next PENDING)", async () => {
    expect(await sites([s("s0", 0, "ACTIVE"), s("s1", 1, "PENDING")])).toEqual({
      resolve: "s0",
      manage: "s0",
      public: "s0",
      publicView: "s0",
      kiosk: "s0",
      route: "s0",
      lateEntry: "s0",
    });
  });

  test("a PENDING stage before a COMPLETED one (a reverted close left out of order)", async () => {
    expect(await sites([s("s0", 0, "PENDING"), s("s1", 1, "COMPLETED")])).toEqual({
      resolve: "s0",
      manage: "s0",
      public: "s0",
      publicView: "s0",
      kiosk: "s0",
      route: "s0",
      lateEntry: "s0",
    });
  });

  test("rows out of index order: only the late entry sorts them itself", async () => {
    // PIN (difference to verify: active-stage pick). Every other site relies on
    // the query's `orderBy: { index: "asc" }` (the fake db honours it), so the
    // results agree; `stageInEffect` sorts its input because its query has no
    // `orderBy` — an unsorted input to a shared picker must keep that.
    const unsorted = [s("s1", 1, "PENDING"), s("s0", 0, "PENDING")];
    expect(stageInEffect(unsorted)?.id).toBe("s0");
    expect((await sites(unsorted)).public).toBe("s0");
  });
});
