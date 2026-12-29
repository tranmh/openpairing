/**
 * GET/POST/… /api/offline/unavailable — the explained refusal the proxy
 * rewrites a switched-off feature's request to.
 */
vi.mock("next/server", () => {
  class NextResponse extends Response {
    static json(body: unknown, init?: ResponseInit) {
      return new Response(JSON.stringify(body), { ...init, headers: { "content-type": "application/json" } });
    }
  }
  return { NextResponse };
});

import * as handlers from "@/app/api/offline/unavailable/route";

afterEach(() => vi.unstubAllEnvs());

const call = (method: keyof typeof handlers, url: string) =>
  (handlers[method] as (r: Request) => Promise<Response>)(new Request(url, { method }));

describe("/api/offline/unavailable", () => {
  it.each(["GET", "POST", "PUT", "PATCH", "DELETE"] as const)(
    "%s answers 409 OFFLINE_UNAVAILABLE with the translated reason and the feature",
    async (method) => {
      vi.stubEnv("OPENPAIRING_PROFILE", "offline");
      const res = await call(method, "http://localhost/api/offline/unavailable?feature=federationSync");
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        error: "offlineProfile.featureUnavailable",
        code: "OFFLINE_UNAVAILABLE",
        feature: "federationSync",
      });
    },
  );

  it("mail has its own reason: nothing would arrive", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    const res = await call("POST", "http://localhost/api/offline/unavailable?feature=mail");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "offlineProfile.mailUnavailable", code: "OFFLINE_UNAVAILABLE", feature: "mail" });
  });

  it("names no feature it does not know", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    const res = await call("POST", "http://localhost/api/offline/unavailable?feature=__proto__");
    expect((await res.json()).feature).toBeNull();
  });

  it("does not exist outside the offline profile (404, empty body)", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    const res = await call("POST", "http://localhost/api/offline/unavailable?feature=federationSync");
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });
});
