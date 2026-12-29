import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import en from "../../../messages/en.json";
import de from "../../../messages/de.json";

/**
 * `error.tsx` (the route-level error boundary) and `not-found.tsx` (the
 * catch-all 404 UI) had zero test coverage. Both are plain source-scan
 * targets (no jsdom/testing-library in this repo): confirm the
 * client/server-component boundary is right, the reset/reporting wiring
 * exists, and every t()/getTranslations key they reference is present in
 * both hand-authored locale bundles.
 *
 * Note: per project convention (`notFound()` streaming quirk — the response
 * status stays 200 app-wide even though this UI renders), this file only
 * verifies the 404 UI itself renders the right content; it does not assert
 * on HTTP status.
 */

const repoRoot = join(process.cwd());
const errorSrc = readFileSync(join(repoRoot, "src/app/error.tsx"), "utf-8");
const notFoundSrc = readFileSync(
  join(repoRoot, "src/app/not-found.tsx"),
  "utf-8",
);

const enErrorPage = (en as unknown as Record<string, Record<string, string>>)
  .errorPage;
const deErrorPage = (de as unknown as Record<string, Record<string, string>>)
  .errorPage;

function extractLiteralTKeys(source: string): string[] {
  const pattern = /\bt(?:\.rich)?\(\s*["']([\w.]+)["']/g;
  const keys = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(source)) !== null) {
    keys.add(m[1]);
  }
  return [...keys];
}

describe("error.tsx — client error boundary", () => {
  it("is a client component (required: error boundaries need onClick/useEffect)", () => {
    expect(errorSrc).toMatch(/^["']use client["']/m);
  });

  it("uses the errorPage translation namespace", () => {
    expect(errorSrc).toMatch(/useTranslations\(\s*["']errorPage["']\s*\)/);
  });

  it("logs the error for observability (console.error in an effect)", () => {
    expect(errorSrc).toMatch(/useEffect\([\s\S]*console\.error\([\s\S]*error/);
  });

  it("wires the reset() callback to a retry action, not a full reload", () => {
    expect(errorSrc).toMatch(/onClick=\{reset\}/);
  });

  it("offers a way home via next/link (not a hard <a> navigation)", () => {
    expect(errorSrc).toMatch(/import\s+Link\s+from\s+["']next\/link["']/);
    expect(errorSrc).toMatch(/<Link\s+href=\{?["']\/["']?\}?/);
  });

  it("surfaces error.digest when present, for support correlation", () => {
    expect(errorSrc).toMatch(/error\.digest/);
  });

  it("references only t() keys that exist in en.json and de.json under errorPage", () => {
    const keys = extractLiteralTKeys(errorSrc);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(enErrorPage, `errorPage.${key} missing from en.json`).toHaveProperty(key);
      expect(deErrorPage, `errorPage.${key} missing from de.json`).toHaveProperty(key);
    }
  });
});

describe("not-found.tsx — 404 catch-all page", () => {
  it("is a server component (no 'use client' directive — it has no interactivity of its own)", () => {
    expect(notFoundSrc).not.toMatch(/^["']use client["']/m);
  });

  it("uses getTranslations (server-side) for the errorPage namespace", () => {
    expect(notFoundSrc).toMatch(
      /getTranslations\(\s*["']errorPage["']\s*\)/,
    );
  });

  it("renders the public Navbar so a lost visitor keeps site navigation", () => {
    expect(notFoundSrc).toMatch(/<Navbar\s+variant=["']public["']\s*\/>/);
  });

  it("offers a way home via next/link", () => {
    expect(notFoundSrc).toMatch(/import\s+Link\s+from\s+["']next\/link["']/);
    expect(notFoundSrc).toMatch(/<Link\s+href=\{?["']\/["']?\}?/);
  });

  it("references only t() keys that exist in en.json and de.json under errorPage", () => {
    const keys = extractLiteralTKeys(notFoundSrc);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(enErrorPage, `errorPage.${key} missing from en.json`).toHaveProperty(key);
      expect(deErrorPage, `errorPage.${key} missing from de.json`).toHaveProperty(key);
    }
  });

  it("uses distinct notFound-specific keys, not the generic error title/description", () => {
    // Regression guard: the 404 page must not silently reuse the crash
    // boundary's "Something went wrong" copy — they read the same namespace,
    // so a careless edit could paste the wrong key.
    expect(notFoundSrc).toMatch(/t\(\s*["']notFoundTitle["']\s*\)/);
    expect(notFoundSrc).toMatch(/t\(\s*["']notFoundDescription["']\s*\)/);
    expect(notFoundSrc).not.toMatch(/t\(\s*["']title["']\s*\)/);
    expect(notFoundSrc).not.toMatch(/t\(\s*["']description["']\s*\)/);
  });
});
