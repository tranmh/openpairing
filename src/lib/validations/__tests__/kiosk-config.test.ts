import { describe, expect, it } from "vitest";

import { kioskExternalViewSchema } from "../kiosk-config";

describe("kioskExternalViewSchema URL scheme allowlist", () => {
  const bad = [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "blob:https://example.org/abc",
    "ftp://example.org/x",
  ];

  for (const url of bad) {
    it(`rejects ${url}`, () => {
      const result = kioskExternalViewSchema.safeParse({
        kind: "external",
        url,
      });
      expect(result.success).toBe(false);
    });
  }

  const good = ["http://example.org/", "https://example.org/dashboard?x=1"];

  for (const url of good) {
    it(`accepts ${url}`, () => {
      const result = kioskExternalViewSchema.safeParse({
        kind: "external",
        url,
      });
      expect(result.success).toBe(true);
    });
  }
});
