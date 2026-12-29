import { describe, it, expect } from "vitest";
import { parseCsvPlayers } from "../csv-parser";

/**
 * RISK: parseCsvPlayers/previewCsv split the file on newlines BEFORE the
 * quote-aware field parsing, so a quoted field containing a line break —
 * legal per RFC 4180 §2.6 and produced by Excel whenever a cell holds a
 * newline — is torn into two mangled rows (here: bogus players "Doe," and
 * "John,1900") instead of one record. Documented in docs/qa/test-audit.md;
 * the fix requires record-level (not line-level) splitting and changes
 * imported player data for such files → triage.
 */
describe("RISK: quoted fields with embedded newlines (RFC 4180 multiline records)", () => {
  const mapping = { Name: "name", Rating: "ratingNational", Club: "club" } as const;

  it.fails("keeps a quoted field with an embedded newline as one record", () => {
    const content = 'Name,Rating,Club\n"Doe,\nJohn",1900,SC Bern';
    const players = parseCsvPlayers(content, mapping);
    expect(players).toHaveLength(1);
    expect(players[0]!.name).toBe("Doe,\nJohn");
    expect(players[0]!.ratingNational).toBe(1900);
  });
});
