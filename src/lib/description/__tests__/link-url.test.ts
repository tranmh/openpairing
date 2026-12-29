import { describe, expect, it } from "vitest";
import { normalizeLinkUrl } from "../link-url";
import { sanitize } from "../sanitize";

describe("normalizeLinkUrl", () => {
  it("prepends https:// to a bare domain", () => {
    expect(normalizeLinkUrl("example.com")).toBe("https://example.com");
    expect(normalizeLinkUrl("www.example.de")).toBe("https://www.example.de");
    expect(normalizeLinkUrl("sub.domain.co.uk/path?q=1")).toBe(
      "https://sub.domain.co.uk/path?q=1",
    );
  });

  it("leaves explicit http(s) URLs untouched", () => {
    expect(normalizeLinkUrl("https://example.com")).toBe("https://example.com");
    expect(normalizeLinkUrl("http://example.com/a/b")).toBe(
      "http://example.com/a/b",
    );
    expect(normalizeLinkUrl("HTTPS://Example.com")).toBe("HTTPS://Example.com");
  });

  it("leaves mailto: untouched and converts bare emails to mailto:", () => {
    expect(normalizeLinkUrl("mailto:arbiter@club.de")).toBe(
      "mailto:arbiter@club.de",
    );
    expect(normalizeLinkUrl("arbiter@club.de")).toBe("mailto:arbiter@club.de");
  });

  it("upgrades protocol-relative URLs to https", () => {
    expect(normalizeLinkUrl("//cdn.example.com/x.png")).toBe(
      "https://cdn.example.com/x.png",
    );
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeLinkUrl("  example.com  ")).toBe("https://example.com");
    expect(normalizeLinkUrl("\thttps://example.com\n")).toBe(
      "https://example.com",
    );
  });

  it("returns null for empty / whitespace-only input", () => {
    expect(normalizeLinkUrl("")).toBeNull();
    expect(normalizeLinkUrl("   ")).toBeNull();
  });

  it("returns null for dangerous schemes", () => {
    expect(normalizeLinkUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeLinkUrl("  JavaScript:alert(1)")).toBeNull();
    expect(normalizeLinkUrl("data:text/html,<script>1</script>")).toBeNull();
    expect(normalizeLinkUrl("vbscript:msgbox(1)")).toBeNull();
  });

  it("keeps in-page anchor links verbatim", () => {
    expect(normalizeLinkUrl("#section")).toBe("#section");
    expect(normalizeLinkUrl("  #contact  ")).toBe("#contact");
  });

  it("produces a link that survives sanitization (bug 2 end-to-end)", () => {
    // A bare domain previously became a relative href that rendered broken.
    const href = normalizeLinkUrl("example.com");
    const out = sanitize(`<a href="${href}" target="_blank">visit</a>`);
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain("visit");
  });
});
