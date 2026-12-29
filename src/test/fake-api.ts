/**
 * A fake `fetch` for client-component tests: routes answer by method and URL,
 * every request is recorded (method, path + query, parsed JSON body).
 * `apiFetch` (src/lib/client/api-fetch.ts) and any raw `fetch` go through it,
 * so a request is seen whichever module sends it.
 *
 * Used by both component harnesses: the no-DOM view-behaviour tests
 * (src/components/pairing/__tests__/view-behaviour/fixtures.ts re-exports it)
 * and the DOM tests (src/test/dom/).
 */
import { vi } from "vitest";

export interface ApiRequest {
  method: string;
  /** Path and query, e.g. `/api/tournaments/t1/rounds?force=1`. */
  url: string;
  /** Parsed JSON body (undefined when none). */
  body: unknown;
}

/** An answer: JSON with a status, a non-JSON body, or a thrown network error. */
export type Reply =
  | { status: number; body?: unknown }
  | { status: number; text: string }
  | { networkError: true };

type Responder = (req: ApiRequest) => Reply | Promise<Reply>;

interface Route {
  method: string;
  url: string | RegExp;
  respond: Responder;
  times: number;
}

export const json = (status: number, body?: unknown): Reply => ({ status, body });
export const networkError = (): Reply => ({ networkError: true });

/** A reply the test releases later (overlapping requests). */
export function deferred(): { promise: Promise<Reply>; resolve: (reply: Reply) => void } {
  let resolve!: (reply: Reply) => void;
  const promise = new Promise<Reply>((r) => (resolve = r));
  return { promise, resolve };
}

export interface FakeApi {
  /** Answer `method url` (exact path+query string, or a RegExp) — the latest standing route registered wins. */
  on(method: string, url: string | RegExp, reply: Reply | Responder): FakeApi;
  /** For the next matching request only; one-shot routes answer before standing ones, first registered first. */
  once(method: string, url: string | RegExp, reply: Reply | Responder): FakeApi;
  /** Every request in order. */
  readonly requests: ApiRequest[];
  /** The requests other than the background reads (round GETs, readiness). */
  mutations(): ApiRequest[];
  /** Requests matching `method` and `url`. */
  sent(method: string, url: string | RegExp): ApiRequest[];
  reset(): void;
}

function toResponse(reply: Reply): Response {
  if ("networkError" in reply) throw new TypeError("fetch failed");
  if ("text" in reply) return new Response(reply.text, { status: reply.status, headers: { "content-type": "text/html" } });
  const noBody = reply.status === 204 || reply.body === undefined;
  return new Response(noBody ? null : JSON.stringify(reply.body), {
    status: reply.status,
    headers: noBody ? {} : { "content-type": "application/json" },
  });
}

function matches(route: Route, req: ApiRequest): boolean {
  if (route.method !== req.method) return false;
  return typeof route.url === "string" ? route.url === req.url : route.url.test(req.url);
}

/** Replace the global `fetch` (call in `beforeEach`; `vi.unstubAllGlobals` in `afterEach`). Unrouted → 404. */
export function fakeApi(): FakeApi {
  const routes: Route[] = [];
  const requests: ApiRequest[] = [];
  // One-shot routes answer first, in the order registered; then the latest
  // standing route wins.
  const once: Route[] = [];
  const add = (method: string, url: string | RegExp, reply: Reply | Responder, times: number) => {
    const route = { method, url, respond: typeof reply === "function" ? reply : () => reply, times };
    if (times === Infinity) routes.unshift(route);
    else once.push(route);
  };
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = raw.replace(/^https?:\/\/[^/]+/, "");
    const method = (init?.method ?? "GET").toUpperCase();
    let body: unknown;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    const req = { method, url, body };
    requests.push(req);
    const route = [...once, ...routes].find((r) => r.times > 0 && matches(r, req));
    if (!route) return toResponse(json(404, { error: `unrouted ${method} ${url}` }));
    route.times -= 1;
    return toResponse(await route.respond(req));
  };
  vi.stubGlobal("fetch", vi.fn(fetchImpl));
  const api: FakeApi = {
    on(method, url, reply) {
      add(method, url, reply, Infinity);
      return api;
    },
    once(method, url, reply) {
      add(method, url, reply, 1);
      return api;
    },
    requests,
    mutations: () => requests.filter((r) => r.method !== "GET"),
    sent: (method, url) =>
      requests.filter((r) => r.method === method && (typeof url === "string" ? r.url === url : url.test(r.url))),
    reset() {
      routes.length = 0;
      once.length = 0;
      requests.length = 0;
    },
  };
  return api;
}

/** `confirm()` answering `answer` (the views ask before reopen / delete). */
export function stubConfirm(answer = true) {
  const confirm = vi.fn(() => answer);
  vi.stubGlobal("confirm", confirm);
  return confirm;
}
