import { describe, it, expect, vi, afterEach } from "vitest";
import { generateSlug, deriveSlug } from "../slug";

/**
 * BUG-008 exposing tests: the Date.now()-based suffix is the ONLY uniqueness
 * component of generated/derived slugs, and every consumer writes the result
 * into a `@unique` column (Tournament.publicSlug via copy/split/import and
 * toTournamentDbData, Event.publicSlug via toEventDbData).
 *
 * Before the fix, `.slice(0, 80)` ran over the FULL string, so a long base
 * (tournament name has NO max length; publicSlug may legally be 80 chars)
 * truncated the suffix away entirely — the output became a pure function of
 * the input. Copying the same tournament twice, or importing the same backup
 * twice, then produced the identical slug and crashed with a Prisma P2002
 * unique-constraint violation (HTTP 500) instead of succeeding.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

/** Two distinct timestamps whose base36 forms differ in length-stable ways. */
const T1 = 1_800_000_000_000; // "mzsgw7ls" (8 chars)
const T2 = 1_800_000_123_456; // different suffix, same length

describe("generateSlug keeps the uniqueness suffix under truncation", () => {
  it("produces DIFFERENT slugs at different times for a very long name", () => {
    const name = "Offene Internationale Stadtmeisterschaft ".repeat(4); // slugifies to >80 chars
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(T1);
    const first = generateSlug(name);
    now.mockReturnValue(T2);
    const second = generateSlug(name);
    expect(first).not.toBe(second);
  });

  it("ends with the full base36 timestamp even when the base is 80+ chars", () => {
    vi.spyOn(Date, "now").mockReturnValue(T1);
    const slug = generateSlug("a".repeat(120));
    expect(slug.endsWith(`-${T1.toString(36)}`)).toBe(true);
    expect(slug.length).toBeLessThanOrEqual(80);
  });

  it("does not end the prefix with a dangling hyphen after truncation", () => {
    vi.spyOn(Date, "now").mockReturnValue(T1);
    // Craft a name whose slugified form has a hyphen exactly at the cut point:
    // prefix budget is 80 - suffix(8) - 1 = 71 chars.
    const name = "a".repeat(70) + " " + "b".repeat(20);
    const slug = generateSlug(name);
    expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/); // no "--" and no leading/trailing "-"
    expect(slug.length).toBeLessThanOrEqual(80);
  });

  it("is unchanged for realistic short names (regression guard)", () => {
    vi.spyOn(Date, "now").mockReturnValue(T1);
    expect(generateSlug("Vereinsmeisterschaft 2026")).toBe(
      `vereinsmeisterschaft-2026-${T1.toString(36)}`,
    );
    expect(generateSlug("Hi")).toBe(`tournament-${T1.toString(36)}`);
    expect(generateSlug("")).toBe(`tournament-${T1.toString(36)}`);
  });
});

describe("deriveSlug keeps the uniqueness suffix under truncation", () => {
  it("copying a tournament with an 80-char publicSlug does NOT return the source slug", () => {
    // publicSlug is user-settable up to exactly 80 chars (validations/tournament.ts); the
    // copy route calls deriveSlug(source.publicSlug, "copy"). Pre-fix this
    // returned the source slug verbatim → guaranteed P2002 on the first copy.
    vi.spyOn(Date, "now").mockReturnValue(T1);
    const source = "x".repeat(80);
    const derived = deriveSlug(source, "copy");
    expect(derived).not.toBe(source);
    expect(derived.endsWith(`-${T1.toString(36)}`)).toBe(true);
    expect(derived.length).toBeLessThanOrEqual(80);
  });

  it("two copies of a long-slugged tournament get DIFFERENT slugs", () => {
    // Pre-fix, a source slug of ≥74 chars truncated the suffix completely,
    // so the SECOND copy collided with the first.
    const source = "s".repeat(74);
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(T1);
    const first = deriveSlug(source, "copy");
    now.mockReturnValue(T2);
    const second = deriveSlug(source, "copy");
    expect(first).not.toBe(second);
  });

  it("is unchanged for realistic short sources (regression guard)", () => {
    vi.spyOn(Date, "now").mockReturnValue(T1);
    expect(deriveSlug("my-open-2026", "copy")).toBe(
      `my-open-2026-copy-${T1.toString(36)}`,
    );
    expect(deriveSlug("my-open-2026")).toBe(`my-open-2026-${T1.toString(36)}`);
    expect(deriveSlug("my-open-2026", "Gruppe Ä")).toBe(
      `my-open-2026-gruppe-ae-${T1.toString(36)}`,
    );
  });

  it("stays within 80 chars and keeps the suffix for long source+label combos", () => {
    vi.spyOn(Date, "now").mockReturnValue(T1);
    const derived = deriveSlug("t".repeat(70), "Landesliga Staffel Nord");
    expect(derived.length).toBeLessThanOrEqual(80);
    expect(derived.endsWith(`-${T1.toString(36)}`)).toBe(true);
  });
});
