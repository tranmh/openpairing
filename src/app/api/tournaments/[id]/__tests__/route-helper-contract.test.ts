/**
 * The three approved behaviour changes of the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md, batch B4b) for the
 * remaining `tournaments/[id]/**` routes:
 *
 *   1. an unexpected failure is a 500 that goes through `errorResponse`
 *      (admin alert keyed by the route label) — also for the handlers that
 *      had no try/catch at all (invite-token, walkin-slips);
 *   2. a malformed JSON body is 400 `apiError.invalidJson`, not 500;
 *   3. Zod `details` is the issues array (these routes sent `.flatten()`).
 *
 * Status codes, message keys and namespaces are otherwise unchanged and
 * pinned by the per-route suites.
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
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(),
  requireOwnerPermission: vi.fn(),
  assertEventAttachable: vi.fn(),
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn() }));
vi.mock("@/lib/backup-restore", () => ({ restoreTournamentFromBackup: vi.fn() }));
vi.mock("@/lib/images/service", () => ({ deleteAllTournamentImages: vi.fn() }));
vi.mock("@/lib/magic-link", () => ({ createWalkInToken: vi.fn() }));
vi.mock("@/lib/url/server-base-url", () => ({ getServerBaseUrl: () => "http://x" }));
vi.mock("@/lib/arbiter/upsert-alias", () => ({ upsertArbiterAlias: vi.fn(async () => undefined) }));

/**
 * `db.<model>.<method>(…)` and `db.$transaction(…)` resolve from `dbResults`
 * ("model.method" → value); anything not listed rejects, and `dbCall`
 * records every call so a test can assert nothing was written.
 */
const dbResults = new Map<string, unknown>();
const dbCall = vi.fn(async (key: string) => {
  if (dbResults.has(key)) return dbResults.get(key);
  throw new Error(`unexpected db call ${key}`);
});
vi.mock("@/lib/db", () => {
  const model = (name: string) =>
    new Proxy({}, { get: (_t, method: string) => () => dbCall(`${name}.${method}`) });
  return {
    db: new Proxy(
      {},
      {
        get: (_t, prop: string) =>
          prop === "$transaction" ? () => dbCall("$transaction") : model(prop),
      },
    ),
  };
});

import {
  requireConfigPermission,
  requireOwnerPermission,
  requireTournamentAccess,
  requireTournamentReadAccess,
  assertEventAttachable,
} from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import * as root from "../route";
import * as impactSummary from "../impact-summary/route";
import * as inviteToken from "../invite-token/route";
import * as opponentHistory from "../opponent-history/route";
import * as prizes from "../prizes/route";
import * as reportLayouts from "../report-layouts/route";
import * as reportLayout from "../report-layouts/[layoutId]/route";
import * as reset from "../reset/route";
import * as restore from "../restore/route";
import * as resultSubmissions from "../result-submissions/route";
import * as resultSubmission from "../result-submissions/[submissionId]/route";
import * as schedule from "../schedule/route";
import * as split from "../split/route";
import * as subgroups from "../subgroups/route";
import * as subgroup from "../subgroups/[subgroupId]/route";
import * as subgroupPlayers from "../subgroups/[subgroupId]/players/route";
import * as tiebreaks from "../tiebreaks/route";
import * as walkinSlips from "../walkin-slips/route";
import * as wamGroups from "../wam-groups/route";

type Res = { body: Record<string, unknown>; status: number };
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<unknown>;

const PARAMS = { id: "t1", layoutId: "l1", submissionId: "s1", subgroupId: "g1" };

function call(handler: unknown, json: () => unknown = () => ({})): Promise<Res> {
  const req = { url: "http://x/api?confirmSlug=slug", json: vi.fn(json) } as unknown as Request;
  return (handler as Handler)(req, { params: Promise.resolve(PARAMS) }) as Promise<Res>;
}

