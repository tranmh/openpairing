// Identity-comparison edges of isSameRegistrationIdentity and profile-key
// round-trip hazards that no existing test covered (audit batch 11).

import { describe, it, expect } from "vitest";
import {
  derivePlayerProfileKey,
  parsePlayerProfileKey,
  isSameRegistrationIdentity,
} from "../key";

describe("isSameRegistrationIdentity — mixed id availability falls through to name", () => {
  it("fideId on ONE side only → id branch skipped, name+birth decides (same person)", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "John Doe", fideId: "12345678", birthDate: "1990-05-01" },
        { name: "John Doe", birthDate: "1990-05-01" },
      ),
    ).toBe(true);
  });

  it("a's fideId vs b's pkz combo → no shared id class, name mismatch decides (different)", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "Anna Alpha", fideId: "111" },
        { name: "Berta Beta", pkz: "B12", dwzIndex: 5 },
      ),
    ).toBe(false);
  });

  it("whitespace-only fideId is treated as absent (falls through to nationalId)", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "A", fideId: "  ", nationalId: "DSB-1" },
        { name: "B", fideId: "222", nationalId: "DSB-1" },
      ),
    ).toBe(true);
  });

  it("an unparseable birthDate string counts as unknown → name alone matches", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "John Doe", birthDate: "not-a-date" },
        { name: "John Doe", birthDate: "1990-05-01" },
      ),
    ).toBe(true);
  });

  it("birth-year comparison is UTC-based (Dec-31 23:00Z stays in its own year)", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "John Doe", birthDate: new Date("1990-12-31T23:00:00Z") },
        { name: "John Doe", birthDate: "1990-06-15" },
      ),
    ).toBe(true);
    expect(
      isSameRegistrationIdentity(
        { name: "John Doe", birthDate: new Date("1990-12-31T23:00:00Z") },
        { name: "John Doe", birthDate: "1991-06-15" },
      ),
    ).toBe(false);
  });

  it("NFKD-equivalent names match (composed vs decomposed umlaut)", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "Müller, Max" }, // ü composed
        { name: "Müller, Max" }, // u + combining diaeresis
      ),
    ).toBe(true);
  });
});

describe("profile key round-trip — additional shapes", () => {
  it("dsb round-trips when the PKZ itself ends in a digit run", () => {
    const key = derivePlayerProfileKey({ pkz: "10029", dwzIndex: 41 });
    expect(key).toBe("dsb-10029-41");
    expect(parsePlayerProfileKey(key!)).toEqual({
      type: "dsb",
      pkz: "10029",
      dwzIndex: 41,
    });
  });

  it("greedy pkz capture: 'dsb-A-1-23' parses as pkz 'A-1', index 23 (matches derive)", () => {
    expect(derivePlayerProfileKey({ pkz: "A-1", dwzIndex: 23 })).toBe("dsb-A-1-23");
    expect(parsePlayerProfileKey("dsb-A-1-23")).toEqual({
      type: "dsb",
      pkz: "A-1",
      dwzIndex: 23,
    });
  });

  it("MARKED CURRENT BEHAVIOR: a whitespace-only fideId derives the unparseable key 'fide-'", () => {
    // derivePlayerProfileKey gates on truthiness BEFORE trimming, so a
    // whitespace-only fideId wins the precedence chain and yields "fide-",
    // which parsePlayerProfileKey rejects (null) — the row becomes
    // unreachable via any profile surface instead of falling through to
    // its pkz/nationalId/email identity. Degenerate input (parsers and the
    // player form trim), noted in docs/qa/test-audit.md; if derive is ever
    // changed to trim-first, update this pin.
    expect(derivePlayerProfileKey({ fideId: "   ", nationalId: "DSB-1" })).toBe("fide-");
    expect(parsePlayerProfileKey("fide-")).toBeNull();
  });
});
