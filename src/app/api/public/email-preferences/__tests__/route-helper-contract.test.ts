/**
 * PUT /api/public/email-preferences — pins the error contract kept through
 * the route-helper sweep (docs/plans/api-route-helpers-sweep-guide.md). This
 * anonymous, token-authenticated endpoint answers every failure that is not a
 * bad token with 400 apiError.invalidRequest and no details: malformed JSON,
 * a schema failure and an unexpected write failure alike. None of them alert.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
const verifyUnsubscribeToken = vi.fn();
const setOptedOut = vi.fn();
vi.mock("@/lib/email/preferences", () => ({
  verifyUnsubscribeToken: (...a: unknown[]) => verifyUnsubscribeToken(...a),
  setOptedOut: (...a: unknown[]) => setOptedOut(...a),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { PUT } from "../route";

const put = (body: string) =>
  PUT(
    new Request("http://localhost/api/public/email-preferences", {
      method: "PUT",
      body,
      headers: { "Content-Type": "application/json" },
    }),
  );
const valid = JSON.stringify({ token: "tok", optedOut: { REMINDER: true, BOGUS: true } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  verifyUnsubscribeToken.mockReturnValue({ email: "a@example.com" });
  setOptedOut.mockResolvedValue(undefined);
});

describe("PUT /api/public/email-preferences error contract", () => {
  test("valid token → 200 and only known kinds are written", async () => {
    const res = await put(valid);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(setOptedOut).toHaveBeenCalledTimes(1);
    expect(setOptedOut).toHaveBeenCalledWith("a@example.com", "REMINDER", true);
  });

  test("bad token → 401 apiError.invalidToken", async () => {
    verifyUnsubscribeToken.mockReturnValue(null);
    const res = await put(valid);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "apiError.invalidToken" });
  });

  test.each([
    ["malformed JSON", "{"],
    ["schema failure", JSON.stringify({ token: "", optedOut: {} })],
  ])("%s → 400 apiError.invalidRequest without details", async (_n, body) => {
    const res = await put(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "apiError.invalidRequest" });
    expect(setOptedOut).not.toHaveBeenCalled();
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("a write failure → 400 apiError.invalidRequest, no alert", async () => {
    setOptedOut.mockRejectedValue(new Error("db down"));
    const res = await put(valid);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "apiError.invalidRequest" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});
