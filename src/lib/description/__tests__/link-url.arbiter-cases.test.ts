import { describe, it, expect } from "vitest";
import { normalizeLinkUrl } from "../link-url";
import { sanitize } from "../sanitize";

/**
 * The link prompt of the tournament description: what an arbiter pastes for
 * the tender (Ausschreibung), the club page, the organiser's email. Every
 * accepted value must become a working absolute link that survives the
 * sanitizer; dangerous schemes are refused.
 */

describe("normalizeLinkUrl", () => {
  it.each([
    ["schachbund.de", "https://schachbund.de"],
    ["www.chess-results.com/tnr123.aspx?lan=0", "https://www.chess-results.com/tnr123.aspx?lan=0"],
    ["example.com:8080", "https://example.com:8080"],
    ["example.com:8080/ausschreibung.pdf", "https://example.com:8080/ausschreibung.pdf"],
    ["sub.example.org:443?x=1", "https://sub.example.org:443?x=1"],
    ["localhost:3000/public", "https://localhost:3000/public"],
    ["HTTP://Example.com", "HTTP://Example.com"],
    ["https://bücher.de/turnier", "https://bücher.de/turnier"],
    ["mailto:turnierleiter@verein.de", "mailto:turnierleiter@verein.de"],
    ["turnierleiter@verein.de", "mailto:turnierleiter@verein.de"],
    ["//cdn.example.com/a.pdf", "https://cdn.example.com/a.pdf"],
    ["#anmeldung", "#anmeldung"],
    ["  verein.de  ", "https://verein.de"],
  ])("%j → %j", (input, out) => {
    expect(normalizeLinkUrl(input)).toBe(out);
  });

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "vbscript:msgbox",
    "file:///etc/passwd",
    "ftp://files.example.com",
    "tel:+49711123456",
    "tel:123",
  ])("refuses %j", (input) => {
    expect(normalizeLinkUrl(input)).toBeNull();
  });

  it("a scheme that only looks like a host with a port is still refused", () => {
    expect(normalizeLinkUrl("javascript:1")).toBeNull();
  });

  it("empty input unsets the link", () => {
    expect(normalizeLinkUrl("")).toBeNull();
    expect(normalizeLinkUrl("   \t")).toBeNull();
  });

  it.each(["example.com:8080/x", "verein.de", "info@verein.de", "localhost:3000"])(
    "%j survives the description sanitizer as a working link",
    (input) => {
      const href = normalizeLinkUrl(input)!;
      expect(sanitize(`<p><a href="${href}">Link</a></p>`)).toContain(`href="${href}"`);
    },
  );
});

describe("sanitize: what an arbiter pastes into the description", () => {
  it("keeps a table (prize table of the tender)", () => {
    const html = "<table><thead><tr><th colspan=\"2\">Preise</th></tr></thead><tbody><tr><td>1.</td><td>200 €</td></tr></tbody></table>";
    expect(sanitize(html)).toBe(html);
  });
  it("drops scripts and event handlers", () => {
    expect(sanitize('<p onclick="x()">Hi<script>alert(1)</script></p>')).toBe("<p>Hi</p>");
  });
  it("drops a javascript: href but keeps the text", () => {
    expect(sanitize('<a href="javascript:alert(1)">Klick</a>')).toBe("<a>Klick</a>");
  });
  it("drops a protocol-relative href", () => {
    expect(sanitize('<a href="//evil.example">x</a>')).toBe("<a>x</a>");
  });
  it("a link opening in a new tab always gets rel=noopener noreferrer", () => {
    expect(sanitize('<a href="https://a.de" target="_blank" rel="opener">x</a>')).toBe(
      '<a href="https://a.de" target="_blank" rel="noopener noreferrer">x</a>',
    );
  });
  it("keeps umlauts, RTL text and emoji", () => {
    const html = "<p>Württemberg – بطولة الشطرنج 🏆</p>";
    expect(sanitize(html)).toBe(html);
  });
  it("drops images and iframes (no external content)", () => {
    expect(sanitize('<p>a<img src="x.png">b<iframe src="https://x"></iframe></p>')).toBe("<p>ab</p>");
  });
  it("empty input stays empty", () => {
    expect(sanitize("")).toBe("");
  });
});
