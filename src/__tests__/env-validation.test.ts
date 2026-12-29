import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

import {
  internalApiBaseUrlWarning,
  isLoopbackOrPrivateHost,
  validateEnv,
} from "@/lib/env-validation";

describe("validateEnv", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  test("logs error when DATABASE_URL is missing", () => {
    delete process.env.DATABASE_URL;
    process.env.AUTH_SECRET = "test-secret";

    const errors = validateEnv();
    // toEqual (not just toContain) pins the exact single-element shape — a
    // mutant that also (wrongly) flagged AUTH_SECRET here would still pass
    // a bare toContain("DATABASE_URL") check.
    expect(errors).toEqual(["DATABASE_URL"]);
  });

  test("logs error when AUTH_SECRET is missing", () => {
    process.env.DATABASE_URL = "postgresql://localhost/test";
    delete process.env.AUTH_SECRET;

    const errors = validateEnv();
    expect(errors).toEqual(["AUTH_SECRET"]);
  });

  test("returns both names, in declaration order, when both are missing", () => {
    delete process.env.DATABASE_URL;
    delete process.env.AUTH_SECRET;

    const errors = validateEnv();
    expect(errors).toEqual(["DATABASE_URL", "AUTH_SECRET"]);
  });

  test("treats an empty-string value the same as unset (missing)", () => {
    process.env.DATABASE_URL = "";
    process.env.AUTH_SECRET = "test-secret";

    const errors = validateEnv();
    expect(errors).toEqual(["DATABASE_URL"]);
  });

  test("returns empty array when all required vars are present", () => {
    process.env.DATABASE_URL = "postgresql://localhost/test";
    process.env.AUTH_SECRET = "test-secret";

    const errors = validateEnv();
    expect(errors).toHaveLength(0);
  });
});

describe("INTERNAL_API_BASE_URL host check", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, DATABASE_URL: "postgresql://localhost/test", AUTH_SECRET: "s" };
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  test.each([
    "localhost",
    "LOCALHOST",
    "app.localhost",
    "127.0.0.1",
    "127.1.2.3",
    "::1",
    "[::1]",
    "10.0.0.5",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.10",
    "fd12:3456::1",
    "[fc00::1]",
    "::ffff:10.1.2.3",
  ])("%s is loopback/private", (host) => {
    expect(isLoopbackOrPrivateHost(host)).toBe(true);
  });

  test.each(["example.com", "8.8.8.8", "172.32.0.1", "172.15.0.1", "192.169.0.1", "11.0.0.1", "2001:db8::1", "app", "999.1.1.1"])(
    "%s is not loopback/private",
    (host) => {
      expect(isLoopbackOrPrivateHost(host)).toBe(false);
    },
  );

  test("no warning when unset, empty or loopback/private", () => {
    for (const v of [undefined, "", "  ", "http://127.0.0.1:3000", "http://localhost:3000/", "http://[::1]:3000", "http://10.0.0.7:3000"]) {
      expect(internalApiBaseUrlWarning(v), String(v)).toBeNull();
    }
  });

  test("warns for a public host and for an unparsable value", () => {
    expect(internalApiBaseUrlWarning("https://api.example.com")).toContain("api.example.com");
    expect(internalApiBaseUrlWarning("https://api.example.com")).toContain("plaintext API token");
    expect(internalApiBaseUrlWarning("not a url")).toContain("not a valid URL");
  });

  test("validateEnv warns (does not fail) on a public INTERNAL_API_BASE_URL", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.INTERNAL_API_BASE_URL = "https://mcp.example.org";
    expect(validateEnv()).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0][0])).toContain("mcp.example.org");
  });

  test("validateEnv stays quiet for the loopback default", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    delete process.env.INTERNAL_API_BASE_URL;
    expect(validateEnv()).toEqual([]);
    process.env.INTERNAL_API_BASE_URL = "http://127.0.0.1:3000";
    expect(validateEnv()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });
});
