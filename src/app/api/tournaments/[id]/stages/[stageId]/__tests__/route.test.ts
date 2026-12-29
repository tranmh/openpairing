/**
 * PATCH/DELETE /api/tournaments/[id]/stages/[stageId] — error contract after
 * the route-helper conversion (docs/plans/api-route-helpers-sweep-guide.md).
 * Pins the guard order and that the 404/409 checks answer BEFORE the body is
 * read, plus the three approved changes: malformed JSON → 400, Zod details are
 * the issues array, unexpected failures → alerting 500.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireConfigPermission: vi.fn(),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/stages/groups", () => ({
  groupCountFromConfig: vi.fn(() => 0),
  syncStageGroups: vi.fn(),
}));

const stageFindFirst = vi.fn();
const transaction = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    stage: {
      findFirst: (...a: unknown[]) => stageFindFirst(...a),
      delete: vi.fn(() => "delete-op"),
      update: vi.fn(() => "update-op"),
    },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

const stagePipelineIsLocked = vi.fn();
const loadExistingPipeline = vi.fn();
vi.mock("@/lib/stages/pipeline-admin", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stages/pipeline-admin")>()),
  stagePipelineIsLocked: (...a: unknown[]) => stagePipelineIsLocked(...a),
  loadExistingPipeline: (...a: unknown[]) => loadExistingPipeline(...a),
}));

import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { DELETE, PATCH } from "../route";

type Mock = { body: Record<string, unknown>; status: number };
const params = Promise.resolve({ id: "t1", stageId: "s1" });

function request(json: () => unknown): Request {
  return { json: vi.fn(json) } as unknown as Request;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  vi.mocked(requireConfigPermission).mockResolvedValue(null);
  stageFindFirst.mockResolvedValue({
    id: "s1",
    index: 0,
    pairingSystem: "SWISS",
    config: { pairingSystem: "SWISS" },
  });
  stagePipelineIsLocked.mockResolvedValue(false);
  loadExistingPipeline.mockResolvedValue({ stages: [], maxIndex: 0 });
});

describe("PATCH stage", () => {
  test("a config-permission denial is returned before anything else", async () => {
    const forbidden = { body: { error: "requiresFullAccess" }, status: 403 };
    vi.mocked(requireConfigPermission).mockResolvedValue(forbidden as never);
    const req = request(() => ({}));
    expect(await PATCH(req, { params })).toBe(forbidden);
    expect(stageFindFirst).not.toHaveBeenCalled();
    expect(req.json).not.toHaveBeenCalled();
  });

  test("an unknown stage → 404 stagesApi.stageNotFound without reading the body", async () => {
    stageFindFirst.mockResolvedValue(null);
    const req = request(() => ({}));
    const res = (await PATCH(req, { params })) as unknown as Mock;
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "stagesApi.stageNotFound" });
    expect(req.json).not.toHaveBeenCalled();
  });

  test("a locked pipeline → 409 stagesApi.pipelineLocked without reading the body, no alert", async () => {
    stagePipelineIsLocked.mockResolvedValue(true);
    const req = request(() => ({}));
    const res = (await PATCH(req, { params })) as unknown as Mock;
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "stagesApi.pipelineLocked" });
    expect(req.json).not.toHaveBeenCalled();
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("malformed JSON → 400 apiError.invalidJson, not 500", async () => {
    const req = request(() => Promise.reject(new SyntaxError("Unexpected token")));
    const res = (await PATCH(req, { params })) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidJson" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("Zod-invalid body → 400 common.validationFailed with the issues array", async () => {
    const req = request(() => ({ rounds: -1 }));
    const res = (await PATCH(req, { params })) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("common.validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
  });

  test("an unexpected failure → 500 apiError.internalServerError with an admin alert", async () => {
    loadExistingPipeline.mockRejectedValue(new Error("db down"));
    const res = (await PATCH(request(() => ({ name: "Finale" })), { params })) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "PATCH /api/tournaments/[id]/stages/[stageId]", status: 500 },
    });
  });
});

describe("DELETE stage", () => {
  test("the last stage → 409 stagesApi.cannotDeleteLastStage", async () => {
    loadExistingPipeline.mockResolvedValue({
      stages: [{ id: "s1", index: 0, transitionRule: null }],
      maxIndex: 0,
    });
    const res = (await DELETE(new Request("http://x"), { params })) as unknown as Mock;
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "stagesApi.cannotDeleteLastStage" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("an unexpected failure → 500 apiError.internalServerError with an admin alert", async () => {
    loadExistingPipeline.mockRejectedValue(new Error("db down"));
    const res = (await DELETE(new Request("http://x"), { params })) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "DELETE /api/tournaments/[id]/stages/[stageId]", status: 500 },
    });
  });
});
