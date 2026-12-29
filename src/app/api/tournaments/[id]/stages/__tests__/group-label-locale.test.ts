import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * POST /stages and PATCH /stages/[stageId] materialize StageGroup rows for a
 * grouped round-robin stage. Their labels are persisted and public, so they
 * are named like every other generated name: in the x-openpairing-name-locale
 * header's locale (MCP), else the request's UI locale — never "Gruppe A" for
 * an English arbiter.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
const syncStageGroups = vi.fn();
vi.mock("@/lib/stages/groups", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stages/groups")>()),
  syncStageGroups: (...a: unknown[]) => syncStageGroups(...a),
}));
vi.mock("@/lib/db", () => ({
  db: {
    // POST /stages reads the FIDE mode (review F7: a non-Swiss stage under FIDE mode asks).
    tournament: { findUnique: vi.fn(async () => ({ fideMode: "NONE" })) },
    stage: {
      findFirst: vi.fn(async () => ({
        id: "s1",
        index: 0,
        pairingSystem: "ROUND_ROBIN",
        config: { pairingSystem: "ROUND_ROBIN" },
      })),
    },
    $transaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        stage: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "s-new", ...data })),
          update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "s1", ...data })),
        },
      }),
  },
}));
const loadExistingPipeline = vi.fn();
vi.mock("@/lib/stages/pipeline-admin", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stages/pipeline-admin")>()),
  stagePipelineIsLocked: vi.fn(async () => false),
  loadExistingPipeline: (...a: unknown[]) => loadExistingPipeline(...a),
}));

import { getTranslations } from "next-intl/server";
import { bundleTranslator } from "@/test/bundle-translator";
import de from "../../../../../../../messages/de.json";
import en from "../../../../../../../messages/en.json";

const BUNDLES = { en, de } as Record<string, Record<string, unknown>>;
const GROUPED_RR = { pairingSystem: "ROUND_ROBIN", groupCount: 2 };

function req(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("http://x", { method: "POST", body: JSON.stringify(body), headers });
}

/** The labels syncStageGroups would write, read off its `groupLabel` argument. */
function labelsWritten(count = 2): string[] {
  expect(syncStageGroups).toHaveBeenCalledTimes(1);
  const args = syncStageGroups.mock.calls[0][1] as { groupLabel: (i: number) => string };
  return Array.from({ length: count }, (_, i) => args.groupLabel(i));
}

/** PATCH edits stage s1, the pipeline's only (terminal) stage. */
function patchablePipeline() {
  loadExistingPipeline.mockResolvedValue({
    stages: [{ id: "s1", index: 0, pairingSystem: "ROUND_ROBIN", transitionRule: null, groupCount: 0 }],
    maxIndex: 0,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  loadExistingPipeline.mockResolvedValue({ stages: [], maxIndex: -1 });
  // Request (cookie) locale: en. An explicit { locale } picks that bundle.
  vi.mocked(getTranslations).mockImplementation((async (arg?: string | { locale: string; namespace?: string }) =>
    typeof arg === "object"
      ? bundleTranslator(BUNDLES[arg.locale], arg.namespace)
      : bundleTranslator(BUNDLES.en, arg)) as never);
});

describe("group labels of a grouped round-robin stage", () => {
  test("POST /stages: an English request labels the groups in English", async () => {
    const { POST } = await import("../route");
    const res = (await POST(req({ name: "Groups", rounds: 0, config: GROUPED_RR, transitionRule: null }), {
      params: Promise.resolve({ id: "t1" }),
    })) as unknown as { status: number };
    expect(res.status).toBe(201);
    expect(labelsWritten()).toEqual(["Group A", "Group B"]);
  });

  test("POST /stages: x-openpairing-name-locale de → today's German labels", async () => {
    const { POST } = await import("../route");
    await POST(
      req({ name: "Gruppen", rounds: 0, config: GROUPED_RR, transitionRule: null }, { "x-openpairing-name-locale": "de" }),
      { params: Promise.resolve({ id: "t1" }) },
    );
    expect(labelsWritten()).toEqual(["Gruppe A", "Gruppe B"]);
  });

  test("PATCH /stages/[stageId]: an English request labels new groups in English", async () => {
    patchablePipeline();
    const { PATCH } = await import("../[stageId]/route");
    const res = (await PATCH(req({ config: GROUPED_RR }), {
      params: Promise.resolve({ id: "t1", stageId: "s1" }),
    })) as unknown as { status: number };
    expect(res.status).toBe(200);
    expect(labelsWritten()).toEqual(["Group A", "Group B"]);
  });

  test("PATCH /stages/[stageId]: x-openpairing-name-locale de → German labels", async () => {
    patchablePipeline();
    const { PATCH } = await import("../[stageId]/route");
    await PATCH(req({ config: GROUPED_RR }, { "x-openpairing-name-locale": "de" }), {
      params: Promise.resolve({ id: "t1", stageId: "s1" }),
    });
    expect(labelsWritten()).toEqual(["Gruppe A", "Gruppe B"]);
  });
});