const malformed = () => Promise.reject(new SyntaxError("Unexpected end of JSON input"));

beforeEach(() => {
  vi.clearAllMocks();
  dbResults.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const ok = { permission: "OWNER", role: "ARBITER", access: "FULL", session: { user: { id: "u1" } } };
  vi.mocked(requireTournamentAccess).mockResolvedValue(ok as never);
  vi.mocked(requireTournamentReadAccess).mockResolvedValue(ok as never);
  vi.mocked(requireConfigPermission).mockResolvedValue(null);
  vi.mocked(requireOwnerPermission).mockResolvedValue(null);
  vi.mocked(assertEventAttachable).mockResolvedValue(null);
});

// [label, handler, read-tier guard?, expected 500 message]
const HANDLERS: [string, unknown, boolean, string][] = [
  ["GET /api/tournaments/[id]", root.GET, true, "common.internalServerError"],
  ["PUT /api/tournaments/[id]", root.PUT, false, "common.internalServerError"],
  ["DELETE /api/tournaments/[id]", root.DELETE, false, "common.internalServerError"],
  ["GET /api/tournaments/[id]/impact-summary", impactSummary.GET, true, "apiError.internalServerError"],
  ["POST /api/tournaments/[id]/invite-token", inviteToken.POST, false, "common.internalServerError"],
  ["DELETE /api/tournaments/[id]/invite-token", inviteToken.DELETE, false, "common.internalServerError"],
  ["GET /api/tournaments/[id]/opponent-history", opponentHistory.GET, true, "common.internalServerError"],
  ["GET /api/tournaments/[id]/prizes", prizes.GET, true, "common.internalServerError"],
  ["PUT /api/tournaments/[id]/prizes", prizes.PUT, false, "common.internalServerError"],
  ["GET /api/tournaments/[id]/report-layouts", reportLayouts.GET, true, "common.internalServerError"],
  ["POST /api/tournaments/[id]/report-layouts", reportLayouts.POST, false, "common.internalServerError"],
  ["GET /api/tournaments/[id]/report-layouts/[layoutId]", reportLayout.GET, true, "common.internalServerError"],
  ["PATCH /api/tournaments/[id]/report-layouts/[layoutId]", reportLayout.PATCH, false, "common.internalServerError"],
  ["DELETE /api/tournaments/[id]/report-layouts/[layoutId]", reportLayout.DELETE, false, "common.internalServerError"],
  ["POST /api/tournaments/[id]/reset", reset.POST, false, "common.internalServerError"],
  ["POST /api/tournaments/[id]/restore", restore.POST, false, "common.internalServerError"],
  ["GET /api/tournaments/[id]/result-submissions", resultSubmissions.GET, true, "apiError.internalServerError"],
  [
    "PATCH /api/tournaments/[id]/result-submissions/[submissionId]",
    resultSubmission.PATCH,
    false,
    "common.internalServerError",
  ],
  ["GET /api/tournaments/[id]/schedule", schedule.GET, true, "common.internalServerError"],
  ["PUT /api/tournaments/[id]/schedule", schedule.PUT, false, "common.internalServerError"],
  ["POST /api/tournaments/[id]/split", split.POST, false, "common.internalServerError"],
  ["GET /api/tournaments/[id]/subgroups", subgroups.GET, true, "common.internalServerError"],
  ["POST /api/tournaments/[id]/subgroups", subgroups.POST, false, "common.internalServerError"],
  ["PATCH /api/tournaments/[id]/subgroups/[subgroupId]", subgroup.PATCH, false, "common.internalServerError"],
  ["DELETE /api/tournaments/[id]/subgroups/[subgroupId]", subgroup.DELETE, false, "common.internalServerError"],
  [
    "PUT /api/tournaments/[id]/subgroups/[subgroupId]/players",
    subgroupPlayers.PUT,
    false,
    "common.internalServerError",
  ],
  ["GET /api/tournaments/[id]/tiebreaks", tiebreaks.GET, true, "common.internalServerError"],
  ["PUT /api/tournaments/[id]/tiebreaks", tiebreaks.PUT, false, "common.internalServerError"],
  ["POST /api/tournaments/[id]/walkin-slips", walkinSlips.POST, false, "apiError.internalServerError"],
  // wam-groups POST always answered its 500 with the thrown error's message.
  ["POST /api/tournaments/[id]/wam-groups", wamGroups.POST, false, "guard down"],
  ["DELETE /api/tournaments/[id]/wam-groups", wamGroups.DELETE, false, "common.internalServerError"],
];

