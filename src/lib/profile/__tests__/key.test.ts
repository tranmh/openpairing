import { describe, it, expect } from "vitest";
import {
  derivePlayerProfileKey,
  parsePlayerProfileKey,
  normalizePlayerName,
  isSameRegistrationIdentity,
} from "../key";

describe("derivePlayerProfileKey — precedence", () => {
  it("returns null when no identity fields present", () => {
    expect(derivePlayerProfileKey({})).toBeNull();
    expect(
      derivePlayerProfileKey({ fideId: null, pkz: null, dwzIndex: null, nationalId: null, email: null })
    ).toBeNull();
  });

  it("FIDE-ID wins over everything", () => {
    expect(
      derivePlayerProfileKey({
        fideId: "12345678",
        pkz: "B12",
        dwzIndex: 5,
        nationalId: "ABC",
        email: "p@example.com",
      })
    ).toBe("fide-12345678");
  });

  it("DSB combo (PKZ + dwzIndex) wins over nationalId/email", () => {
    expect(
      derivePlayerProfileKey({
        fideId: null,
        pkz: "B12",
        dwzIndex: 5,
        nationalId: "ABC",
        email: "p@example.com",
      })
    ).toBe("dsb-B12-5");
  });

  it("PKZ alone (no dwzIndex) falls through to nationalId", () => {
    expect(
      derivePlayerProfileKey({
        fideId: null,
        pkz: "B12",
        dwzIndex: null,
        nationalId: "ABC",
        email: "p@example.com",
      })
    ).toBe("nat-ABC");
  });

  it("dwzIndex = 0 still composes DSB key", () => {
    expect(
      derivePlayerProfileKey({
        fideId: null,
        pkz: "B12",
        dwzIndex: 0,
        nationalId: null,
        email: null,
      })
    ).toBe("dsb-B12-0");
  });

  it("nationalId-only", () => {
    expect(
      derivePlayerProfileKey({
        fideId: null,
        pkz: null,
        dwzIndex: null,
        nationalId: "DSB-987",
        email: null,
      })
    ).toBe("nat-DSB-987");
  });

  it("email-only → email-<sha256-prefix>", () => {
    const key = derivePlayerProfileKey({ email: "Player@Example.com" });
    expect(key).toMatch(/^email-[a-f0-9]{12}$/);
  });

  it("email is lowercased and trimmed before hashing", () => {
    const a = derivePlayerProfileKey({ email: "Player@Example.com" });
    const b = derivePlayerProfileKey({ email: "  player@example.com  " });
    expect(a).toBe(b);
  });

  it("trims whitespace on FIDE-ID", () => {
    expect(derivePlayerProfileKey({ fideId: "  98765  " })).toBe("fide-98765");
  });
});

describe("parsePlayerProfileKey — inverse of derivePlayerProfileKey", () => {
  it("round-trips a dsb key with a hyphenated PKZ", () => {
    const key = derivePlayerProfileKey({ pkz: "10-029", dwzIndex: 3 });
    expect(key).toBe("dsb-10-029-3");
    expect(parsePlayerProfileKey(key!)).toEqual({
      type: "dsb",
      pkz: "10-029",
      dwzIndex: 3,
    });
  });

  it("round-trips a dsb key with a PKZ containing several hyphens", () => {
    const key = derivePlayerProfileKey({ pkz: "A-1-B-2", dwzIndex: 12 });
    expect(parsePlayerProfileKey(key!)).toEqual({
      type: "dsb",
      pkz: "A-1-B-2",
      dwzIndex: 12,
    });
  });

  it("round-trips a simple dsb key (dwzIndex 0)", () => {
    const key = derivePlayerProfileKey({ pkz: "B12", dwzIndex: 0 });
    expect(key).toBe("dsb-B12-0");
    expect(parsePlayerProfileKey(key!)).toEqual({
      type: "dsb",
      pkz: "B12",
      dwzIndex: 0,
    });
  });

  it("rejects malformed dsb keys (no index / empty pkz)", () => {
    expect(parsePlayerProfileKey("dsb-B12")).toBeNull();
    expect(parsePlayerProfileKey("dsb--5")).toBeNull();
    expect(parsePlayerProfileKey("dsb-")).toBeNull();
    expect(parsePlayerProfileKey("dsb-B12-x")).toBeNull();
  });

  it("round-trips fide keys (derive allows arbitrary id content)", () => {
    const key = derivePlayerProfileKey({ fideId: "12345678" });
    expect(parsePlayerProfileKey(key!)).toEqual({ type: "fide", fideId: "12345678" });
  });

  it("round-trips nat keys even when the national id contains hyphens", () => {
    const key = derivePlayerProfileKey({ nationalId: "DSB-987" });
    expect(key).toBe("nat-DSB-987");
    expect(parsePlayerProfileKey(key!)).toEqual({ type: "nat", nationalId: "DSB-987" });
  });

  it("round-trips email keys", () => {
    const key = derivePlayerProfileKey({ email: "p@example.com" })!;
    const parsed = parsePlayerProfileKey(key);
    expect(parsed).toEqual({ type: "email", hash: key.slice("email-".length) });
  });

  it("returns null for unknown prefixes and empty bodies", () => {
    expect(parsePlayerProfileKey("bogus-123")).toBeNull();
    expect(parsePlayerProfileKey("")).toBeNull();
    expect(parsePlayerProfileKey("fide-")).toBeNull();
    expect(parsePlayerProfileKey("nat-")).toBeNull();
    expect(parsePlayerProfileKey("email-")).toBeNull();
  });
});

