import { describe, it, expect, beforeEach } from "vitest";
import {
  ERASURE_GRACE_DAYS,
  computeExecuteAt,
  anonymizedPlayerFields,
  isErasureExecutable,
  generateErasureSignature,
} from "../erasure";

beforeEach(() => {
  process.env.NEXTAUTH_SECRET = "test-secret";
});

describe("computeExecuteAt", () => {
  it("returns now + 7 days", () => {
    const now = new Date("2026-04-01T00:00:00Z");
    const out = computeExecuteAt(now);
    expect(out.getTime() - now.getTime()).toBe(ERASURE_GRACE_DAYS * 24 * 60 * 60 * 1000);
  });
});

describe("anonymizedPlayerFields", () => {
  it("returns the same name for the same profileKey (deterministic)", () => {
    const a = anonymizedPlayerFields("fide-12345");
    const b = anonymizedPlayerFields("fide-12345");
    expect(a.name).toBe(b.name);
  });

  it("returns different names for different profileKeys", () => {
    const a = anonymizedPlayerFields("fide-12345");
    const b = anonymizedPlayerFields("fide-67890");
    expect(a.name).not.toBe(b.name);
  });

  it("nulls all PII fields", () => {
    const out = anonymizedPlayerFields("fide-12345");
    expect(out.email).toBeNull();
    expect(out.nationalId).toBeNull();
    expect(out.pkz).toBeNull();
    expect(out.dwzIndex).toBeNull();
    expect(out.fideId).toBeNull();
    expect(out.birthDate).toBeNull();
    expect(out.registeredBy).toBeNull();
    // Free-text remarks may name or describe the person.
    expect(out.publicRemark).toBeNull();
    expect(out.staffRemark).toBeNull();
  });

  it("name follows 'Anonym-{6 hex chars}' pattern", () => {
    const out = anonymizedPlayerFields("fide-12345");
    expect(out.name).toMatch(/^Anonym-[a-f0-9]{6}$/);
  });

  it("sets profileConsent to OPT_OUT", () => {
    const out = anonymizedPlayerFields("fide-12345");
    expect(out.profileConsent).toBe("OPT_OUT");
  });
});

describe("isErasureExecutable", () => {
  const now = new Date("2026-05-01T00:00:00Z");

  it("returns false if cancelled", () => {
    expect(
      isErasureExecutable(
        {
          executeAt: new Date("2026-04-01T00:00:00Z"), // already past
          executedAt: null,
          cancelledAt: new Date("2026-04-15T00:00:00Z"),
        },
        now
      )
    ).toBe(false);
  });

  it("returns false if already executed", () => {
    expect(
      isErasureExecutable(
        {
          executeAt: new Date("2026-04-01T00:00:00Z"),
          executedAt: new Date("2026-04-02T00:00:00Z"),
          cancelledAt: null,
        },
        now
      )
    ).toBe(false);
  });

  it("returns false if executeAt in the future", () => {
    expect(
      isErasureExecutable(
        {
          executeAt: new Date("2026-06-01T00:00:00Z"),
          executedAt: null,
          cancelledAt: null,
        },
        now
      )
    ).toBe(false);
  });

  it("returns true at executeAt boundary (inclusive)", () => {
    expect(
      isErasureExecutable(
        { executeAt: now, executedAt: null, cancelledAt: null },
        now
      )
    ).toBe(true);
  });

  it("returns true past executeAt", () => {
    expect(
      isErasureExecutable(
        {
          executeAt: new Date("2026-04-15T00:00:00Z"),
          executedAt: null,
          cancelledAt: null,
        },
        now
      )
    ).toBe(true);
  });
});

describe("generateErasureSignature", () => {
  it("is deterministic for same inputs", () => {
    const t = new Date("2026-05-01T00:00:00Z");
    const a = generateErasureSignature("fide-12345", t);
    const b = generateErasureSignature("fide-12345", t);
    expect(a).toBe(b);
  });

  it("differs across profileKey", () => {
    const t = new Date("2026-05-01T00:00:00Z");
    expect(generateErasureSignature("fide-12345", t)).not.toBe(
      generateErasureSignature("fide-67890", t)
    );
  });

  it("differs across requestedAt", () => {
    expect(
      generateErasureSignature("k", new Date("2026-05-01T00:00:00Z"))
    ).not.toBe(generateErasureSignature("k", new Date("2026-05-01T00:00:01Z")));
  });

  it("changes with secret", () => {
    const t = new Date("2026-05-01T00:00:00Z");
    process.env.NEXTAUTH_SECRET = "secret-A";
    const a = generateErasureSignature("k", t);
    process.env.NEXTAUTH_SECRET = "secret-B";
    const b = generateErasureSignature("k", t);
    expect(a).not.toBe(b);
  });
});
