import { afterEach, describe, expect, it, vi } from "vitest";
import { getPushConfig, pushConfigWarning, pushEnabled } from "../config";
import { validateEnv } from "@/lib/env-validation";

const FULL = { VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv", VAPID_SUBJECT: "mailto:ops@example.org" };

describe("push config", () => {
  it("is on only with all three variables", () => {
    expect(getPushConfig(FULL)).toEqual({ publicKey: "pub", privateKey: "priv", subject: "mailto:ops@example.org" });
    expect(pushEnabled(FULL)).toBe(true);
    expect(pushEnabled({})).toBe(false);
    expect(pushEnabled({ ...FULL, VAPID_SUBJECT: "  " })).toBe(false);
  });

  it("warns only when some but not all are set", () => {
    expect(pushConfigWarning({})).toBeNull();
    expect(pushConfigWarning(FULL)).toBeNull();
    const one = pushConfigWarning({ VAPID_PUBLIC_KEY: "pub" });
    expect(one).toContain("VAPID_PRIVATE_KEY, VAPID_SUBJECT are not set");
    expect(pushConfigWarning({ VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv" })).toContain(
      "VAPID_SUBJECT is not set",
    );
  });
});

describe("validateEnv — push warning", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("warns at startup for a partial VAPID setup, without failing", () => {
    vi.stubEnv("DATABASE_URL", "postgres://x");
    vi.stubEnv("AUTH_SECRET", "s");
    vi.stubEnv("VAPID_PUBLIC_KEY", "pub");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    vi.stubEnv("VAPID_SUBJECT", "");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(validateEnv()).toEqual([]);
    expect(warn.mock.calls.some(([msg]) => String(msg).includes("Web push is only partly configured"))).toBe(true);
  });
});
