import { z } from "zod";
import { ApiCallError } from "../api-client";
import { API_CATALOG } from "../api-catalog";
import { MAX_ROUTES_WITH_SCHEMAS, tools } from "../tools/escape-hatch";
import { TOKENS, binary, empty, json, makeCtx, resultJson, resultText, run, text, toolByName } from "./helpers";

const listApiRoutes = toolByName(tools, "list_api_routes");
const callApi = toolByName(tools, "call_api");

describe("escape-hatch tool definitions", () => {
  it("exports exactly list_api_routes and call_api, both tier public in the escape_hatch group", () => {
    expect(tools.map((t) => t.name)).toEqual(["list_api_routes", "call_api"]);
    for (const t of tools) {
      expect(t.tier).toBe("public");
      expect(t.group).toBe("escape_hatch");
      expect(t.rest).toEqual([]);
      expect(t.description.length).toBeLessThanOrEqual(400);
      expect(() => z.toJSONSchema(z.object(t.inputSchema as z.ZodRawShape), { io: "input" })).not.toThrow();
    }
  });
});

describe("list_api_routes", () => {
  it("lists the whole catalogue anonymously", async () => {
    const res = await run(listApiRoutes, {}, makeCtx());
    expect(res.isError).toBeFalsy();
    const body = resultJson(res) as { count: number; routes: Array<{ schema?: unknown }> };
    expect(body.count).toBe(API_CATALOG.length);
    expect(body.routes.every((r) => r.schema === undefined)).toBe(true);
  });

  it("filters and includes schemas for small result sets", async () => {
    const res = await run(listApiRoutes, { group: "teams", method: "POST", includeSchemas: true }, makeCtx());
    const body = resultJson(res) as { count: number; routes: Array<{ path: string; schema?: unknown }>; note?: string };
    expect(body.count).toBeGreaterThan(0);
    expect(body.note).toBeUndefined();
    expect(body.routes.find((r) => r.path === "/api/tournaments/{id}/teams")?.schema).toMatchObject({ type: "object" });
  });

  it("omits schemas with a note when too many routes match", async () => {
    expect(API_CATALOG.length).toBeGreaterThan(MAX_ROUTES_WITH_SCHEMAS);
    const body = resultJson(await run(listApiRoutes, { includeSchemas: true }, makeCtx())) as {
      routes: Array<{ schema?: unknown }>;
      note?: string;
    };
    expect(body.note).toMatch(/Schemas omitted/);
    expect(body.routes.every((r) => r.schema === undefined)).toBe(true);
  });
});

