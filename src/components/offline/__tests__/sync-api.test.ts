import {
  connectServer,
  deleteRatingList,
  disconnectServer,
  fetchConnection,
  fetchLocalSync,
  fetchRatingLists,
  fetchRemotePage,
  refusalText,
  runSyncAction,
  startRatingDownload,
} from "../sync-api";

function fakeFetch(status = 200, body: unknown = {}) {
  return vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
}

describe("Offline & Sync requests", () => {
  it("pins URL, method and JSON body of every call", async () => {
    const f = fakeFetch();
    await fetchConnection(false, f);
    await fetchConnection(true, f);
    await connectServer("https://openpairing.org", "opk_x", f);
    await disconnectServer(f);
    await fetchRemotePage("event", 2, " Altbach ", f);
    await fetchRemotePage("tournament", 1, "", f);
    await fetchLocalSync(f);
    await runSyncAction("checkin", "event", "e1", f);
    await fetchRatingLists(f);
    await startRatingDownload("r1", f);
    await deleteRatingList("r 1", f);
    const urls = f.mock.calls.map((c) => [c[0], c[1]?.method ?? "GET", c[1]?.body ? JSON.parse(String(c[1].body)) : undefined]);
    expect(urls).toEqual([
      ["/api/offline/local/connection", "GET", undefined],
      ["/api/offline/local/connection?check=1", "GET", undefined],
      ["/api/offline/local/connection", "PUT", { baseUrl: "https://openpairing.org", token: "opk_x" }],
      ["/api/offline/local/connection", "DELETE", undefined],
      ["/api/offline/local/remote?kind=event&page=2&q=Altbach", "GET", undefined],
      ["/api/offline/local/remote?kind=tournament&page=1", "GET", undefined],
      ["/api/offline/local/sync", "GET", undefined],
      ["/api/offline/local/sync", "POST", { action: "checkin", kind: "event", id: "e1" }],
      ["/api/offline/local/rating-lists", "GET", undefined],
      ["/api/offline/local/rating-lists", "POST", { remoteId: "r1" }],
      ["/api/offline/local/rating-lists?remoteId=r%201", "DELETE", undefined],
    ]);
    expect(f.mock.calls[0][1]).toEqual({ cache: "no-store" });
  });

  it("refusalText: the local text, the server's explanation beside it when different", async () => {
    const r = await runSyncAction("push", "tournament", "t", fakeFetch(409, { error: "Local", code: "X", serverMessage: "Server says" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(refusalText(r, "fallback")).toBe("Local (Server says)");
    expect(refusalText({ error: undefined, body: {} }, "fallback")).toBe("fallback");
    expect(refusalText({ error: "Same", body: { serverMessage: "Same" } }, "f")).toBe("Same");
  });
});
