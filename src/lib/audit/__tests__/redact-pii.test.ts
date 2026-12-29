/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import { AUDIT_REGISTRY } from "@/lib/audit/registry";
import { redactForPublic } from "@/lib/audit/redact";

/**
 * Defense-in-depth: a PLAYER_* event published to the public feed must not
 * leak any of the documented identity fields. Names are public-by-design
 * (shown in standings), but national IDs, FIDE IDs, German PKZ, contact
 * info, and dates of birth all qualify as PII under GDPR §4(1).
 */
const PII_FIELDS_REQUIRED = [
  "email",
  "phone",
  "birthDate",
  "address",
  "nationalId",
  "fideId",
  "pkz",
  // Staff-only, not PII: must never reach the public feed either.
  "staffRemark",
] as const;

describe("AUDIT_REGISTRY player-event redaction", () => {
  const playerEvents = ["PLAYER_ADDED", "PLAYER_UPDATED", "PLAYER_REMOVED"] as const;

  for (const type of playerEvents) {
    test(`${type} declares all PII fields in redactFields`, () => {
      const entry = AUDIT_REGISTRY[type];
      const declared = new Set(entry.redactFields ?? []);
      for (const field of PII_FIELDS_REQUIRED) {
        expect(
          declared.has(field),
          `${type}.redactFields is missing "${field}" — PII would leak through the public audit feed`,
        ).toBe(true);
      }
    });
  }

  const registrationEvents = [
    "REGISTRATION_CREATED",
    "REGISTRATION_APPROVED",
    "REGISTRATION_REJECTED",
    "REGISTRATION_DELETED",
  ] as const;

  for (const type of registrationEvents) {
    test(`${type} declares all PII fields in redactFields`, () => {
      const entry = AUDIT_REGISTRY[type];
      const declared = new Set(entry.redactFields ?? []);
      for (const field of PII_FIELDS_REQUIRED) {
        expect(
          declared.has(field),
          `${type}.redactFields is missing "${field}" — PII would leak through the public audit feed`,
        ).toBe(true);
      }
    });
  }
});

describe("redactForPublic strips every documented PII field", () => {
  test("PLAYER_UPDATED with full PII payload — none of the fields survive", () => {
    const out = redactForPublic({
      id: "e1",
      tournamentId: "t1",
      type: "PLAYER_UPDATED",
      severity: "NOTICE",
      actorKind: "USER",
      actorUserId: "u1",
      actorLabel: null,
      actor: { id: "u1", name: "Arbiter A", email: "a@x.com" },
      entityType: "player",
      entityId: "p1",
      payload: {
        before: {
          name: "Old Name",
          email: "old@example.com",
          phone: "+49 123 4567",
          birthDate: "1995-04-12",
          address: "Hauptstr. 1, Berlin",
          nationalId: "DE-12345",
          fideId: "1234567",
          pkz: "12345-X",
          rating: 1500,
        },
        after: {
          name: "New Name",
          email: "new@example.com",
          phone: "+49 123 9999",
          birthDate: "1995-04-12",
          address: "Andere Str. 5, Hamburg",
          nationalId: "DE-99999",
          fideId: "9999999",
          pkz: "99999-Y",
          rating: 1600,
        },
      },
      createdAt: new Date("2026-05-01T10:00:00Z"),
    });

    const beforeKeys = Object.keys(out.payload.before ?? {});
    const afterKeys = Object.keys(out.payload.after ?? {});

    for (const field of ["email", "phone", "birthDate", "address", "nationalId", "fideId", "pkz"]) {
      expect(beforeKeys).not.toContain(field);
      expect(afterKeys).not.toContain(field);
    }

    // Non-PII fields must survive (otherwise the public feed is useless).
    expect(out.payload.before).toMatchObject({ rating: 1500, name: "Old Name" });
    expect(out.payload.after).toMatchObject({ rating: 1600, name: "New Name" });

    // Stringified output never contains any leaked identifier.
    const json = JSON.stringify(out);
    expect(json).not.toContain("old@example.com");
    expect(json).not.toContain("new@example.com");
    expect(json).not.toContain("+49 123");
    expect(json).not.toContain("DE-12345");
    expect(json).not.toContain("DE-99999");
    expect(json).not.toContain("1234567");
    expect(json).not.toContain("9999999");
    expect(json).not.toContain("12345-X");
    expect(json).not.toContain("99999-Y");
    expect(json).not.toContain("Hauptstr.");
    expect(json).not.toContain("Andere Str.");
    expect(json).not.toContain("1995-04-12");
  });
});

describe("redactForPublic: the staff remark never reaches the public feed", () => {
  for (const type of ["PLAYER_ADDED", "PLAYER_UPDATED", "PLAYER_REMOVED"] as const) {
    test(`${type}: staffRemark is stripped, publicRemark stays`, () => {
      const out = redactForPublic({
        id: "e1",
        tournamentId: "t1",
        type,
        severity: "NOTICE",
        actorKind: "USER",
        actorUserId: "u1",
        actorLabel: null,
        actor: { id: "u1", name: "Arbiter A", email: "a@x.com" },
        entityType: "player",
        entityId: "p1",
        payload: {
          before: { name: "Anna", staffRemark: "owes the entry fee", publicRemark: "old public" },
          after: { name: "Anna", staffRemark: "paid in cash, keep receipt", publicRemark: "new public" },
        },
        createdAt: new Date("2026-05-01T10:00:00Z"),
      });
      expect(out.payload.before).not.toHaveProperty("staffRemark");
      expect(out.payload.after).not.toHaveProperty("staffRemark");
      expect(out.payload.after).toMatchObject({ publicRemark: "new public" });
      const json = JSON.stringify(out);
      expect(json).not.toContain("owes the entry fee");
      expect(json).not.toContain("keep receipt");
    });
  }
});