describe("normalizePlayerName", () => {
  it("kebab-cases simple names", () => {
    expect(normalizePlayerName("Anna Müller")).toBe("anna-muller");
  });

  it("strips punctuation, multiple spaces collapse to one hyphen", () => {
    expect(normalizePlayerName("Smith,  John   Q.")).toBe("smith-john-q");
  });

  it("strips diacritics", () => {
    expect(normalizePlayerName("François Étienne")).toBe("francois-etienne");
  });

  it("collapses repeated hyphens", () => {
    expect(normalizePlayerName("a--b---c")).toBe("a-b-c");
  });
});

describe("isSameRegistrationIdentity — duplicate-registration identity key", () => {
  it("matches identical name + birthDate (the double-click case)", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "John Doe", birthDate: "1990-05-01" },
        { name: "John Doe", birthDate: "1990-05-01" },
      ),
    ).toBe(true);
  });

  it("does NOT match same name with different birth years (two kids, one mailbox)", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "Kim Tran", birthDate: "2012-03-01" },
        { name: "Kim Tran", birthDate: "2014-08-09" },
      ),
    ).toBe(false);
  });

  it("does NOT match different names", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "Anna Tran", birthDate: "2012-03-01" },
        { name: "Kim Tran", birthDate: "2012-03-01" },
      ),
    ).toBe(false);
  });

  it("matches same name when birthDate is missing on one side", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "John Doe" },
        { name: "John Doe", birthDate: "1990-05-01" },
      ),
    ).toBe(true);
  });

  it("normalizes case, whitespace, and diacritics in names", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "  max   MÜLLER " },
        { name: "Max Muller" },
      ),
    ).toBe(true);
  });

  it("FIDE-ID on both sides decides — same id, different display names → same person", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "Jon Doe", fideId: "12345678" },
        { name: "John Doe", fideId: " 12345678 " },
      ),
    ).toBe(true);
  });

  it("FIDE-ID on both sides decides — different ids → different persons even with same name+birth", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "John Doe", fideId: "111", birthDate: "1990-05-01" },
        { name: "John Doe", fideId: "222", birthDate: "1990-05-01" },
      ),
    ).toBe(false);
  });

  it("nationalId on both sides decides when FIDE-ID is absent", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "A", nationalId: "DSB-1" },
        { name: "B", nationalId: "DSB-1" },
      ),
    ).toBe(true);
    expect(
      isSameRegistrationIdentity(
        { name: "Same Name", nationalId: "DSB-1" },
        { name: "Same Name", nationalId: "DSB-2" },
      ),
    ).toBe(false);
  });

  it("DSB combo (pkz + dwzIndex) on both sides decides", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "A", pkz: "B12", dwzIndex: 5 },
        { name: "B", pkz: "B12", dwzIndex: 5 },
      ),
    ).toBe(true);
    expect(
      isSameRegistrationIdentity(
        { name: "Same Name", pkz: "B12", dwzIndex: 5 },
        { name: "Same Name", pkz: "B12", dwzIndex: 6 },
      ),
    ).toBe(false);
  });

  it("accepts Date objects for birthDate (Player rows) and date strings (registration JSON)", () => {
    expect(
      isSameRegistrationIdentity(
        { name: "John Doe", birthDate: new Date("1990-05-01T00:00:00Z") },
        { name: "John Doe", birthDate: "1990-05-01" },
      ),
    ).toBe(true);
  });

  it("keeps non-Latin names distinct instead of collapsing them to empty", () => {
    expect(
      isSameRegistrationIdentity({ name: "李四" }, { name: "王五" }),
    ).toBe(false);
  });
});
