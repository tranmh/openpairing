import { describe, it, expect, afterEach, vi } from "vitest";
import { getServerBaseUrl, PRODUCTION_BASE_URL } from "../server-base-url";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getServerBaseUrl", () => {
  it("returns the hardcoded production URL in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(getServerBaseUrl()).toBe("https://openpairing.org");
    expect(getServerBaseUrl()).toBe(PRODUCTION_BASE_URL);
  });

  it("ignores NEXTAUTH_URL entirely in production (even a stale localhost value)", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    expect(getServerBaseUrl()).toBe("https://openpairing.org");
  });

  it("ignores a misconfigured NEXTAUTH_URL in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXTAUTH_URL", "http://wrong-host.example");
    expect(getServerBaseUrl()).toBe("https://openpairing.org");
  });

  it("honors NEXTAUTH_URL outside production (developer override)", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:4000");
    expect(getServerBaseUrl()).toBe("http://localhost:4000");
  });

  it("falls back to localhost outside production when NEXTAUTH_URL is unset", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXTAUTH_URL", "");
    expect(getServerBaseUrl()).toBe("http://localhost:3000");
  });

  it("never emits localhost in production regardless of env", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXTAUTH_URL", "");
    expect(getServerBaseUrl()).not.toContain("localhost");
    expect(getServerBaseUrl().startsWith("https://")).toBe(true);
  });
});