describe("an unexpected failure → alerting 500", () => {
  test.each(HANDLERS)("%s", async (label, handler, readTier, message) => {
    const guard = readTier ? requireTournamentReadAccess : requireTournamentAccess;
    vi.mocked(guard).mockRejectedValue(new Error("guard down"));

    const res = await call(handler);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: message });
    expect(vi.mocked(notifyAdmin)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: label, status: 500 },
    });
  });
});

describe("malformed JSON body → 400 apiError.invalidJson, nothing written", () => {
  const writes = () =>
    dbCall.mock.calls
      .map(([key]) => key)
      .filter((key) => key === "$transaction" || /\.(create|update|delete)/.test(key));

  const CASES: [string, unknown, () => void][] = [
    ["PUT prizes", prizes.PUT, () => {}],
    ["POST report-layouts", reportLayouts.POST, () => {}],
    [
      "PATCH report-layouts/[layoutId]",
      reportLayout.PATCH,
      () => dbResults.set("reportLayout.findFirst", { id: "l1", reportType: "STANDINGS" }),
    ],
    ["POST restore", restore.POST, () => {}],
    ["PATCH result-submissions/[submissionId]", resultSubmission.PATCH, () => {}],
    ["PUT schedule", schedule.PUT, () => dbResults.set("tournament.findUnique", { rounds: 7 })],
    ["POST subgroups", subgroups.POST, () => {}],
    ["PATCH subgroups/[subgroupId]", subgroup.PATCH, () => {}],
    ["PUT subgroups/[subgroupId]/players", subgroupPlayers.PUT, () => {}],
    ["PUT tiebreaks", tiebreaks.PUT, () => {}],
    [
      "POST wam-groups",
      wamGroups.POST,
      () => dbResults.set("tournament.findUnique", { type: "WAM", status: "SETUP", boardCount: 4 }),
    ],
  ];

  test.each(CASES)("%s", async (_name, handler, setup) => {
    setup();
    const res = await call(handler, malformed);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidJson" });
    expect(notifyAdmin).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });
});

describe("Zod-invalid body → 400 with the issues array as details", () => {
  const CASES: [string, unknown, unknown, string][] = [
    ["PUT prizes", prizes.PUT, { prizes: "first" }, "apiError.invalidInput"],
    ["POST restore", restore.POST, { hello: "world" }, "tournamentApi.invalidBackupFormat"],
    ["POST subgroups", subgroups.POST, { name: "" }, "apiError.invalidInput"],
    ["PATCH subgroups/[subgroupId]", subgroup.PATCH, { name: "" }, "apiError.invalidInput"],
    ["PUT subgroups/[subgroupId]/players", subgroupPlayers.PUT, { playerIds: "p1" }, "apiError.invalidInput"],
  ];

  test.each(CASES)("%s", async (_name, handler, body, error) => {
    const res = await call(handler, () => body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(error);
    expect(Array.isArray(res.body.details)).toBe(true);
    expect((res.body.details as unknown[]).length).toBeGreaterThan(0);
  });

  test("PATCH result-submissions/[submissionId] keeps its details-less 400 apiError.invalidData", async () => {
    const res = await call(resultSubmission.PATCH, () => ({ action: "NOPE" }));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidData" });
  });
});
