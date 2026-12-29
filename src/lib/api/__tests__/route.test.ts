/**
 * Unit tests for the API route helpers (src/lib/api/route.ts).
 *
 * `next/server` is mocked exactly like ~120 route tests do (only
 * `NextResponse.json`, returning `{ body, status }`), which proves the helpers
 * never need more of it. `next-intl/server` comes from the global setup mock
 * and renders `namespace.key`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { z } from "zod";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { ApiError } from "@/lib/api-error";
import {
  RouteExit,
  authed,
  blocked,
  blockResponse,
  exit,
  isRouteExit,
  parseBody,
  parseRoundNumber,
  pass,
  readJson,
  rethrowControlFlow,
  route,
  validate,
} from "../route";

type Mock = { body: Record<string, unknown>; status: number };

const notify = vi.mocked(notifyAdmin);
const schema = z.object({ name: z.string().min(1), rounds: z.number().int() });

function jsonRequest(raw: string): Request {
  return new Request("http://localhost/api/x", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw,
  });
}

function fakeRequest(json: () => unknown): Request {
  // The shape ~120 route tests pass: only `.json()`.
  return { json } as unknown as Request;
}

const ctx = <P>(params: P) => ({ params: Promise.resolve(params) });

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("route()", () => {
  it("awaits params and passes them to the handler", async () => {
    const seen: unknown[] = [];
    const GET = route<{ id: string; roundNumber: string }>(
      "GET /api/x/[id]",
      { ns: "common" },
      async (_request, params) => {
        seen.push(params);
        return new Response("ok");
      },
    );
    await GET(new Request("http://localhost/api/x/t1"), ctx({ id: "t1", roundNumber: "2" }));
    expect(seen).toEqual([{ id: "t1", roundNumber: "2" }]);
  });

  it("passes an empty params object when a static route is called without a context", async () => {
    const seen: unknown[] = [];
    const GET = route("GET /api/x", { ns: "common" }, async (_request, params) => {
      seen.push(params);
      return new Response("ok");
    });
    await GET(new Request("http://localhost/api/x"));
    expect(seen).toEqual([{}]);
  });

  it("returns the handler's response untouched (raw Response / file download)", async () => {
    const file = new Response(new Uint8Array([1, 2, 3]), {
      headers: { "Content-Type": "application/octet-stream" },
    });
    const GET = route("GET /api/x", { ns: "apiError" }, async () => file);
    expect(await GET(new Request("http://localhost/api/x"))).toBe(file);
  });

  it("does not resolve translations on the success path", async () => {
    vi.mocked(getTranslations).mockClear();
    const GET = route("GET /api/x", { ns: "common" }, async () => new Response("ok"));
    await GET(new Request("http://localhost/api/x"));
    expect(getTranslations).not.toHaveBeenCalled();
  });

  it("a throwing handler → 500 internalServerError through errorResponse (admin alert with the label)", async () => {
    const boom = new Error("db down");
    const POST = route<{ id: string }>("POST /api/x/[id]", { ns: "common" }, async () => {
      throw boom;
    });
    const res = (await POST(jsonRequest("{}"), ctx({ id: "t1" }))) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({
      category: "HTTP_5XX",
      error: boom,
      context: { route: "POST /api/x/[id]", status: 500 },
    });
  });

  it("uses the route's namespace for the 500 message", async () => {
    const GET = route("GET /api/x", { ns: "apiError" }, async () => {
      throw new Error("x");
    });
    const res = (await GET(new Request("http://localhost/api/x"))) as unknown as Mock;
    expect(res.body).toEqual({ error: "apiError.internalServerError" });
  });

  it("a RouteExit carrying a 409 is returned as-is and does NOT alert", async () => {
    const conflict = { body: { error: "taken" }, status: 409 } as unknown as Response;
    const POST = route("POST /api/x", { ns: "common" }, async () => exit(conflict));
    expect(await POST(jsonRequest("{}"))).toBe(conflict);
    expect(notify).not.toHaveBeenCalled();
  });

  it("a stray ZodError (schema.parse) → 400 { error: validationFailed, details: issues }", async () => {
    const POST = route("POST /api/x", { ns: "common" }, async () => {
      schema.parse({ name: "", rounds: 1.5 });
      return new Response("unreachable");
    });
    const res = (await POST(jsonRequest("{}"))) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("common.validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(res.body.details).toEqual(schema.safeParse({ name: "", rounds: 1.5 }).error!.issues);
    expect(notify).not.toHaveBeenCalled();
  });

  it("the validation option overrides the stray-ZodError message (namespace and key)", async () => {
    const POST = route(
      "POST /api/x",
      { ns: "apiError", validation: { ns: "common", key: "validationFailed" } },
      async () => {
        schema.parse({});
        return new Response("unreachable");
      },
    );
    const res = (await POST(jsonRequest("{}"))) as unknown as Mock;
    expect(res.body.error).toBe("common.validationFailed");
  });

  it("validation.details=false drops details for routes that never exposed them", async () => {
    const POST = route(
      "POST /api/x",
      { ns: "common", validation: { ns: "apiError", key: "invalidData", details: false } },
      async () => {
        schema.parse({});
        return new Response("unreachable");
      },
    );
    const res = (await POST(jsonRequest("{}"))) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidData" });
  });

  it("an ApiError → its status with { error: tournamentApi.<key>, code } and no alert for 4xx", async () => {
    const PUT = route("PUT /api/x", { ns: "common" }, async () => {
      throw new ApiError(409, "fideModeActionBlocked", "FIDE_MODE_LOCKED");
    });
    const res = (await PUT(jsonRequest("{}"))) as unknown as Mock;
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "tournamentApi.fideModeActionBlocked", code: "FIDE_MODE_LOCKED" });
    expect(notify).not.toHaveBeenCalled();
  });

  it("a 5xx ApiError goes through errorResponse (alert)", async () => {
    const PUT = route("PUT /api/x", { ns: "common" }, async () => {
      throw new ApiError(503, "fideModeActionBlocked");
    });
    const res = (await PUT(jsonRequest("{}"))) as unknown as Mock;
    expect(res.status).toBe(503);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("onError can map a domain error; returning undefined falls through to the 500", async () => {
    class GalleryFull extends Error {}
    const onError = (err: unknown) =>
      err instanceof GalleryFull
        ? ({ body: { error: "full" }, status: 409 } as unknown as Response)
        : undefined;
    const mapped = route("POST /api/x", { ns: "common", onError }, async () => {
      throw new GalleryFull();
    });
    expect(((await mapped(jsonRequest("{}"))) as unknown as Mock).status).toBe(409);
    expect(notify).not.toHaveBeenCalled();

    const unmapped = route("POST /api/x", { ns: "common", onError }, async () => {
      throw new Error("other");
    });
    expect(((await unmapped(jsonRequest("{}"))) as unknown as Mock).status).toBe(500);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("an onError that throws still yields the alerting 500", async () => {
    const POST = route(
      "POST /api/x",
      {
        ns: "common",
        onError: () => {
          throw new Error("mapper bug");
        },
      },
      async () => {
        throw new Error("original");
      },
    );
    const res = (await POST(jsonRequest("{}"))) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

/**
 * Next's control-flow functions (`notFound()`, `redirect()`, `forbidden()`,
 * `unauthorized()`) work by throwing; Next's app-route module turns the
 * thrown error into the real response (`handleHandlerError`: empty-body 404,
 * 307 with `Location`, …). `route()` must let them propagate unchanged —
 * never map them to an alerting 500, never log them, never consult `onError`.
 * The REAL functions from `next/navigation` are used, not look-alikes.
 */
