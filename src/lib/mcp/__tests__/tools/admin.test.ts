import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { adminUserCreateSchema } from "@/lib/validations/admin-user";
import { ingestFeedCreateSchema } from "@/lib/validations/ingest-feed";
import { tools, ADMIN_JOBS, filterUsers, tailJobOutput } from "../../tools/admin";
import { requireToolAccess } from "../../context";
import { assertRegistryInvariants } from "../../registry";
import { API_CATALOG, findRoute } from "../../api-catalog";
import type { McpAuthInfo } from "../../types";
import { TOKENS, json, makeCtx, resultJson, run, toolByName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);

const ADMIN_READ: McpAuthInfo = { ...TOKENS.admin, tokenId: "tok_admin_r", scope: "READ", allowDestructive: false };
const ADMIN_NO_DESTRUCTIVE: McpAuthInfo = { ...TOKENS.admin, tokenId: "tok_admin_w", allowDestructive: false };
const SUPER_READ: McpAuthInfo = { ...TOKENS.superAdmin, tokenId: "tok_sa_r", scope: "READ", allowDestructive: false };

const READ_TOOLS = ["list_users", "list_jobs", "get_job", "get_system_status", "list_ingest_feeds"];

describe("admin tool definitions", () => {
  it("exposes the 15 admin tools", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "create_ingest_feed",
        "create_user",
        "delete_ingest_feed",
        "delete_user",
        "get_job",
        "get_system_status",
        "list_ingest_feeds",
        "list_jobs",
        "list_users",
        "purge_backups",
        "reset_user_password",
        "run_admin_job",
        "sync_ingest_feed",
        "update_ingest_feed",
        "update_user",
      ].sort(),
    );
    for (const t of tools) expect(t.group).toBe("admin");
  });

  it("satisfies the registry invariants", () => {
    expect(() => assertRegistryInvariants(tools)).not.toThrow();
  });

  it("maps every rest[] entry to a catalogue route that curates the tool, and vice versa", () => {
    for (const t of tools) {
      for (const r of t.rest) {
        const entry = findRoute(r.method, r.path);
        expect(entry, `${t.name} ${r.method} ${r.path}`).toBeDefined();
        expect(entry!.path).toBe(r.path);
        expect(entry!.curated).toContain(t.name);
      }
    }
    for (const e of API_CATALOG) {
      for (const name of e.curated ?? []) {
        const t = tools.find((x) => x.name === name);
        if (!t) continue;
        expect(t.rest.some((r) => r.method === e.method && r.path === e.path), `${name} ${e.method} ${e.path}`).toBe(true);
      }
    }
  });

  it("run_admin_job wraps the seven non-destructive job routes", () => {
    expect(tool("run_admin_job").rest.map((r) => r.path).sort()).toEqual(
      Object.values(ADMIN_JOBS).map((j) => j.path).sort(),
    );
    for (const j of Object.values(ADMIN_JOBS)) {
      const entry = findRoute("POST", j.path)!;
      expect(entry.curated).toContain("run_admin_job");
      expect(entry.destructive).toBe(false);
      expect(entry.tier).toBe("admin");
    }
  });

  it("marks every GET tool readOnlyHint and every destructive route destructiveHint", () => {
    for (const t of tools) {
      const allGet = t.rest.every((r) => r.method === "GET");
      expect(t.annotations?.readOnlyHint === true, t.name).toBe(allGet);
      const destructive = t.rest.some((r) => findRoute(r.method, r.path)?.destructive);
      if (destructive) expect(t.annotations?.destructiveHint, t.name).toBe(true);
    }
    expect(READ_TOOLS.every((n) => tool(n).annotations?.readOnlyHint === true)).toBe(true);
  });

  it("uses admin / super_admin tiers and the planned profiles", () => {
    const superAdmin = ["get_system_status", "purge_backups", "list_ingest_feeds", "create_ingest_feed", "update_ingest_feed", "delete_ingest_feed", "sync_ingest_feed"];
    const core = ["list_jobs", "get_job", "run_admin_job"];
    for (const t of tools) {
      expect(t.tier, t.name).toBe(superAdmin.includes(t.name) ? "super_admin" : "admin");
      expect(t.profile, t.name).toBe(core.includes(t.name) ? "core" : "full");
    }
  });

  it("reuses the lifted REST schemas", () => {
    expect(tool("create_user").inputSchema).toBe(adminUserCreateSchema);
    expect(tool("create_ingest_feed").inputSchema).toBe(ingestFeedCreateSchema);
  });
});

