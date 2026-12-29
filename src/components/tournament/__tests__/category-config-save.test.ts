import { describe, it, expect, vi } from "vitest";
import { saveCategoryConfig } from "../category-config-save";

const TID = "tournament-abc";
const ITEMS = [
  { type: "AGE" as const, name: "U12", maxValue: 2014, priority: 1 },
];

describe("saveCategoryConfig", () => {
  it("returns { ok: true } on 2xx", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({}) }) as unknown as typeof fetch;
    const result = await saveCategoryConfig(TID, ITEMS, fetchImpl);
    expect(result.ok).toBe(true);
  });

  it("sends the row id and returns the stored rows (their ids keep a later rename's prizes, D6.3)", async () => {
    const rows = [{ id: "c1", type: "AGE", name: "U12", maxValue: 2014, priority: 1, prizeAmounts: [50] }];
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => rows });
    const items = [{ id: "c1", type: "AGE" as const, name: "U12 Jugend", maxValue: 2014, priority: 1 }];
    const result = await saveCategoryConfig(TID, items, fetchImpl as unknown as typeof fetch);
    expect(result).toEqual({ ok: true, saved: rows });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({ categories: items });
  });

  it("sends PUT with correct URL, headers, and JSON body", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
    await saveCategoryConfig(TID, ITEMS, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/api/tournaments/tournament-abc/categories",
      expect.objectContaining({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categories: ITEMS }),
      }),
    );
  });

  it("returns { ok: false, message } on 400 with error body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: "Invalid category" }),
    }) as unknown as typeof fetch;
    const result = await saveCategoryConfig(TID, ITEMS, fetchImpl);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe("Invalid category");
  });

  it("returns { ok: false } on 500", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: "boom" }),
    }) as unknown as typeof fetch;
    const result = await saveCategoryConfig(TID, ITEMS, fetchImpl);
    expect(result.ok).toBe(false);
  });

  it("returns { ok: false } on network error", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("Network error")) as unknown as typeof fetch;
    const result = await saveCategoryConfig(TID, ITEMS, fetchImpl);
    expect(result.ok).toBe(false);
  });

  it("returns { ok: false } with generic message when response body is not JSON", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => {
        throw new Error("not json");
      },
    }) as unknown as typeof fetch;
    const result = await saveCategoryConfig(TID, ITEMS, fetchImpl);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBeTypeOf("string");
  });
});
