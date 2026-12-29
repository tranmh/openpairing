import { describe, it, expect, vi } from "vitest";
import { savePrizeConfig } from "../prize-config-save";

const TID = "tournament-abc";
const ROWS = [
  { place: 1, amount: 500 },
  { place: 2, amount: 250 },
];

describe("savePrizeConfig", () => {
  it("returns { ok: true, data } on 2xx", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ROWS,
    }) as unknown as typeof fetch;
    const result = await savePrizeConfig(TID, ROWS, fetchImpl);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual(ROWS);
  });

  it("sends PUT with correct URL, headers, and JSON body", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: async () => ROWS });
    await savePrizeConfig(TID, ROWS, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/api/tournaments/tournament-abc/prizes",
      expect.objectContaining({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prizes: ROWS }),
      }),
    );
  });

  it("returns { ok: false, message } on 400 with error body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: "Invalid prize" }),
    }) as unknown as typeof fetch;
    const result = await savePrizeConfig(TID, ROWS, fetchImpl);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe("Invalid prize");
  });

  it("returns { ok: false } on 500", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: "boom" }),
    }) as unknown as typeof fetch;
    const result = await savePrizeConfig(TID, ROWS, fetchImpl);
    expect(result.ok).toBe(false);
  });

  it("returns { ok: false } on network error", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch;
    const result = await savePrizeConfig(TID, ROWS, fetchImpl);
    expect(result.ok).toBe(false);
  });

  it("returns { ok: true, data: [] } when response body is empty-ish", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: async () => [] }) as unknown as typeof fetch;
    const result = await savePrizeConfig(TID, ROWS, fetchImpl);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual([]);
  });
});