describe("tier gating", () => {
  it("read-only admin tools accept a READ-scope admin token; arbiters are refused", () => {
    for (const name of ["list_users", "list_jobs", "get_job"]) {
      expect(requireToolAccess({ auth: ADMIN_READ }, tool(name)), name).toBeNull();
      expect(requireToolAccess({ auth: TOKENS.arbiterDestructive }, tool(name))?.structuredContent, name).toMatchObject({
        code: "FORBIDDEN",
      });
    }
    expect(requireToolAccess({ auth: null }, tool("list_users"))?.structuredContent).toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("mutating admin tools need READ_WRITE", () => {
    for (const name of ["create_user", "update_user", "run_admin_job"]) {
      expect(requireToolAccess({ auth: ADMIN_READ }, tool(name)), name).not.toBeNull();
    }
    expect(requireToolAccess({ auth: ADMIN_NO_DESTRUCTIVE }, tool("run_admin_job"))).toBeNull();
  });

  it("user create/update/delete and reset_user_password also need allowDestructive (derived)", () => {
    for (const name of ["create_user", "update_user", "delete_user", "reset_user_password"]) {
      expect(tool(name).tier, name).toBe("admin");
      expect(tool(name).annotations?.destructiveHint, name).toBe(true);
      expect(requireToolAccess({ auth: ADMIN_NO_DESTRUCTIVE }, tool(name))?.structuredContent, name).toMatchObject({
        code: "FORBIDDEN",
        required: "destructive",
      });
      expect(requireToolAccess({ auth: TOKENS.admin }, tool(name)), name).toBeNull();
    }
  });

  it("super_admin tools refuse ADMIN; read-only ones accept a READ super-admin token", () => {
    for (const name of ["get_system_status", "list_ingest_feeds", "create_ingest_feed", "sync_ingest_feed"]) {
      expect(requireToolAccess({ auth: TOKENS.admin }, tool(name))?.structuredContent, name).toMatchObject({
        code: "FORBIDDEN",
        required: "super_admin",
      });
      expect(requireToolAccess({ auth: TOKENS.superAdmin }, tool(name)), name).toBeNull();
    }
    expect(requireToolAccess({ auth: SUPER_READ }, tool("get_system_status"))).toBeNull();
    expect(requireToolAccess({ auth: SUPER_READ }, tool("list_ingest_feeds"))).toBeNull();
    expect(requireToolAccess({ auth: SUPER_READ }, tool("create_ingest_feed"))).not.toBeNull();
    expect(
      requireToolAccess({ auth: { ...TOKENS.superAdmin, allowDestructive: false } }, tool("delete_ingest_feed"))
        ?.structuredContent,
    ).toMatchObject({ required: "destructive" });
  });
});

describe("users", () => {
  const USERS = {
    users: [
      { id: "u1", email: "anna@example.com", name: "Anna", role: "ADMIN" },
      { id: "u2", email: "bob@club.de", name: "Bob", role: "ARBITER" },
      { id: "u3", email: "carl@club.de", name: "Carl", role: "PLAYER" },
    ],
  };

  it("list_users GETs all users and filters client-side", async () => {
    const ctx = makeCtx({ auth: ADMIN_READ, responses: { "GET /api/admin/users": json(USERS) } });
    expect(resultJson(await run(tool("list_users"), {}, ctx))).toEqual(USERS);
    const r = await run(tool("list_users"), { search: "CLUB", role: "ARBITER" }, ctx);
    expect((resultJson(r) as typeof USERS).users.map((u) => u.id)).toEqual(["u2"]);
    expect(ctx.calls.every((c) => c.method === "GET" && c.path === "/api/admin/users" && !c.query)).toBe(true);
    expect(filterUsers({ nope: 1 }, { search: "x" })).toEqual({ nope: 1 });
  });

  it("create_user POSTs the body and returns tempPassword", async () => {
    const ctx = makeCtx({
      auth: "admin",
      responses: { "POST /api/admin/users": json({ user: { id: "u9" }, tempPassword: "tmp" }, 201) },
    });
    const body = { email: "new@example.com", name: "New", role: "ARBITER" };
    const r = await run(tool("create_user"), body, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: "/api/admin/users", body });
    expect(resultJson(r)).toEqual({ user: { id: "u9" }, tempPassword: "tmp" });
  });

  it("create_user passes the privilege-escalation 403 through", async () => {
    const ctx = makeCtx({ auth: "admin", responses: { "POST /api/admin/users": json({ error: "Forbidden" }, 403) } });
    const r = await run(tool("create_user"), { email: "x@example.com", name: "X", role: "SUPER_ADMIN" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 403, error: "Forbidden" });
  });

  it("update_user PATCHes name/role without the id", async () => {
    const ctx = makeCtx({ auth: "admin", responses: { "PATCH /api/admin/users/u2": json({ user: { id: "u2" } }) } });
    await run(tool("update_user"), { userId: "u2", role: "PLAYER" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "PATCH", path: "/api/admin/users/u2" });
    expect(ctx.calls[0].body).toEqual({ role: "PLAYER" });
  });

  it("delete_user DELETEs and passes a 400 through", async () => {
    const ctx = makeCtx({
      auth: "admin",
      responses: { "DELETE /api/admin/users/u1": json({ error: "Cannot delete yourself" }, 400) },
    });
    const r = await run(tool("delete_user"), { userId: "u1" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "DELETE", path: "/api/admin/users/u1" });
    expect(ctx.calls[0].body).toBeUndefined();
    expect(r.structuredContent).toMatchObject({ status: 400, error: "Cannot delete yourself" });
  });

  it("reset_user_password POSTs without a body", async () => {
    const ctx = makeCtx({
      auth: "admin",
      responses: {
        "POST /api/admin/users/u3/reset-password": json({ email: "carl@club.de", smtpConfigured: true, fallbackUrl: null }),
      },
    });
    const r = await run(tool("reset_user_password"), { userId: "u3" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: "/api/admin/users/u3/reset-password" });
    expect(ctx.calls[0].body).toBeUndefined();
    expect(resultJson(r)).toMatchObject({ smtpConfigured: true });
  });
});

describe("jobs", () => {
  it("list_jobs forwards kind and limit", async () => {
    const ctx = makeCtx({ auth: ADMIN_READ, responses: { "GET /api/admin/jobs": json({ runs: [] }) } });
    await run(tool("list_jobs"), { kind: "FIDE_SYNC", limit: 5 }, ctx);
    await run(tool("list_jobs"), {}, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "GET", path: "/api/admin/jobs", query: { kind: "FIDE_SYNC", limit: 5 } });
    expect(ctx.calls[1].query).toEqual({});
  });

  it("get_job returns the output tail unless verbose", async () => {
    const output = Array.from({ length: 300 }, (_, i) => `line ${i + 1}`).join("\n");
    const run1 = { id: "j1", status: "SUCCESS", output };
    const ctx = makeCtx({ auth: ADMIN_READ, responses: { "GET /api/admin/jobs/j1": json(run1) } });

    const tail = resultJson(await run(tool("get_job"), { jobId: "j1" }, ctx)) as Record<string, unknown>;
    expect(tail.outputTruncated).toBe(true);
    expect(tail.outputTotalLines).toBe(300);
    expect((tail.output as string).split("\n")).toHaveLength(200);
    expect((tail.output as string).endsWith("line 300")).toBe(true);

    const short = resultJson(await run(tool("get_job"), { jobId: "j1", tailLines: 2 }, ctx)) as Record<string, unknown>;
    expect(short.output).toBe("line 299\nline 300");

    expect(resultJson(await run(tool("get_job"), { jobId: "j1", verbose: true }, ctx))).toEqual(run1);
    expect(ctx.calls.every((c) => c.path === "/api/admin/jobs/j1")).toBe(true);
  });

  it("tailJobOutput leaves short or odd payloads alone", () => {
    expect(tailJobOutput({ output: "a\nb" }, 5)).toEqual({ output: "a\nb" });
    expect(tailJobOutput(null, 5)).toBeNull();
    expect(tailJobOutput({ output: 1 }, 5)).toEqual({ output: 1 });
  });

  it("get_job passes a 404 through", async () => {
    const ctx = makeCtx({ auth: ADMIN_READ });
    const r = await run(tool("get_job"), { jobId: "missing" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 404 });
  });
});