describe("route() — Next control-flow errors pass through", () => {
  async function rejection(promise: Promise<unknown>): Promise<unknown> {
    try {
      await promise;
    } catch (err) {
      return err;
    }
    throw new Error("expected the wrapped handler to reject");
  }

  function thrownBy(fn: () => never): unknown {
    try {
      fn();
    } catch (err) {
      return err;
    }
    throw new Error("expected fn to throw");
  }

  it.each([
    ["notFound()", () => notFound()],
    ['redirect("/x")', () => redirect("/x")],
  ])("a handler calling the real %s rejects with that same error (no 500, no alert, no log)", async (_name, call) => {
    let thrown: unknown;
    const GET = route<{ slugOrId: string }>(
      "GET /api/public/tournaments/[slugOrId]/x",
      { ns: "common" },
      async () => {
        try {
          call();
        } catch (err) {
          thrown = err;
          throw err;
        }
        return new Response("unreachable");
      },
    );
    const err = await rejection(GET(new Request("http://localhost/api/x"), ctx({ slugOrId: "nope" })));
    expect(thrown).toBeDefined();
    expect(err).toBe(thrown);
    expect(notify).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("the error reaches Next with its digest intact (what handleHandlerError reads)", async () => {
    const original = thrownBy(() => notFound()) as { digest?: string };
    expect(original.digest).toBe("NEXT_HTTP_ERROR_FALLBACK;404");
    const GET = route("GET /api/x", { ns: "apiError" }, async () => {
      throw original;
    });
    const err = (await rejection(GET(new Request("http://localhost/api/x")))) as { digest?: string };
    expect(err.digest).toBe("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("a control-flow error thrown from a nested async resolver also passes through", async () => {
    const resolve = async (slug: string) => {
      await Promise.resolve();
      if (slug === "nope") notFound();
      return { id: slug };
    };
    const GET = route<{ slugOrId: string }>("GET /api/x/[slugOrId]", { ns: "common" }, async (_r, { slugOrId }) => {
      await resolve(slugOrId);
      return new Response("ok");
    });
    const err = (await rejection(GET(new Request("http://localhost/api/x"), ctx({ slugOrId: "nope" })))) as {
      digest?: string;
    };
    expect(err.digest).toBe("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(notify).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each([
    ["notFound()", () => notFound()],
    ['redirect("/x")', () => redirect("/x")],
  ])("onError is never consulted for a control-flow error (%s)", async (_name, call) => {
    const onError = vi.fn(() => ({ body: { error: "mapped" }, status: 409 }) as unknown as Response);
    const original = thrownBy(call);
    const GET = route("GET /api/x", { ns: "common", onError }, async () => {
      throw original;
    });
    expect(await rejection(GET(new Request("http://localhost/api/x")))).toBe(original);
    expect(onError).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("a control-flow error thrown inside onError itself propagates (not logged as 'onError threw', no 500)", async () => {
    let fromMapper: unknown;
    const GET = route(
      "GET /api/x",
      {
        ns: "common",
        onError: () => {
          try {
            notFound();
          } catch (err) {
            fromMapper = err;
            throw err;
          }
        },
      },
      async () => {
        throw new Error("domain error the mapper resolves to a not-found");
      },
    );
    const err = await rejection(GET(new Request("http://localhost/api/x")));
    expect(err).toBe(fromMapper);
    expect(notify).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe("rethrowControlFlow()", () => {
  it("rethrows a RouteExit and Next control-flow errors, returns for anything else", () => {
    const routeExit = new RouteExit(new Response("x", { status: 409 }));
    expect(() => rethrowControlFlow(routeExit)).toThrow(routeExit);
    let nf: unknown;
    try {
      notFound();
    } catch (err) {
      nf = err;
    }
    expect(() => rethrowControlFlow(nf)).toThrow(nf as Error);
    expect(() => rethrowControlFlow(new Error("db down"))).not.toThrow();
    expect(() => rethrowControlFlow(null)).not.toThrow();
  });
});

describe("exit() / isRouteExit()", () => {
  it("exit throws a RouteExit carrying the response", () => {
    const res = new Response("x", { status: 418 });
    try {
      exit(res);
      expect.unreachable();
    } catch (e) {
      expect(isRouteExit(e)).toBe(true);
      expect(e).toBeInstanceOf(RouteExit);
    }
    expect(isRouteExit(new Error("x"))).toBe(false);
    expect(isRouteExit(null)).toBe(false);
  });
});

describe("blocked() / blockResponse()", () => {
  const instance = {
    code: "ROUNDS_LIMIT_REACHED" as const,
    error: { ns: "tournamentApi", key: "tournamentRoundsLimit", params: { rounds: 7 } },
    params: { rounds: 7, next: 8 },
  };

  it("blocked throws a RouteExit that route() answers with the 409 block body", async () => {
    const POST = route<{ id: string }>("POST /api/x/[id]", { ns: "common" }, async (_r, { id }) => {
      blocked(instance, id);
    });
    const res = (await POST(fakeRequest(() => ({})), ctx({ id: "t9" }))) as unknown as Mock;
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: "tournamentApi.tournamentRoundsLimit",
      code: "ROUNDS_LIMIT_REACHED",
      block: {
        code: "ROUNDS_LIMIT_REACHED",
        reason: "blocks.reason.ROUNDS_LIMIT_REACHED",
        consequence: "blocks.consequence.ROUNDS_LIMIT_REACHED",
        overridable: true,
        ack: "ROUNDS_LIMIT_REACHED",
        workarounds: [
          { id: "openSettings", kind: "link", label: "blocks.workaround.openSettings", href: "/tournaments/t9/edit" },
        ],
      },
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it("blocked is a RouteExit (an inner catch must rethrow it)", () => {
    try {
      blocked(instance, "t1");
      expect.unreachable();
    } catch (e) {
      expect(isRouteExit(e)).toBe(true);
    }
  });

  it("blockResponse builds the same answer without throwing", async () => {
    const res = (await blockResponse(instance, "t1")) as unknown as Mock;
    expect(res.status).toBe(409);
    expect((res.body.block as { code: string }).code).toBe("ROUNDS_LIMIT_REACHED");
  });
});

describe("authed()", () => {
  type Guard =
    | { error: Response }
    | { session: { user: { id: string } }; permission: "OWNER" | "FULL" };

  it("returns the narrowed success value", () => {
    const result: Guard = { session: { user: { id: "u1" } }, permission: "OWNER" };
    const ok = authed(result);
    expect(ok.permission).toBe("OWNER");
    expect(ok.session.user.id).toBe("u1");
  });

  it("exits with the guard's error response (even a test double that is not a real Response)", async () => {
    const denied = { body: { error: "forbidden" }, status: 403 } as unknown as Response;
    const GET = route("GET /api/x", { ns: "common" }, async () => {
      authed({ error: denied } as Guard);
      return new Response("unreachable");
    });
    expect(await GET(new Request("http://localhost/api/x"))).toBe(denied);
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("pass()", () => {
  it("is a no-op for null/undefined and exits with a given response", async () => {
    expect(() => pass(null)).not.toThrow();
    expect(() => pass(undefined)).not.toThrow();
    const forbidden = { body: { error: "requiresFullAccess" }, status: 403 } as unknown as Response;
    const PUT = route("PUT /api/x", { ns: "common" }, async () => {
      pass(forbidden);
      return new Response("unreachable");
    });
    expect(await PUT(jsonRequest("{}"))).toBe(forbidden);
  });
});

describe("readJson()", () => {
  it("returns the parsed body", async () => {
    expect(await readJson(jsonRequest('{"a":1}'))).toEqual({ a: 1 });
    expect(await readJson(fakeRequest(() => ({ b: 2 })))).toEqual({ b: 2 });
  });

  it("malformed JSON → 400 apiError.invalidJson (not 500, no alert)", async () => {
    const POST = route("POST /api/x", { ns: "common" }, async (request) => {
      await readJson(request);
      return new Response("unreachable");
    });
    const res = (await POST(jsonRequest("{"))) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidJson" });
    expect(notify).not.toHaveBeenCalled();
  });

  it("works with fake requests whose json() rejects, and takes a custom message", async () => {
    const POST = route("POST /api/x", { ns: "common" }, async (request) => {
      await readJson(request, { ns: "apiError", key: "invalidRequestBody" });
      return new Response("unreachable");
    });
    const res = (await POST(
      fakeRequest(() => Promise.reject(new SyntaxError("Unexpected end of JSON input"))),
    )) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidRequestBody" });
  });
});

describe("validate()", () => {
  it("returns the parsed (typed) data", () => {
    const data = validate(schema, { name: "Open", rounds: 7 }, { ns: "common", key: "validationFailed" });
    expect(data).toEqual({ name: "Open", rounds: 7 });
  });

  it("failure → 400 { error, details } where details is the Zod issues array", async () => {
    const input = { name: "", rounds: "x" };
    const POST = route("POST /api/x", { ns: "common" }, async () => {
      validate(schema, input, { ns: "apiError", key: "invalidInput" });
      return new Response("unreachable");
    });
    const res = (await POST(jsonRequest("{}"))) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("apiError.invalidInput");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(res.body.details).toEqual(schema.safeParse(input).error!.issues);
    expect(notify).not.toHaveBeenCalled();
  });

  it("details=false omits details", async () => {
    const POST = route("POST /api/x", { ns: "common" }, async () => {
      validate(schema, {}, { ns: "apiError", key: "invalidData", details: false });
      return new Response("unreachable");
    });
    const res = (await POST(jsonRequest("{}"))) as unknown as Mock;
    expect(res.body).toEqual({ error: "apiError.invalidData" });
  });
});

describe("parseBody()", () => {
  const msg = { ns: "common", key: "validationFailed" } as const;

  it("reads and validates", async () => {
    expect(await parseBody(jsonRequest('{"name":"A","rounds":5}'), schema, msg)).toEqual({ name: "A", rounds: 5 });
  });

  it("malformed JSON → 400 invalidJson; invalid body → 400 msg with issues", async () => {
    const POST = route("POST /api/x", { ns: "common" }, async (request) => {
      await parseBody(request, schema, msg);
      return new Response("unreachable");
    });
    const malformed = (await POST(jsonRequest("{"))) as unknown as Mock;
    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({ error: "apiError.invalidJson" });

    const invalid = (await POST(jsonRequest('{"name":""}'))) as unknown as Mock;
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toBe("common.validationFailed");
    expect(Array.isArray(invalid.body.details)).toBe(true);
  });
});

describe("parseRoundNumber()", () => {
  it("parses decimal digits", () => {
    expect(parseRoundNumber("1")).toBe(1);
    expect(parseRoundNumber("12")).toBe(12);
  });

  it.each(["0", "-1", "abc", "", "3abc", "1.5"])("%j → 400 tournamentApi.invalidRoundNumber", async (raw) => {
    const GET = route("GET /api/x", { ns: "common" }, async () => {
      parseRoundNumber(raw);
      return new Response("unreachable");
    });
    const res = (await GET(new Request("http://localhost/api/x"))) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "tournamentApi.invalidRoundNumber" });
  });
});
