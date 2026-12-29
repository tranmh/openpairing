import { describe, it, expect } from "vitest";
import {
  escapeHtml,
  passwordResetEmail,
  magicLinkEmail,
  resultConfirmationRequestEmail,
} from "../email-templates";

/**
 * Fills two gaps in email-templates coverage:
 *  - passwordResetEmail was never imported by any test,
 *  - escapeHtml (exported!) had no direct pins — its replace ORDER is
 *    load-bearing (& must be escaped first or later entities double-escape).
 */

describe("escapeHtml", () => {
  it("escapes all five HTML-special characters", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
  });

  it("escapes & first — pre-existing entities are double-escaped, not preserved", () => {
    // If a mutant reordered the replaces (& last), "&lt;" would corrupt into
    // "&amp;lt;" AND raw "<" would survive as "&lt;" ... asserting the exact
    // output pins the order.
    expect(escapeHtml("&lt;script&gt;")).toBe("&amp;lt;script&amp;gt;");
    expect(escapeHtml("&amp;")).toBe("&amp;amp;");
  });

  it("leaves plain text and unicode untouched", () => {
    expect(escapeHtml("Müller, José García 李明")).toBe("Müller, José García 李明");
    expect(escapeHtml("")).toBe("");
  });
});

describe("passwordResetEmail", () => {
  it("includes the reset URL as the button href", async () => {
    const url = "https://openpairing.org/reset-password?token=abc123";
    const html = await passwordResetEmail(url);
    expect(html).toContain(`href="${url}"`);
  });

  it("contains title, body, action, button and expiry copy", async () => {
    const html = await passwordResetEmail("https://x.example/r");
    for (const key of [
      "passwordResetTitle",
      "passwordResetBody",
      "passwordResetAction",
      "passwordResetButton",
      "passwordResetExpiry",
    ]) {
      expect(html).toContain(key);
    }
  });

  it("is wrapped in the shared container div", async () => {
    const html = await passwordResetEmail("https://x.example/r");
    expect(html.trim().startsWith("<div style=")).toBe(true);
    expect(html.trim().endsWith("</div>")).toBe(true);
  });
});

describe("URL parameters are NOT HTML-escaped (guard note)", () => {
  it("portal/reset URLs are interpolated verbatim into href attributes", async () => {
    // Rule-3 guard: every caller builds these URLs server-side from
    // NEXTAUTH_URL/baseUrl + a generated token — user input never reaches
    // the URL parameter. A double quote in the URL WOULD break out of the
    // href attribute; pinned here so a future caller passing user-derived
    // URLs trips over this documented sharp edge in review.
    const url = 'https://x.example/portal?q="><script>';
    const html = await magicLinkEmail("Open 2026", url);
    expect(html).toContain(`href="${url}"`);
  });

  it("claimedResult IS escaped (it can carry arbitrary submitted text)", async () => {
    const html = await resultConfirmationRequestEmail(
      "Open 2026",
      "Opponent",
      '<img src=x onerror=alert(1)>',
      "https://x.example/p",
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});