describe("run_admin_job", () => {
  it.each([
    ["dwz-sync", "/api/admin/jobs/dwz-sync"],
    ["db-backup", "/api/admin/jobs/db-backup"],
    ["clubs-refresh", "/api/admin/clubs/refresh"],
    ["rankings-refresh", "/api/admin/rankings/refresh"],
    ["milestones-backfill", "/api/admin/milestones/backfill"],
  ] as const)("%s → POST %s without a body", async (kind, path) => {
    const ctx = makeCtx({ auth: "admin", responses: { [`POST ${path}`]: json({ id: "job1" }, 202) } });
    const r = await run(tool("run_admin_job"), { kind }, ctx);
    expect(ctx.calls).toEqual([expect.objectContaining({ method: "POST", path })]);
    expect(ctx.calls[0].body).toBeUndefined();
    expect(resultJson(r)).toEqual({ id: "job1" });
  });

  it("fide-sync sends options.fideSync as the body", async () => {
    const ctx = makeCtx({ auth: "admin", responses: { "POST /api/admin/jobs/fide-sync": json({ id: "j2" }, 202) } });
    await run(tool("run_admin_job"), { kind: "fide-sync", options: { fideSync: { type: "FIDE_RAPID" } } }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: "/api/admin/jobs/fide-sync", body: { type: "FIDE_RAPID" } });
  });

  it("fide-sync without a list type is refused before REST", async () => {
    const ctx = makeCtx({ auth: "admin" });
    const r = await run(tool("run_admin_job"), { kind: "fide-sync" }, ctx);
    expect(ctx.calls).toHaveLength(0);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ code: "invalidOptions" });
  });

  it("percentiles-backfill sends {} by default and forwards recompute/until", async () => {
    const path = "/api/admin/percentiles/backfill";
    const ctx = makeCtx({ auth: "admin", responses: { [`POST ${path}`]: json({ months: 3 }) } });
    await run(tool("run_admin_job"), { kind: "percentiles-backfill" }, ctx);
    await run(
      tool("run_admin_job"),
      { kind: "percentiles-backfill", options: { percentilesBackfill: { recompute: true, until: "2026-01-01" } } },
      ctx,
    );
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path, body: {} });
    expect(ctx.calls[1].body).toEqual({ recompute: true, until: "2026-01-01" });
  });

  it("percentiles-backfill rejects an unparseable until", async () => {
    const ctx = makeCtx({ auth: "admin" });
    const r = await run(
      tool("run_admin_job"),
      { kind: "percentiles-backfill", options: { percentilesBackfill: { until: "not a date" } } },
      ctx,
    );
    expect(ctx.calls).toHaveLength(0);
    expect(r.structuredContent).toMatchObject({ code: "invalidOptions" });
  });

  it("backup-purge is not a run_admin_job kind", () => {
    expect(Object.keys(ADMIN_JOBS)).not.toContain("backup-purge");
    expect(tool("run_admin_job").rest.map((r) => r.path)).not.toContain("/api/admin/jobs/backup-purge");
  });

  it("passes a REST 500 through", async () => {
    const ctx = makeCtx({
      auth: "admin",
      responses: { "POST /api/admin/clubs/refresh": json({ error: "Internal server error" }, 500) },
    });
    const r = await run(tool("run_admin_job"), { kind: "clubs-refresh" }, ctx);
    expect(r.structuredContent).toMatchObject({ status: 500 });
  });
});

