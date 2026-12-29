/**
 * GET / POST / DELETE /api/offline/demo-data — the route around the demo-data
 * service (the service itself on PGlite: demo-data/__tests__/demo-data-pglite.test.ts).
 */
vi.mock("next/server", () => {
  class NextResponse extends Response {
    static json(body: unknown, init?: ResponseInit) {
      return new Response(JSON.stringify(body), { ...init, headers: { "content-type": "application/json" } });
    }
  }
  return { NextResponse };
});

const guard = vi.hoisted(() => ({
  result: { user: { id: "owner", role: "ADMIN" } } as object,
}));
vi.mock("@/lib/auth-helpers", () => ({ requireAdmin: vi.fn(async () => guard.result) }));

const service = vi.hoisted(() => ({
  demoDataStatus: vi.fn(async () => ({ state: "loading", tournamentCount: 0 })),
  startDemoDataLoad: vi.fn(async (_owner: string) => ({ started: true }) as object),
  startDemoDataRemoval: vi.fn(async (_o: { confirmChanged: boolean }) => ({ started: true }) as object),
}));
vi.mock("@/lib/offline/demo-data/service", () => service);

import * as handlers from "@/app/api/offline/demo-data/route";

const call = (method: "GET" | "POST" | "DELETE", url = "http://localhost/api/offline/demo-data") =>
  (handlers[method] as (r: Request, c: { params: Promise<object> }) => Promise<Response>)(new Request(url, { method }), {
    params: Promise.resolve({}),
  });

beforeEach(() => {
  vi.stubEnv("OPENPAIRING_PROFILE", "offline");
  guard.result = { user: { id: "owner", role: "ADMIN" } };
  vi.clearAllMocks();
});
afterEach(() => vi.unstubAllEnvs());

describe("/api/offline/demo-data", () => {
  it.each(["GET", "POST", "DELETE"] as const)("%s does not exist outside the offline profile (404, empty, no guard)", async (m) => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    const res = await call(m);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
    expect(service.startDemoDataLoad).not.toHaveBeenCalled();
    expect(service.startDemoDataRemoval).not.toHaveBeenCalled();
  });

  it.each(["GET", "POST", "DELETE"] as const)("%s: the admin guard's refusal is the answer", async (m) => {
    guard.result = { error: new Response(JSON.stringify({ error: "forbidden" }), { status: 403 }) };
    const res = await call(m);
    expect(res.status).toBe(403);
    expect(service.startDemoDataLoad).not.toHaveBeenCalled();
    expect(service.startDemoDataRemoval).not.toHaveBeenCalled();
  });

  it("GET answers the state", async () => {
    const res = await call("GET");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ state: "loading", tournamentCount: 0 });
  });

  it("POST starts the load for the signed-in owner (202 with the state)", async () => {
    const res = await call("POST");
    expect(res.status).toBe(202);
    expect(service.startDemoDataLoad).toHaveBeenCalledWith("owner");
  });

  it.each([
    ["exists", "DEMO_DATA_EXISTS", "offlineDemoData.errorExists"],
    ["busy", "DEMO_DATA_BUSY", "offlineDemoData.errorBusy"],
  ])("POST refused (%s) → 409 %s", async (reason, code, error) => {
    service.startDemoDataLoad.mockResolvedValueOnce({ started: false, reason });
    const res = await call("POST");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error, code });
  });

  it("DELETE removes; ?confirm=changed confirms the changed tournaments", async () => {
    expect((await call("DELETE")).status).toBe(202);
    expect(service.startDemoDataRemoval).toHaveBeenLastCalledWith({ confirmChanged: false });
    await call("DELETE", "http://localhost/api/offline/demo-data?confirm=changed");
    expect(service.startDemoDataRemoval).toHaveBeenLastCalledWith({ confirmChanged: true });
  });

  it("DELETE refused: changed tournaments named; nothing to remove; busy", async () => {
    service.startDemoDataRemoval.mockResolvedValueOnce({
      started: false,
      reason: "changed",
      tournaments: [{ id: "t1", name: "DEMO Swiss" }],
    });
    let res = await call("DELETE");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "offlineDemoData.errorChanged",
      code: "DEMO_DATA_CHANGED",
      tournaments: [{ id: "t1", name: "DEMO Swiss" }],
    });
    service.startDemoDataRemoval.mockResolvedValueOnce({ started: false, reason: "none" });
    res = await call("DELETE");
    expect(await res.json()).toEqual({ error: "offlineDemoData.errorNone", code: "DEMO_DATA_NONE" });
    service.startDemoDataRemoval.mockResolvedValueOnce({ started: false, reason: "busy" });
    res = await call("DELETE");
    expect(await res.json()).toEqual({ error: "offlineDemoData.errorBusy", code: "DEMO_DATA_BUSY" });
  });
});
