import { describe, expect, test, vi } from "vitest";
import { checkoutUrl, releaseCheckout } from "../checkout-api";

function call(fetchImpl: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
  return { url, method: init.method, body: JSON.parse(init.body as string) };
}

describe("releaseCheckout (the banner's break-glass)", () => {
  test("DELETE …/offline/checkout with the reason as JSON", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ released: true, syncRevision: 3 }));
    const result = await releaseCheckout("t 1", "laptop lost", fetchImpl as never);
    expect(result.ok).toBe(true);
    expect(call(fetchImpl)).toEqual({
      url: "/api/tournaments/t%201/offline/checkout",
      method: "DELETE",
      body: { reason: "laptop lost" },
    });
  });

  test("a refusal comes back with its code (no throw)", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ error: "x", code: "NOT_CHECKED_OUT" }, { status: 409 }));
    const result = await releaseCheckout("t1", "r", fetchImpl as never);
    expect(result.ok).toBe(false);
    expect(checkoutUrl("t1")).toBe("/api/tournaments/t1/offline/checkout");
  });
});