describe("purge_backups", () => {
  const path = "/api/admin/jobs/backup-purge";

  it("maps to the destructive super_admin route", () => {
    const t = tool("purge_backups");
    expect(t.tier).toBe("super_admin");
    expect(t.rest).toEqual([{ method: "POST", path }]);
    expect(findRoute("POST", path)?.curated).toContain("purge_backups");
    expect(findRoute("POST", path)?.destructive).toBe(true);
  });

  it("needs SUPER_ADMIN and allowDestructive via requireToolAccess", async () => {
    const t = tool("purge_backups");
    const adminCtx = makeCtx({ auth: "admin" });
    expect(requireToolAccess(adminCtx, t)?.structuredContent).toMatchObject({ code: "FORBIDDEN", required: "super_admin" });
    const noDestructive = makeCtx({ auth: { ...TOKENS.superAdmin, allowDestructive: false } });
    expect(requireToolAccess(noDestructive, t)?.structuredContent).toMatchObject({ code: "FORBIDDEN", required: "destructive" });
    const ok = makeCtx({ auth: "superAdmin", responses: { [`POST ${path}`]: json({ id: "j3" }, 202) } });
    expect(requireToolAccess(ok, t)).toBeNull();
    const r = await run(t, {}, ok);
    expect(ok.calls[0]).toMatchObject({ method: "POST", path });
    expect(resultJson(r)).toEqual({ id: "j3" });
  });
});

