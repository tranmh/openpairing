/**
 * The binary's local sync routes `/api/offline/local/*` (Phase 3b, B): they
 * do not exist outside the offline profile (empty 404, before any guard or
 * work), and in it the local-owner guard's refusal is the answer. The
 * behaviour behind them runs in binary-sync.integration.test.ts and the
 * `--driver sync` e2e.
 */
vi.mock("next/server", () => {
  class NextResponse extends Response {
    static json(body: unknown, init?: ResponseInit) {
      return new Response(JSON.stringify(body), { ...init, headers: { "content-type": "application/json" } });
    }
  }
  return { NextResponse };
});

const guard = vi.hoisted(() => ({ calls: 0, result: {} as object }));
vi.mock("@/lib/auth-helpers", () => ({
  requireAdmin: vi.fn(async () => {
    guard.calls++;
    return guard.result;
  }),
}));
const work = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/lib/offline/binary-sync", () =>
  new Proxy(
    {},
    {
      get: (_t, name) => (name === "then" ? undefined : () => {
        work.calls++;
        throw new Error("no work expected");
      }),
    },
  ),
);

import * as connection from "@/app/api/offline/local/connection/route";
import * as remote from "@/app/api/offline/local/remote/route";
import * as sync from "@/app/api/offline/local/sync/route";
import * as ratingLists from "@/app/api/offline/local/rating-lists/route";

type Handler = (r: Request, c: { params: Promise<object> }) => Promise<Response>;
const CASES: [string, string, Handler][] = [
  ["GET", "connection", connection.GET as Handler],
  ["PUT", "connection", connection.PUT as Handler],
  ["DELETE", "connection", connection.DELETE as Handler],
  ["GET", "remote", remote.GET as Handler],
  ["GET", "sync", sync.GET as Handler],
  ["POST", "sync", sync.POST as Handler],
  ["GET", "rating-lists", ratingLists.GET as Handler],
  ["POST", "rating-lists", ratingLists.POST as Handler],
  ["DELETE", "rating-lists", ratingLists.DELETE as Handler],
];

const call = (method: string, path: string, handler: Handler) =>
  handler(
    new Request(`http://localhost/api/offline/local/${path}`, {
      method,
      ...(method === "GET" ? {} : { body: "{}", headers: { "content-type": "application/json" } }),
    }),
    { params: Promise.resolve({}) },
  );

beforeEach(() => {
  guard.calls = 0;
  work.calls = 0;
});
afterEach(() => vi.unstubAllEnvs());

describe("/api/offline/local/*", () => {
  it.each(CASES)("%s %s does not exist outside the offline profile (404, empty, no guard, no work)", async (method, path, handler) => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    const res = await call(method, path, handler);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
    expect(guard.calls).toBe(0);
    expect(work.calls).toBe(0);
  });

  it.each(CASES)("%s %s in the profile: the local-owner guard's refusal is the answer", async (method, path, handler) => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    guard.result = { error: new Response(JSON.stringify({ error: "forbidden" }), { status: 403 }) };
    const res = await call(method, path, handler);
    expect(res.status).toBe(403);
    expect(guard.calls).toBe(1);
    expect(work.calls).toBe(0);
  });
});
