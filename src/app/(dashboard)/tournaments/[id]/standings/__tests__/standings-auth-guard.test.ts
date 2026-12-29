import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Source-level guards for the standings page's access gate.
 *
 * Pure view page (rankings/tiebreaks) — deliberately no `getTournamentAccess`
 * readOnly gate, since a foreign READ_ONLY arbiter (and, once reached, any
 * dashboard-tier visitor) is allowed to view standings; nothing here
 * mutates. Only pins: the session gate, and the missing-tournament fallback
 * — which, unlike every sibling page, does NOT call `notFound()` but
 * instead renders an inline "not found" paragraph. That's a pre-existing
 * conformance wrinkle (hardcoded, non-translated string) flagged for a
 * future pass rather than fixed here — messages/*.json is outside this
 * batch's allowed touch scope, and the layout upstream already guarantees
 * the tournament exists by the time this branch is reachable in practice.
 */
const SRC = readFileSync(resolve(__dirname, "../page.tsx"), "utf-8");

describe("/tournaments/[id]/standings page — auth guard source guards", () => {
  it("redirects unauthenticated visitors to /login", () => {
    expect(SRC).toMatch(/if\s*\(\s*!session\?\.user\?\.id\s*\)\s*redirect\(["']\/login["']\)/);
  });

  it("renders a not-found fallback (not a crash) for a nonexistent tournament, without calling notFound()", () => {
    expect(SRC).toMatch(/if\s*\(\s*!tournament\s*\)\s*\{[\s\S]*?Tournament not found\.[\s\S]*?\}/);
  });
});