describe("system + ingest feeds", () => {
  it("get_system_status GETs /api/admin/system", async () => {
    const ctx = makeCtx({ auth: SUPER_READ, responses: { "GET /api/admin/system": json({ db: { ok: true } }) } });
    const r = await run(tool("get_system_status"), {}, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "GET", path: "/api/admin/system" });
    expect(resultJson(r)).toEqual({ db: { ok: true } });
  });

  it("list / create / update / delete / sync map to the feed routes", async () => {
    const ctx = makeCtx({
      auth: "superAdmin",
      responses: {
        "GET /api/admin/ingest-feeds": json({ feeds: [] }),
        "POST /api/admin/ingest-feeds": json({ feed: { id: "f1" } }, 201),
        "PATCH /api/admin/ingest-feeds/f1": json({ feed: { id: "f1" } }),
        "DELETE /api/admin/ingest-feeds/f1": json({ ok: true }),
        "POST /api/admin/ingest-feeds/f1/sync": json({ jobId: "j9" }, 202),
      },
    });
    await run(tool("list_ingest_feeds"), {}, ctx);
    const create = { source: "LICHESS", ref: "abc", mode: "SINGLE", status: "PAUSED", intervalMinutes: 60 };
    await run(tool("create_ingest_feed"), create, ctx);
    await run(tool("update_ingest_feed"), { feedId: "f1", status: "ACTIVE" }, ctx);
    await run(tool("delete_ingest_feed"), { feedId: "f1" }, ctx);
    const sync = await run(tool("sync_ingest_feed"), { feedId: "f1" }, ctx);

    expect(ctx.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET /api/admin/ingest-feeds",
      "POST /api/admin/ingest-feeds",
      "PATCH /api/admin/ingest-feeds/f1",
      "DELETE /api/admin/ingest-feeds/f1",
      "POST /api/admin/ingest-feeds/f1/sync",
    ]);
    // run() parses args like the SDK, so the create schema's defaults are filled in.
    expect(ctx.calls[1].body).toEqual({
      ...create,
      publishOnIngest: false,
      ratedFide: false,
      ratedNational: false,
    });
    expect(ctx.calls[2].body).toEqual({ status: "ACTIVE" });
    expect(ctx.calls[3].body).toBeUndefined();
    expect(ctx.calls[4].body).toBeUndefined();
    expect(resultJson(sync)).toEqual({ jobId: "j9" });
  });

  it("passes a feed 404 through", async () => {
    const ctx = makeCtx({
      auth: "superAdmin",
      responses: { "POST /api/admin/ingest-feeds/nope/sync": json({ error: "Not found" }, 404) },
    });
    const r = await run(tool("sync_ingest_feed"), { feedId: "nope" }, ctx);
    expect(r.structuredContent).toMatchObject({ status: 404, error: "Not found" });
  });
});
