import { describe, it, expect, vi } from "vitest";
import { sendCompletedReports } from "../notify-completed-api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("send reports now (C1)", () => {
  it("POSTs notify-completed without a body and reads { sent, skipped, failed }", async () => {
    const fetchImpl = vi.fn(async () => json({ sent: 2, skipped: 1, failed: 0 }));
    const res = await sendCompletedReports("t1", fetchImpl);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/tournaments/t1/notify-completed");
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined();
    expect(res.ok && res.data).toEqual({ sent: 2, skipped: 1, failed: 0 });
  });

  it("a refusal is an error result with the server's message", async () => {
    const res = await sendCompletedReports(
      "t1",
      vi.fn(async () => json({ error: "Not finished", code: "TOURNAMENT_NOT_COMPLETED" }, 409)),
    );
    expect(!res.ok && res.error).toBe("Not finished");
  });
});
