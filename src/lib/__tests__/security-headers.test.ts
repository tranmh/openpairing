import { describe, expect, it } from "vitest";

import { securityHeaders } from "@/lib/security-headers";

type HeaderEntry = { key: string; value: string };

function find(headers: readonly HeaderEntry[], key: string): HeaderEntry | undefined {
  return headers.find((h) => h.key === key);
}

describe("securityHeaders", () => {
  it("is a non-empty array of { key, value } objects", () => {
    expect(Array.isArray(securityHeaders)).toBe(true);
    expect(securityHeaders.length).toBeGreaterThan(0);
    for (const entry of securityHeaders) {
      expect(typeof entry.key).toBe("string");
      expect(typeof entry.value).toBe("string");
      expect(entry.key.length).toBeGreaterThan(0);
      expect(entry.value.length).toBeGreaterThan(0);
    }
  });

  it("sets X-Content-Type-Options to nosniff", () => {
    expect(find(securityHeaders, "X-Content-Type-Options")?.value).toBe("nosniff");
  });

  it("sets X-Frame-Options to SAMEORIGIN", () => {
    expect(find(securityHeaders, "X-Frame-Options")?.value).toBe("SAMEORIGIN");
  });

  it("sets Referrer-Policy to strict-origin-when-cross-origin", () => {
    expect(find(securityHeaders, "Referrer-Policy")?.value).toBe(
      "strict-origin-when-cross-origin",
    );
  });

  it("sets Strict-Transport-Security with one-year max-age and includeSubDomains", () => {
    expect(find(securityHeaders, "Strict-Transport-Security")?.value).toBe(
      "max-age=31536000; includeSubDomains",
    );
  });

  it("sets Permissions-Policy that disables camera and microphone, and keeps the position to our own pages", () => {
    expect(find(securityHeaders, "Permissions-Policy")?.value).toBe(
      "camera=(), microphone=(), geolocation=(self)",
    );
  });

  describe("Content-Security-Policy", () => {
    const csp = find(securityHeaders, "Content-Security-Policy");

    it("is present", () => {
      expect(csp).toBeDefined();
    });

    it("contains default-src 'self'", () => {
      expect(csp?.value).toContain("default-src 'self'");
    });

    it("contains frame-ancestors 'self'", () => {
      expect(csp?.value).toContain("frame-ancestors 'self'");
    });

    it("contains object-src 'none'", () => {
      expect(csp?.value).toContain("object-src 'none'");
    });

    it("contains base-uri 'self'", () => {
      expect(csp?.value).toContain("base-uri 'self'");
    });

    it("contains form-action 'self'", () => {
      expect(csp?.value).toContain("form-action 'self'");
    });

    it("allows frame-src https: (kiosk external-URL iframe)", () => {
      expect(csp?.value).toMatch(/frame-src[^;]*\bhttps:/);
    });

    it("allows img-src data: and https:", () => {
      const value = csp?.value ?? "";
      const imgSrc = value.split(";").find((d) => d.trim().startsWith("img-src")) ?? "";
      expect(imgSrc).toContain("data:");
      expect(imgSrc).toContain("https:");
    });

    it("pins the exact full policy — any widened or dropped directive must be reviewed here", () => {
      // Directive-level toContain checks above cannot catch a NEW source
      // being appended (e.g. connect-src gaining a wildcard) or a directive
      // being deleted. The exact string is the contract.
      expect(csp?.value).toBe(
        [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: https:",
          "font-src 'self' data:",
          "connect-src 'self'",
          "frame-src 'self' https:",
          "frame-ancestors 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join("; "),
      );
    });
  });

  it("declares exactly the six expected headers, each once (no silent drops or duplicates)", () => {
    const keys = securityHeaders.map((h) => h.key);
    expect(keys.sort()).toEqual(
      [
        "Content-Security-Policy",
        "Permissions-Policy",
        "Referrer-Policy",
        "Strict-Transport-Security",
        "X-Content-Type-Options",
        "X-Frame-Options",
      ].sort(),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });
});
