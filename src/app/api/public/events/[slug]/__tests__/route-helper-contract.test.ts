/**
 * GET /api/public/events/[slug] — route-helper sweep contract
 * (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure is a
 * 500 apiError.internalServerError through the admin-alerting errorResponse;
 * an unknown event stays a 404 apiError.notFound without an alert.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
const eventFindFirst = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { event: { findFirst: (...a: unknown[]) => eventFindFirst(...a) } },
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET } from "../route";

const ctx = () => ({ params: Promise.resolve({ slug: "spring-open" }) });
const req = () => new Request("http://localhost/api/public/events/spring-open");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/public/events/[slug] error contract", () => {
  test("unknown event → 404 apiError.notFound, no alert", async () => {
    eventFindFirst.mockResolvedValue(null);
    const res = await GET(req(), ctx());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "apiError.notFound" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("an unexpected failure → 500 apiError.internalServerError with an admin alert", async () => {
    eventFindFirst.mockRejectedValue(new Error("db down"));
    const res = await GET(req(), ctx());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/public/events/[slug]", status: 500 },
    });
  });
});
