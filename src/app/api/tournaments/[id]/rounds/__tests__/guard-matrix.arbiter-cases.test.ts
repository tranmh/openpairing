/**
 * The arbiter's round routes, guard by guard (A24). Every handler under
 * `rounds/**` an arbiter's browser calls while the event runs:
 *
 * - an anonymous caller, a PLAYER, a missing tournament: the guard's answer
 *   is returned untouched and nothing is read from or written to the DB;
 * - a foreign arbiter (read-only on every tournament) may call the GETs and
 *   none of the mutations: a mutation never consults the read guard;
 * - an OPERATIONS collaborator is refused where the change is config-level
 *   (the colour swap rewrites the record of a round);
 * - a malformed round number in the URL answers 400 invalidRoundNumber
 *   before the DB is touched — "1.5" must not address round 1, a number past
 *   the int4 column must not reach Prisma as a 500.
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
  hasRound: boolean;
  config?: boolean;
  body?: string;
  /** The body is validated before the round is read (an invalid body answers first). */
  bodyFirst?: boolean;
};

const SPECS: Spec[] = [
  { label: "GET round", load: () => import("../[roundNumber]/route"), method: "GET", kind: "read", hasRound: true },
  { label: "PATCH round (results / reopen / force-complete / lineup)", load: () => import("../[roundNumber]/route"), method: "PATCH", kind: "mutation", hasRound: true, body: '{"results":[]}' },
  { label: "DELETE round", load: () => import("../[roundNumber]/route"), method: "DELETE", kind: "mutation", hasRound: true },
  { label: "PATCH pairings (manual editor save)", load: () => import("../[roundNumber]/pairings/route"), method: "PATCH", kind: "mutation", hasRound: true, body: "{}" },
  { label: "POST swap-colors", load: () => import("../[roundNumber]/pairings/swap-colors/route"), method: "POST", kind: "mutation", hasRound: true, config: true, body: '{"pairingId":"p1"}' },
  { label: "POST regenerate", load: () => import("../[roundNumber]/regenerate/route"), method: "POST", kind: "mutation", hasRound: true },
  { label: "GET exclusions", load: () => import("../[roundNumber]/exclusions/route"), method: "GET", kind: "read", hasRound: true },
  { label: "PUT exclusions", load: () => import("../[roundNumber]/exclusions/route"), method: "PUT", kind: "mutation", hasRound: true, body: '{"playerIds":[]}' },
  { label: "POST fill-random", load: () => import("../[roundNumber]/fill-random/route"), method: "POST", kind: "mutation", hasRound: true, body: "{}" },
  { label: "PUT starting-position", load: () => import("../[roundNumber]/starting-position/route"), method: "PUT", kind: "mutation", hasRound: true, body: "{}", bodyFirst: true },
  { label: "PATCH team-pairings", load: () => import("../[roundNumber]/team-pairings/route"), method: "PATCH", kind: "mutation", hasRound: true, body: "{}" },
  { label: "POST resolve-tied-match", load: () => import("../[roundNumber]/resolve-tied-match/route"), method: "POST", kind: "mutation", hasRound: true, body: '{"slotNumber":1,"winnerId":"p1"}' },
  { label: "POST generate", load: () => import("../route"), method: "POST", kind: "mutation", hasRound: false },
  { label: "GET readiness", load: () => import("../next/readiness/route"), method: "GET", kind: "read", hasRound: false },
];

async function call(spec: Spec, roundNumber = "1"): Promise<Res> {
  const mod = await spec.load();
  const handler = mod[spec.method] as Handler;
  expect(typeof handler).toBe("function");
  const init: RequestInit = { method: spec.method };
  if (spec.body !== undefined && spec.method !== "GET") {
    init.body = spec.body;
    init.headers = { "Content-Type": "application/json" };
  }
  const req = new Request(`http://localhost/api/tournaments/t1/rounds/${roundNumber}`, init);
  const params: Record<string, string> = { id: "t1" };
  if (spec.hasRound) params.roundNumber = roundNumber;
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
      const res = await call(spec, "abc");
      // Past the guard: either the round-number check or a DB read answers,
      // never the mutation guard's 403.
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

  if (spec.hasRound) {
    it.each([
      ["0", "round 0 does not exist"],
      ["-1", "negative"],
      ["abc", "not a number"],
      ["1.5", "a decimal must not address round 1"],
      ["2abc", "trailing garbage must not address round 2"],
      ["1e2", "exponent notation must not address round 1"],
      ["0x10", "hex must not be read"],
      ["+3", "a signed number is not a URL round number"],
      [" 1", "leading space"],
      ["99999999999", "past the int4 column: never a Prisma 500"],
      ["9007199254740993", "past the safe-integer range"],
    ])("round %j (%s) → 400 invalidRoundNumber, no DB access", async (raw) => {
      const res = await call(spec, raw);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("invalidRoundNumber");
      expect(dbCalls).toEqual([]);
    });

    it("the largest int4 round number passes the parser (then the DB is asked)", async () => {
      const res = await call(spec, "2147483647");
      expect(res.body.error).not.toBe("invalidRoundNumber");
      if (spec.bodyFirst) expect(res.status).toBe(400);
      else expect(dbCalls.length).toBeGreaterThan(0);
    });

    it("an unauthenticated caller with a malformed round number gets 401, not 400 (guard first)", async () => {
      guard().mockResolvedValue(guardError(401, "unauthorized"));
      const res = await call(spec, "abc");
      expect(res.status).toBe(401);
    });
  }
});
