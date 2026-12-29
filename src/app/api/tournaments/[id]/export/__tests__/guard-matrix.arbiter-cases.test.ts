/**
 * What an arbiter reads and downloads while the event runs, guard by guard
 * (A24): standings, the Excel / TRF / DWZ / SWT / rating-report exports, the
 * late-entry preview. An anonymous caller, a PLAYER, a missing tournament get
 * the guard's answer untouched with no DB access; a foreign arbiter may read
 * every one of them (read guard, the mutation guard never consulted) — except
 * the full backup download, which carries personal data and stays behind the
 * mutation guard.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
      headers: new Headers(),
    })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
  getLocale: vi.fn(async () => "en"),
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(),
  requireOwnerPermission: vi.fn(async () => null),
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ARBITER" || role === "ADMIN" || role === "SUPER_ADMIN",
}));

const dbCalls: string[] = [];
function dbProxy(path: string): unknown {
  return new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "then") return undefined;
      return dbProxy(`${path}.${String(prop)}`);
    },
    apply() {
      dbCalls.push(path);
      throw new Error(`unexpected DB call ${path}`);
    },
  });
}
vi.mock("@/lib/db", () => ({ db: dbProxy("db") }));

import {
  requireConfigPermission,
  requireTournamentAccess,
  requireTournamentReadAccess,
} from "@/lib/auth-helpers";

const mockAccess = vi.mocked(requireTournamentAccess);
const mockRead = vi.mocked(requireTournamentReadAccess);
const mockConfig = vi.mocked(requireConfigPermission);

type Res = { body: { error?: string }; status: number };
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<unknown>;

type Spec = {
  label: string;
  load: () => Promise<Record<string, unknown>>;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  kind: "read" | "mutation";
  config?: boolean;
  body?: string;
};

const SPECS: Spec[] = [
  { label: "GET standings", load: () => import("../../standings/route"), method: "GET", kind: "read" },
  { label: "GET export/excel", load: () => import("../excel/route"), method: "GET", kind: "read" },
  { label: "GET export/trf", load: () => import("../trf/route"), method: "GET", kind: "read" },
  { label: "GET export/dwz", load: () => import("../dwz/route"), method: "GET", kind: "read" },
  { label: "GET export/swt", load: () => import("../swt/route"), method: "GET", kind: "read" },
  { label: "GET export/rating-report", load: () => import("../rating-report/route"), method: "GET", kind: "read" },
  { label: "GET export/backup (owner data)", load: () => import("../backup/route"), method: "GET", kind: "mutation" },
  { label: "GET late-entry preview", load: () => import("../../late-entry/route"), method: "GET", kind: "read" },
];

async function call(spec: Spec): Promise<Res> {
  const mod = await spec.load();
  const handler = mod[spec.method] as Handler;
  expect(typeof handler).toBe("function");
  const init: RequestInit = { method: spec.method };
  if (spec.body !== undefined && spec.method !== "GET") {
    init.body = spec.body;
    init.headers = { "Content-Type": "application/json" };
  }
  const req = new Request(`http://localhost/api/tournaments/t1/export`, init);
  const params: Record<string, string> = { id: "t1" };
  return (await handler(req, { params: Promise.resolve(params) })) as Res;
}

function guardError(status: number, error: string) {
  return { error: { body: { error }, status, headers: new Headers() } } as never;
}

const owner = {
  session: { user: { id: "owner", role: "ARBITER" } },
  tournament: { id: "t1", createdById: "owner" },
  permission: "OWNER",
  role: "ARBITER",
} as never;

beforeEach(() => {
  vi.clearAllMocks();
  dbCalls.length = 0;
  mockAccess.mockResolvedValue(owner);
  mockRead.mockResolvedValue({ ...(owner as object), access: "OWNER" } as never);
  mockConfig.mockImplementation(async (permission: string) =>
    permission === "OPERATIONS"
      ? ({ body: { error: "requiresFullAccess" }, status: 403, headers: new Headers() } as never)
      : null,
  );
});

describe.each(SPECS)("$label", (spec) => {
  const guard = () => (spec.kind === "read" ? mockRead : mockAccess);

  it("anonymous caller: the guard's 401 is answered untouched, no DB access", async () => {
    guard().mockResolvedValue(guardError(401, "unauthorized"));
    const res = await call(spec);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "unauthorized" });
    expect(dbCalls).toEqual([]);
  });

  it("a PLAYER account: 403 forbidden, no DB access", async () => {
    guard().mockResolvedValue(guardError(403, "forbidden"));
    const res = await call(spec);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("forbidden");
    expect(dbCalls).toEqual([]);
  });

  it("a tournament that does not exist: the guard's 404, no DB access", async () => {
    guard().mockResolvedValue(guardError(404, "notFound"));
    const res = await call(spec);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("notFound");
    expect(dbCalls).toEqual([]);
  });

  it("the guard is asked about this tournament's id", async () => {
    guard().mockResolvedValue(guardError(401, "unauthorized"));
    await call(spec);
    expect(guard()).toHaveBeenCalledWith("t1");
  });

  if (spec.kind === "mutation") {
    it("a foreign arbiter (read-only) is refused 403: the read guard never authorizes a mutation", async () => {
      mockRead.mockResolvedValue({ ...(owner as object), access: "READ_ONLY" } as never);
      mockAccess.mockResolvedValue(guardError(403, "forbidden"));
      const res = await call(spec);
      expect(res.status).toBe(403);
      expect(mockRead).not.toHaveBeenCalled();
      expect(dbCalls).toEqual([]);
    });
  } else {
    it("a foreign arbiter (read-only) passes the read guard; the mutation guard is never consulted", async () => {
      mockRead.mockResolvedValue({ ...(owner as object), access: "READ_ONLY" } as never);
      mockAccess.mockResolvedValue(guardError(403, "forbidden"));
      const res = await call(spec);
      // Past the guard: a DB read answers (here: the strict DB stub), never
      // the mutation guard's 403.
      expect(res.status).not.toBe(403);
      expect(mockAccess).not.toHaveBeenCalled();
      expect(mockRead).toHaveBeenCalledWith("t1");
    });
  }

  if (spec.config) {
    it("an OPERATIONS collaborator is refused 403 requiresFullAccess before any DB access", async () => {
      mockAccess.mockResolvedValue({ ...(owner as object), permission: "OPERATIONS" } as never);
      const res = await call(spec);
      expect(res.status).toBe(403);
      expect(res.body.error).toBe("requiresFullAccess");
      expect(dbCalls).toEqual([]);
    });
  }

});
