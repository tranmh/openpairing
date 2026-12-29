import { fetchDemoDataStatus, loadDemoData, removeDemoData } from "../demo-data-api";

function fakeFetch(status = 200, body: unknown = { state: "none", tournamentCount: 0 }) {
  return vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
}

describe("demo-data requests", () => {
  it("GET the state, uncached", async () => {
    const f = fakeFetch();
    await fetchDemoDataStatus(f);
    expect(f).toHaveBeenCalledWith("/api/offline/demo-data", { cache: "no-store" });
  });

  it("POST loads, DELETE removes; ?confirm=changed only after the confirmation", async () => {
    const f = fakeFetch(202);
    await loadDemoData(f);
    await removeDemoData(false, f);
    await removeDemoData(true, f);
    expect(f.mock.calls).toEqual([
      ["/api/offline/demo-data", { method: "POST" }],
      ["/api/offline/demo-data", { method: "DELETE" }],
      ["/api/offline/demo-data?confirm=changed", { method: "DELETE" }],
    ]);
  });

  it("a refusal carries its code and the changed tournaments", async () => {
    const f = fakeFetch(409, { error: "x", code: "DEMO_DATA_CHANGED", tournaments: [{ id: "t", name: "DEMO A" }] });
    const r = await removeDemoData(false, f);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.body).toMatchObject({ code: "DEMO_DATA_CHANGED", tournaments: [{ id: "t", name: "DEMO A" }] });
  });
});
