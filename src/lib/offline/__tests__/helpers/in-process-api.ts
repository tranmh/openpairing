/**
 * The e2e `ApiDriver` (e2e/drivers/api-driver.ts) run in-process: a fake
 * Playwright `APIRequestContext` that dispatches each request to the route
 * handler under src/app/api by its path, so the sync tests drive a
 * tournament through the REAL routes and lib writers (round generation,
 * result entry, late entry, pairing edits, deletion, conversion) on the
 * database `@/lib/db` points at, reusing the e2e data builders.
 *
 * The test file mocks `@/lib/auth` (the signed-in user), `next/cache` and
 * `next/headers`; everything else is real.
 */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import type { APIRequestContext } from "@playwright/test";
import { ApiDriver } from "../../../../../e2e/drivers/api-driver";

const API_ROOT = path.resolve(__dirname, "../../../../app/api");

/** The route file of `pathname` and its dynamic params, by walking src/app/api. */
export function resolveRoute(pathname: string): { file: string; params: Record<string, string | string[]> } {
  const segments = pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const params: Record<string, string | string[]> = {};
  let dir = API_ROOT;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (existsSync(path.join(dir, seg)) && !seg.startsWith("[")) {
      dir = path.join(dir, seg);
      continue;
    }
    const entries = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
    const catchAll = entries.find((e) => /^\[\.\.\.\w+\]$/.test(e.name));
    const dynamic = entries.find((e) => /^\[\w+\]$/.test(e.name));
    if (dynamic) {
      params[dynamic.name.slice(1, -1)] = seg;
      dir = path.join(dir, dynamic.name);
    } else if (catchAll) {
      params[catchAll.name.slice(4, -1)] = segments.slice(i);
      dir = path.join(dir, catchAll.name);
      break;
    } else {
      throw new Error(`no route for ${pathname} (at ${seg})`);
    }
  }
  const file = path.join(dir, "route.ts");
  if (!existsSync(file)) throw new Error(`no route.ts for ${pathname}`);
  return { file, params };
}

type Handler = (req: Request, ctx: { params: Promise<Record<string, string | string[]>> }) => Promise<Response>;

/** One in-process request; answers the route's Response. */
export async function callRoute(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
  const u = new URL(url, "http://localhost");
  const { file, params } = resolveRoute(u.pathname);
  const mod = (await import(/* @vite-ignore */ file)) as Record<string, Handler | undefined>;
  const handler = mod[method];
  if (!handler) return new Response(null, { status: 405 });
  const init: RequestInit = { method, headers: { "content-type": "application/json", ...headers } };
  if (body !== undefined && method !== "GET") init.body = JSON.stringify(body);
  const { NextRequest } = await import("next/server");
  return handler(new NextRequest(u, init as never), { params: Promise.resolve(params) });
}

function apiResponse(res: Response, text: string) {
  return {
    ok: () => res.ok,
    status: () => res.status,
    json: async () => JSON.parse(text),
    text: async () => text,
    body: async () => Buffer.from(text),
    headers: () => {
      const out: Record<string, string> = {};
      res.headers.forEach((value, key) => (out[key] = value));
      return out;
    },
  };
}

/** The subset of APIRequestContext the ApiDriver uses. */
export function inProcessRequestContext(): APIRequestContext {
  const send = (method: string) => async (url: string, opts: { data?: unknown; headers?: Record<string, string> } = {}) => {
    const res = await callRoute(method, url, opts.data, opts.headers);
    return apiResponse(res, await res.text());
  };
  return {
    get: send("GET"),
    post: send("POST"),
    put: send("PUT"),
    patch: send("PATCH"),
    delete: send("DELETE"),
  } as unknown as APIRequestContext;
}

/** An ApiDriver whose requests run the route handlers in this process. */
export function inProcessDriver(): ApiDriver {
  return new ApiDriver(inProcessRequestContext(), "http://localhost");
}