describe("call_api", () => {
  it("dispatches a public route anonymously and returns the JSON body", async () => {
    const ctx = makeCtx({
      responses: { "GET /api/public/tournaments/open-2026/standings.json": json({ standings: [] }) },
    });
    const res = await run(
      callApi,
      { method: "GET", path: "/api/public/tournaments/open-2026/standings.json", query: { round: 3 } },
      ctx,
    );
    expect(res.isError).toBeFalsy();
    expect(resultJson(res)).toEqual({ standings: [] });
    expect(ctx.calls).toEqual([
      expect.objectContaining({
        method: "GET",
        path: "/api/public/tournaments/open-2026/standings.json",
        query: { round: 3 },
        auth: null,
      }),
    ]);
    expect(ctx.calls[0]).not.toHaveProperty("body");
  });

  it("strips a trailing slash before dispatch", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { "GET /api/tournaments/t1": json({ id: "t1" }) } });
    await run(callApi, { method: "GET", path: "/api/tournaments/t1/" }, ctx);
    expect(ctx.calls[0]?.path).toBe("/api/tournaments/t1");
  });

  it("forwards body and files for writes", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { "POST /api/tournaments/trf-import": json({ id: "new" }, 201) },
    });
    const files = [{ field: "file", filename: "t.trf", contentType: "text/plain", base64: "MDEy" }];
    const res = await run(
      callApi,
      { method: "POST", path: "/api/tournaments/trf-import", body: { ratedFide: "true" }, files },
      ctx,
    );
    expect(res.isError).toBeFalsy();
    expect(ctx.calls[0]).toMatchObject({ method: "POST", body: { ratedFide: "true" }, files });
  });

  it("refuses an anonymous caller on a read route before dispatching", async () => {
    const ctx = makeCtx();
    const res = await run(callApi, { method: "GET", path: "/api/tournaments/t1" }, ctx);
    expect(res.isError).toBe(true);
    expect(res.structuredContent).toMatchObject({ code: "UNAUTHENTICATED", required: "read" });
    expect(ctx.calls).toHaveLength(0);
  });

  it("refuses a READ token on a write route", async () => {
    const ctx = makeCtx({ auth: "arbiterRead" });
    const res = await run(callApi, { method: "POST", path: "/api/tournaments/t1/rounds" }, ctx);
    expect(res.structuredContent).toMatchObject({ code: "FORBIDDEN", required: "write" });
    expect(ctx.calls).toHaveLength(0);
  });

  it("requires allowDestructive for destructive routes", async () => {
    const denied = makeCtx({ auth: "arbiterWrite" });
    const res = await run(callApi, { method: "DELETE", path: "/api/tournaments/t1/rounds/3" }, denied);
    expect(res.structuredContent).toMatchObject({ code: "FORBIDDEN", required: "destructive" });
    expect(denied.calls).toHaveLength(0);

    const allowed = makeCtx({
      auth: "arbiterDestructive",
      responses: { "DELETE /api/tournaments/t1/rounds/3": json({ ok: true }) },
    });
    const ok = await run(callApi, { method: "DELETE", path: "/api/tournaments/t1/rounds/3" }, allowed);
    expect(ok.isError).toBeFalsy();
    expect(allowed.calls).toHaveLength(1);
  });

  it("requires both the admin tier and allowDestructive for destructive admin routes", async () => {
    const arbiter = makeCtx({ auth: "arbiterDestructive" });
    const r1 = await run(callApi, { method: "DELETE", path: "/api/admin/users/u9" }, arbiter);
    expect(r1.structuredContent).toMatchObject({ code: "FORBIDDEN", required: "admin" });

    const adminNoDestructive = makeCtx({ auth: { ...TOKENS.admin, allowDestructive: false } });
    const r2 = await run(callApi, { method: "DELETE", path: "/api/admin/users/u9" }, adminNoDestructive);
    expect(r2.structuredContent).toMatchObject({ code: "FORBIDDEN", required: "destructive" });
    expect(adminNoDestructive.calls).toHaveLength(0);
  });

  it("lets a READ-scope admin token GET admin routes (role suffices for reads), but not mutate them", async () => {
    const adminRead = { ...TOKENS.admin, scope: "READ" as const, allowDestructive: false };
    const ctx = makeCtx({ auth: adminRead, responses: { "GET /api/admin/users": json({ users: [] }) } });
    const ok = await run(callApi, { method: "GET", path: "/api/admin/users" }, ctx);
    expect(ok.isError).toBeFalsy();
    expect(ctx.calls).toHaveLength(1);

    const post = await run(callApi, { method: "POST", path: "/api/admin/jobs/dwz-sync" }, ctx);
    expect(post.structuredContent).toMatchObject({ code: "FORBIDDEN", required: "admin" });
    expect(ctx.calls).toHaveLength(1);

    const superRead = makeCtx({
      auth: { ...TOKENS.superAdmin, scope: "READ" as const, allowDestructive: false },
      responses: { "GET /api/admin/system": json({ ok: 1 }) },
    });
    expect((await run(callApi, { method: "GET", path: "/api/admin/system" }, superRead)).isError).toBeFalsy();
    // A READ token of a non-admin still cannot read admin routes.
    const arbiterRead = makeCtx({ auth: "arbiterRead" });
    const denied = await run(callApi, { method: "GET", path: "/api/admin/users" }, arbiterRead);
    expect(denied.structuredContent).toMatchObject({ code: "FORBIDDEN", required: "admin" });
  });

  it("enforces super_admin routes", async () => {
    const admin = makeCtx({ auth: "admin" });
    const res = await run(callApi, { method: "GET", path: "/api/admin/system" }, admin);
    expect(res.structuredContent).toMatchObject({ code: "FORBIDDEN", required: "super_admin" });
    const sa = makeCtx({ auth: "superAdmin", responses: { "GET /api/admin/system": json({ ok: 1 }) } });
    expect((await run(callApi, { method: "GET", path: "/api/admin/system" }, sa)).isError).toBeFalsy();
  });

  it("refuses cookie-only routes even for the most privileged token", async () => {
    const ctx = makeCtx({ auth: "superAdmin" });
    for (const [method, path] of [
      ["POST", "/api/me/tokens"],
      ["POST", "/api/account/change-password"],
      ["POST", "/api/admin/users/u1/impersonate"],
      ["GET", "/api/auth/session"],
    ] as const) {
      const res = await run(callApi, { method, path }, ctx);
      expect(res.isError, `${method} ${path}`).toBe(true);
      expect(res.structuredContent).toMatchObject({ code: "cookieOnly" });
    }
    expect(ctx.calls).toHaveLength(0);
  });

  it("refuses excluded routes with their reason", async () => {
    const ctx = makeCtx({ auth: "superAdmin" });
    const res = await run(callApi, { method: "POST", path: "/api/rating-lists/dwz-sync" }, ctx);
    expect(res.isError).toBe(true);
    expect(res.structuredContent).toMatchObject({ code: "excludedRoute", reason: "duplicate" });
    const portal = await run(callApi, { method: "POST", path: "/api/public/tournaments/x/withdraw" }, ctx);
    expect(portal.structuredContent).toMatchObject({ code: "excludedRoute", reason: "portal-cookie" });
    const sse = await run(callApi, { method: "GET", path: "/api/admin/jobs/j1/stream" }, ctx);
    expect(sse.structuredContent).toMatchObject({ code: "excludedRoute", reason: "sse" });
    expect(ctx.calls).toHaveLength(0);
  });

  it("refuses unknown routes and wrong methods", async () => {
    const ctx = makeCtx({ auth: "superAdmin" });
    const unknown = await run(callApi, { method: "GET", path: "/api/does-not-exist" }, ctx);
    expect(unknown.structuredContent).toMatchObject({ code: "unknownRoute" });
    const wrong = await run(callApi, { method: "PUT", path: "/api/tournaments/t1/standings" }, ctx);
    expect(wrong.structuredContent).toMatchObject({ code: "methodNotAllowed", allowed: ["GET"] });
    expect(ctx.calls).toHaveLength(0);
  });

  it("refuses query strings in path, non-/api paths and traversal", async () => {
    const ctx = makeCtx({ auth: "superAdmin" });
    expect(
      (await run(callApi, { method: "GET", path: "/api/tournaments/t1/standings?round=2" }, ctx)).structuredContent,
    ).toMatchObject({ code: "invalidPath" });
    expect((await run(callApi, { method: "GET", path: "/health" }, ctx)).structuredContent).toMatchObject({
      code: "invalidPath",
    });
    expect(
      (await run(callApi, { method: "GET", path: "/api/public/../admin/system" }, ctx)).structuredContent,
    ).toMatchObject({ code: "unknownRoute" });
    expect(ctx.calls).toHaveLength(0);
  });

  it("refuses a body on GET", async () => {
    const ctx = makeCtx({ auth: "arbiterRead" });
    const res = await run(callApi, { method: "GET", path: "/api/tournaments/t1", body: { x: 1 } }, ctx);
    expect(res.structuredContent).toMatchObject({ code: "invalidBody" });
    expect(ctx.calls).toHaveLength(0);
  });

  it("passes REST errors through unchanged", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: {
        "POST /api/tournaments/t1/rounds": json({ error: "Round 2 is not complete", code: "ROUND_OPEN" }, 409),
      },
    });
    const res = await run(callApi, { method: "POST", path: "/api/tournaments/t1/rounds" }, ctx);
    expect(res.isError).toBe(true);
    expect(resultText(res)).toBe("HTTP 409: Round 2 is not complete");
    expect(res.structuredContent).toMatchObject({ status: 409, code: "ROUND_OPEN" });
  });

  it("maps a thrown ApiCallError (timeout, bad path) to an error result", async () => {
    const ctx = makeCtx({ auth: "arbiterRead" });
    ctx.callApi = async () => {
      throw new ApiCallError(504, "Request timed out", undefined, "timeout");
    };
    const res = await run(callApi, { method: "GET", path: "/api/tournaments/t1" }, ctx);
    expect(res.isError).toBe(true);
    expect(res.structuredContent).toMatchObject({ status: 504, code: "timeout" });
  });

  it("returns text, binary and empty bodies", async () => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: {
        "GET /api/tournaments/t1/export/trf": text("012 Open", "text/plain"),
        "GET /api/tournaments/t1/export/excel": binary("UEsDBA==", "application/vnd.ms-excel", "t.xlsx"),
        "DELETE /api/tournaments/t1/report-layouts/l1": empty(),
      },
    });
    expect(resultText(await run(callApi, { method: "GET", path: "/api/tournaments/t1/export/trf" }, ctx))).toBe("012 Open");
    const file = await run(callApi, { method: "GET", path: "/api/tournaments/t1/export/excel" }, ctx);
    expect(file.content[1]).toMatchObject({ type: "resource", resource: { blob: "UEsDBA==" } });
    expect(
      resultJson(await run(callApi, { method: "DELETE", path: "/api/tournaments/t1/report-layouts/l1" }, ctx)),
    ).toEqual({ ok: true, status: 204 });
  });

  it("attaches a JSON body as a file with accept=file", async () => {
    const ctx = makeCtx({
      auth: "arbiterRead",
      responses: { "GET /api/tournaments/t1/export/backup": json({ version: 1 }) },
    });
    const res = await run(callApi, { method: "GET", path: "/api/tournaments/t1/export/backup", accept: "file" }, ctx);
    expect(res.content[1]).toMatchObject({
      type: "resource",
      resource: { mimeType: "application/json", uri: "openpairing://files/backup.json" },
    });
    const blob = (res.content[1] as { resource: { blob: string } }).resource.blob;
    expect(JSON.parse(Buffer.from(blob, "base64").toString("utf8"))).toEqual({ version: 1 });
  });

  it("lets a token below the read tier reach /api/me routes but not tournament routes", async () => {
    const ctx = makeCtx({ auth: "player", responses: { "GET /api/me/profile": json({ id: "u_player" }) } });
    expect((await run(callApi, { method: "GET", path: "/api/me/profile" }, ctx)).isError).toBeFalsy();
    const denied = await run(callApi, { method: "GET", path: "/api/tournaments/t1" }, ctx);
    expect(denied.structuredContent).toMatchObject({ code: "FORBIDDEN", required: "read" });
  });
});
