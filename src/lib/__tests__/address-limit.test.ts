import { beforeEach, describe, expect, it, vi } from "vitest";
import { consumeRateLimit } from "@/lib/rate-limit";
import { addressMayTry } from "../address-limit";
import { POST as forgotPassword } from "@/app/api/auth/forgot-password/route";
import { createPasswordResetToken } from "@/lib/password-reset";

vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: vi.fn() }));
vi.mock("@/lib/password-reset", () => ({ createPasswordResetToken: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));

const request = (from: string) =>
  new Request("https://openpairing.example/api/auth/forgot-password", {
    method: "POST",
    headers: { "x-forwarded-for": from, "content-type": "application/json" },
    body: JSON.stringify({ email: "someone@example.org" }),
  });

beforeEach(() => vi.clearAllMocks());

describe("addressMayTry", () => {
  it("counts per route and address", async () => {
    vi.mocked(consumeRateLimit).mockResolvedValue({ allowed: true, retryAfterMs: 0 });
    expect(await addressMayTry(request("192.0.2.1"), "magic-link")).toBe(true);
    expect(consumeRateLimit).toHaveBeenCalledWith("magic-link:192.0.2.1", 150, 900_000);
  });

  it("forgot password: over the limit answers 429 and sends nothing", async () => {
    vi.mocked(consumeRateLimit).mockResolvedValue({ allowed: false, retryAfterMs: 1000 });
    const response = await forgotPassword(request("192.0.2.1"), { params: Promise.resolve({}) });
    expect(response.status).toBe(429);
    expect(createPasswordResetToken).not.toHaveBeenCalled();
  });
});
