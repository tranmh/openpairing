/**
 * Finding 14 (docs/plans/offline-single-binary.md): the offline profile's
 * local owner is an ADMIN with `isSystemAdmin: true`, never a SUPER_ADMIN.
 * Every SUPER_ADMIN-only API route refuses it.
 *
 * The routes are found by running them, not from a list: every `route.ts`
 * under src/app/api (found by listing the folders) is imported and each of
 * its handlers called as the owner — real database (PGlite, the owner made
 * by the real offline bootstrap), real `requireSuperAdmin`. Every other guard
 * of `@/lib/auth-helpers` stops the handler at once (a guard comes first in
 * every route, src/app/api/CLAUDE.md), so nothing behind a guard runs; the
 * few routes without any guard (public, internal) run on the throwaway
 * database with placeholder ids, with the network cut off. Each handler that
 * reaches `requireSuperAdmin` must get its 403 and answer it.
 *
 * The admin-user routes check the tier inline (a plain ADMIN may manage
 * ARBITER / PLAYER accounts but not create, promote, demote, reset or delete
 * an admin-tier account): driven below one by one. The MCP server's
 * `super_admin` tier is the same rule (`tierFailure`).
 */
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-offline-owner-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);
vi.stubEnv("ADMIN_EMAIL", "owner@laptop.test");

const state = vi.hoisted(() => ({
  ownerId: "",
  superAdminCalls: [] as { label: string; status: number | null }[],
  current: "",
  freeGuards: false,
}));

class StoppedAtGuard extends Error {
  constructor(readonly guard: string) {
    super(`stopped at ${guard}`);
  }
}

// NextAuth itself is not loaded (vitest cannot resolve its next/server import); the session is the owner's.
vi.mock("@/lib/auth", () => {
  const refuse = async () => new Response(null, { status: 404 });
  return { auth: vi.fn(async () => null), signIn: vi.fn(), signOut: vi.fn(), handlers: { GET: refuse, POST: refuse }, authConfig: {} };
});
vi.mock("@/lib/api-token/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-token/session")>()),
  resolveApiSession: async () => ({
    kind: "session",
    session: { user: { id: state.ownerId }, expires: "2099-01-01T00:00:00.000Z" },
    authKind: "cookie",
  }),
}));

vi.mock("@/lib/auth-helpers", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const wrapped: Record<string, unknown> = { ...actual };
  for (const [name, value] of Object.entries(actual)) {
    if (typeof value !== "function" || !name.startsWith("require")) continue;
    if (name === "requireSuperAdmin") {
      wrapped[name] = async (...args: unknown[]) => {
        const result = (await (value as (...a: unknown[]) => Promise<{ error?: Response }>)(...args)) ?? {};
        state.superAdminCalls.push({ label: state.current, status: result.error ? result.error.status : null });
        return result;
      };
    } else {
      wrapped[name] = async (...args: unknown[]) => {
        if (state.freeGuards) return (value as (...a: unknown[]) => unknown)(...args);
        throw new StoppedAtGuard(name);
      };
    }
  }
  return wrapped;
});

const { db } = await import("@/lib/db");
const { bootstrapAdmin } = await import("@/lib/bootstrap-admin");
const { tierFailure } = await import("@/lib/mcp/context");

const API_ROOT = path.join(process.cwd(), "src/app/api");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "__tests__" ? [] : routeFiles(full);
    return name === "route.ts" ? [full] : [];
  });
}

/** `[id]` → "x": every dynamic segment a placeholder (a catch-all gets one segment). */
const params = () => Promise.resolve(new Proxy({}, { get: (_t, key) => (key === "then" ? undefined : key === "nextauth" ? ["x"] : "x") }));

