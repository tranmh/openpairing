import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Source-level regression checks for EventMembersSection.
 * Without RTL/jsdom set up in this repo, we lock in the absence of bugs by
 * asserting the source file does NOT contain known-bad patterns. Cheap, fast,
 * and catches accidental reintroduction.
 */
const SRC = readFileSync(
  resolve(__dirname, "../event-members-section.tsx"),
  "utf-8",
);

describe("EventMembersSection (source guards)", () => {
  it("does not render an unconditional loading footer", () => {
    // Bug from initial implementation: a stray <p>{tc("loading")}</p> was
    // always visible at the bottom of the card. The component should never
    // emit `tc("loading")` from a non-conditional code path.
    expect(SRC).not.toMatch(/<p[^>]*>\{tc\("loading"\)\}<\/p>/);
  });

  it("uses the focused attach/detach endpoint", () => {
    expect(SRC).toContain("/api/tournaments/${tournamentId}/event");
  });

  it("fetches eligible tournaments from the dedicated endpoint", () => {
    expect(SRC).toContain("/api/events/${eventId}/eligible-tournaments");
  });
});
