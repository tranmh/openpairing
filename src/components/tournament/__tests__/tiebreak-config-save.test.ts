import { describe, it, expect, vi } from "vitest";
import { saveTiebreakConfig } from "../tiebreak-config-save";

const TID = "tournament-abc";
const ITEMS = [
  { type: "POINTS", priority: 1 },
  { type: "BUCHHOLZ", priority: 2, parameters: { cutBest: 0, cutWorst: 0 } },
];

function mockFetch(response: Partial<Response> & { ok: boolean }): typeof fetch {
  return vi.fn().mockResolvedValue({
    json: async () => ({}),
    ...response,
  }) as unknown as typeof fetch;
}

describe("saveTiebreakConfig", () => {
  it("returns { ok: true } on 2xx", async () => {
    const fetchImpl = mockFetch({ ok: true, status: 200 });
    const result = await saveTiebreakConfig(TID, ITEMS, fetchImpl);
    expect(result.ok).toBe(true);
  });

  it("sends PUT with correct URL, headers, and JSON body", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
    await saveTiebreakConfig(TID, ITEMS, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/api/tournaments/tournament-abc/tiebreaks",
      expect.objectContaining({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tiebreaks: ITEMS }),
      }),
    );
  });

  it("returns { ok: false, message } with server error text on 400 with error body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: "Validation failed" }),
    }) as unknown as typeof fetch;
    const result = await saveTiebreakConfig(TID, ITEMS, fetchImpl);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe("Validation failed");
  });

  it("returns { ok: false, message } with generic message on 400 with no JSON body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => {
        throw new Error("no body");
      },
    }) as unknown as typeof fetch;
    const result = await saveTiebreakConfig(TID, ITEMS, fetchImpl);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBeTypeOf("string");
  });

  it("returns { ok: false } on 500", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: "Internal server error" }),
    }) as unknown as typeof fetch;
    const result = await saveTiebreakConfig(TID, ITEMS, fetchImpl);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe("Internal server error");
  });

  it("returns { ok: false } on network error (fetch throws)", async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValue(new Error("Network error")) as unknown as typeof fetch;
    const result = await saveTiebreakConfig(TID, ITEMS, fetchImpl);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBeTypeOf("string");
  });
});