async function callWithTimeout(fn: () => Promise<unknown>, ms: number): Promise<unknown> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([fn(), new Promise((resolve) => (timer = setTimeout(() => resolve("timeout"), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  await bootstrapAdmin();
  const owner = await db.user.findFirstOrThrow({ where: { isSystemAdmin: true } });
  expect(owner).toMatchObject({ role: "ADMIN", email: "owner@laptop.test" });
  state.ownerId = owner.id;
}, 120_000);

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the offline owner and SUPER_ADMIN-only routes (finding 14)", () => {
  it("is refused by every route that calls requireSuperAdmin, found by running every route", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network cut off in this test");
    }));
    for (const level of ["error", "warn", "info"] as const) vi.spyOn(console, level).mockImplementation(() => {});
    const files = routeFiles(API_ROOT);
    expect(files.length).toBeGreaterThan(200);
    const answers = new Map<string, number | string>();
    for (const file of files) {
      const route = `/api/${path.relative(API_ROOT, path.dirname(file)).split(path.sep).join("/")}`;
      const mod = (await import(/* @vite-ignore */ file)) as Record<string, unknown>;
      for (const method of METHODS) {
        const handler = mod[method];
        if (typeof handler !== "function") continue;
        state.current = `${method} ${route}`;
        const before = state.superAdminCalls.length;
        const body = method === "GET" || method === "DELETE" ? undefined : "{}";
        const request = new Request(`http://localhost:3000${route.replace(/\[[^\]]+\]/g, "x")}`, {
          method,
          body,
          headers: { "content-type": "application/json" },
        });
        const res = await callWithTimeout(
          () => Promise.resolve((handler as (r: Request, c: unknown) => unknown)(request, { params: params() })).catch((e) => e),
          10_000,
        );
        if (state.superAdminCalls.length > before) {
          answers.set(state.current, res instanceof Response ? res.status : String(res));
        }
      }
    }
    const reached = state.superAdminCalls.map((c) => c.label);
    // Sanity floor (not the source of the list): the guard's known users are among them.
    expect(reached).toEqual(
      expect.arrayContaining([
        "GET /api/admin/system",
        "GET /api/admin/settings",
        "PUT /api/admin/settings",
        "POST /api/admin/jobs/backup-purge",
        "GET /api/admin/ingest-feeds",
      ]),
    );
    for (const call of state.superAdminCalls) expect(call, call.label).toMatchObject({ status: 403 });
    for (const [label, status] of answers) expect(status, label).toBe(403);
  }, 600_000);

  describe("admin-user routes (tier checked inline)", () => {
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
    const json = (method: string, url: string, body?: unknown) =>
      new Request(`http://localhost:3000${url}`, {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    let arbiterId = "";
    let adminId = "";

    beforeAll(async () => {
      state.freeGuards = true;
      arbiterId = (await db.user.create({ data: { email: "second@laptop.test", name: "Second", role: "ARBITER" } })).id;
      adminId = (await db.user.create({ data: { email: "other-admin@laptop.test", name: "Other", role: "ADMIN" } })).id;
    }, 60_000);
    afterAll(() => {
      state.freeGuards = false;
    });

    it("may not create an ADMIN or SUPER_ADMIN account", async () => {
      const { POST } = await import("@/app/api/admin/users/route");
      for (const role of ["ADMIN", "SUPER_ADMIN"]) {
        const res = (await POST(json("POST", "/api/admin/users", { email: `${role}@x.test`, name: "N", role }), {
          params: Promise.resolve({}),
        } as never)) as Response;
        expect(res.status, role).toBe(403);
      }
    }, 60_000);

    it("may not promote an arbiter into the admin tier, nor change or delete an admin", async () => {
      const { PATCH, DELETE } = await import("@/app/api/admin/users/[id]/route");
      expect(((await PATCH(json("PATCH", `/api/admin/users/${arbiterId}`, { role: "ADMIN" }), ctx(arbiterId))) as Response).status).toBe(403);
      expect(((await PATCH(json("PATCH", `/api/admin/users/${adminId}`, { role: "ARBITER" }), ctx(adminId))) as Response).status).toBe(403);
      expect(((await DELETE(json("DELETE", `/api/admin/users/${adminId}`), ctx(adminId))) as Response).status).toBe(403);
    }, 60_000);

    it("may not reset an admin's password", async () => {
      const { POST } = await import("@/app/api/admin/users/[id]/reset-password/route");
      expect(((await POST(json("POST", `/api/admin/users/${adminId}/reset-password`), ctx(adminId))) as Response).status).toBe(403);
    }, 60_000);

    it("(what it can do) creates a second arbiter with a temporary password", async () => {
      const { POST } = await import("@/app/api/admin/users/route");
      const res = (await POST(json("POST", "/api/admin/users", { email: "third@x.test", name: "Third", role: "ARBITER" }), {
        params: Promise.resolve({}),
      } as never)) as Response;
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({ tempPassword: expect.any(String) });
    }, 60_000);
  });

  it("the MCP server's super_admin tier refuses the owner's role", () => {
    const auth = { role: "ADMIN", scope: "READ_WRITE", allowDestructive: true } as never;
    expect(tierFailure(auth, "super_admin")).toBe("FORBIDDEN");
    expect(tierFailure(auth, "admin")).toBeNull();
  });
});
