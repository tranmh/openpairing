import { describe, it, expect } from "vitest";
import {
  registrationFormSchema,
  magicLinkRequestSchema,
  registrationApprovalSchema,
  bulkRegistrationActionSchema,
  bulkRegistrationSchema,
  registrantBlockSchema,
  consentBlockSchema,
} from "../registration";

describe("registrationFormSchema", () => {
  it("accepts valid registration data", () => {
    const result = registrationFormSchema.parse({
      name: "John Doe",
      ratingNational: 1500,
      ratingInternational: 1600,
    });
    expect(result.name).toBe("John Doe");
    expect(result.ratingNational).toBe(1500);
  });

  it("requires a name", () => {
    expect(() =>
      registrationFormSchema.parse({ name: "", ratingNational: 0 })
    ).toThrow();
  });

  it("defaults ratings to 0", () => {
    const result = registrationFormSchema.parse({ name: "Test" });
    expect(result.ratingNational).toBe(0);
    expect(result.ratingInternational).toBe(0);
  });

  it("accepts optional fields", () => {
    const result = registrationFormSchema.parse({
      name: "Jane",
      title: "WGM",
      federation: "AUT",
      fideId: "12345678",
      nationalId: "9999",
      club: "Chess Club",
      sex: "F",
      birthDate: "2000-01-01",
    });
    expect(result.title).toBe("WGM");
    expect(result.federation).toBe("AUT");
    expect(result.fideId).toBe("12345678");
  });

  it("rejects negative ratings", () => {
    expect(() =>
      registrationFormSchema.parse({
        name: "Test",
        ratingNational: -100,
      })
    ).toThrow();
  });

  it("rejects non-integer ratings", () => {
    expect(() =>
      registrationFormSchema.parse({
        name: "Test",
        ratingNational: 15.5,
      })
    ).toThrow();
  });

  it("rejects null name", () => {
    expect(() =>
      registrationFormSchema.parse({ name: null })
    ).toThrow();
  });

  it("rejects missing name (empty object)", () => {
    expect(() => registrationFormSchema.parse({})).toThrow();
  });

  it("accepts ratings up to 4000 and refuses an implausible one (99999)", () => {
    expect(registrationFormSchema.parse({ name: "Test", ratingNational: 4000 }).ratingNational).toBe(4000);
    expect(registrationFormSchema.safeParse({ name: "Test", ratingNational: 99999 }).success).toBe(false);
  });

  it("accepts clubNumber of 0", () => {
    const result = registrationFormSchema.parse({
      name: "Test",
      clubNumber: 0,
    });
    expect(result.clubNumber).toBe(0);
  });

  it("rejects negative clubNumber", () => {
    expect(() =>
      registrationFormSchema.parse({
        name: "Test",
        clubNumber: -1,
      })
    ).toThrow();
  });

  it("rejects non-integer clubNumber", () => {
    expect(() =>
      registrationFormSchema.parse({
        name: "Test",
        clubNumber: 1.5,
      })
    ).toThrow();
  });

  it("round-trips dwzIndex so it survives to Player creation (+276 fix)", () => {
    // The DSB profile picker carries the DWZ index; approval reads
    // playerData.dwzIndex and stores it on the Player. The schema must keep it.
    const result = registrationFormSchema.parse({
      name: "Muster, Max",
      ratingNational: 2056,
      dwzIndex: 87,
    });
    expect(result.dwzIndex).toBe(87);
  });

  it("leaves dwzIndex undefined when not provided", () => {
    const result = registrationFormSchema.parse({ name: "Test" });
    expect(result.dwzIndex).toBeUndefined();
  });

  it("rejects non-integer dwzIndex", () => {
    expect(() =>
      registrationFormSchema.parse({ name: "Test", dwzIndex: 1.5 })
    ).toThrow();
  });

  it("accepts unicode characters in name", () => {
    const result = registrationFormSchema.parse({
      name: "José García 李明",
    });
    expect(result.name).toBe("José García 李明");
  });
});

describe("magicLinkRequestSchema", () => {
  it("accepts a valid email", () => {
    const result = magicLinkRequestSchema.parse({ email: "test@example.com" });
    expect(result.email).toBe("test@example.com");
  });

  it("rejects invalid email format", () => {
    expect(() =>
      magicLinkRequestSchema.parse({ email: "not-an-email" })
    ).toThrow();
  });

  it("rejects empty email", () => {
    expect(() => magicLinkRequestSchema.parse({ email: "" })).toThrow();
  });
});

describe("registrationApprovalSchema", () => {
  it("accepts APPROVED status", () => {
    const result = registrationApprovalSchema.parse({ status: "APPROVED" });
    expect(result.status).toBe("APPROVED");
  });

  it("accepts REJECTED status with note", () => {
    const result = registrationApprovalSchema.parse({
      status: "REJECTED",
      rejectionNote: "Age restriction",
    });
    expect(result.status).toBe("REJECTED");
    expect(result.rejectionNote).toBe("Age restriction");
  });

  it("rejects invalid status", () => {
    expect(() =>
      registrationApprovalSchema.parse({ status: "PENDING" })
    ).toThrow();
  });
});

describe("registrantBlockSchema (player journey bundle)", () => {
  it("defaults relationship to SELF", () => {
    const r = registrantBlockSchema.parse({});
    expect(r.registrantRelationship).toBe("SELF");
  });

  it("accepts PARENT relationship", () => {
    const r = registrantBlockSchema.parse({ registrantRelationship: "PARENT" });
    expect(r.registrantRelationship).toBe("PARENT");
  });

  it("rejects unknown relationship", () => {
    expect(() =>
      registrantBlockSchema.parse({ registrantRelationship: "GUARDIAN" as never })
    ).toThrow();
  });

  it("registrantName is optional", () => {
    expect(() => registrantBlockSchema.parse({})).not.toThrow();
  });
});

describe("consentBlockSchema (player journey bundle)", () => {
  it("defaults photoConsent and profileConsent to false", () => {
    const c = consentBlockSchema.parse({});
    expect(c.photoConsent).toBe(false);
    expect(c.profileConsent).toBe(false);
  });

  it("accepts explicit consent flags", () => {
    const c = consentBlockSchema.parse({
      acceptedRulesVersion: "v1",
      acceptedPrivacyVersion: "1.0",
      photoConsent: true,
      profileConsent: true,
    });
    expect(c.acceptedRulesVersion).toBe("v1");
    expect(c.acceptedPrivacyVersion).toBe("1.0");
    expect(c.photoConsent).toBe(true);
    expect(c.profileConsent).toBe(true);
  });
});

describe("bulkRegistrationSchema (player journey bundle)", () => {
  it("accepts registrant + 1 player", () => {
    const out = bulkRegistrationSchema.parse({
      registrant: { registrantRelationship: "SELF" },
      consents: { acceptedPrivacyVersion: "1.0" },
      players: [{ name: "Anna", ratingNational: 1500 }],
    });
    expect(out.players).toHaveLength(1);
    expect(out.registrant.registrantRelationship).toBe("SELF");
    expect(out.consents.photoConsent).toBe(false);
  });

  it("accepts registrant + multiple players (parent registers kids)", () => {
    const out = bulkRegistrationSchema.parse({
      registrant: { registrantName: "Parent", registrantRelationship: "PARENT" },
      consents: { acceptedRulesVersion: "v1", acceptedPrivacyVersion: "1.0", photoConsent: true },
      players: [
        { name: "Kid 1" },
        { name: "Kid 2" },
        { name: "Kid 3" },
      ],
    });
    expect(out.players).toHaveLength(3);
    expect(out.consents.photoConsent).toBe(true);
  });

  it("rejects empty players array", () => {
    expect(() =>
      bulkRegistrationSchema.parse({
        registrant: {},
        consents: {},
        players: [],
      })
    ).toThrow();
  });

  it("rejects more than 20 players", () => {
    const players = Array.from({ length: 21 }, (_, i) => ({ name: `Player ${i}` }));
    expect(() =>
      bulkRegistrationSchema.parse({
        registrant: {},
        consents: {},
        players,
      })
    ).toThrow();
  });

  it("accepts exactly 20 players (boundary)", () => {
    const players = Array.from({ length: 20 }, (_, i) => ({ name: `Player ${i}` }));
    const out = bulkRegistrationSchema.parse({
      registrant: {},
      consents: {},
      players,
    });
    expect(out.players).toHaveLength(20);
  });

  it("each player must still have a name", () => {
    expect(() =>
      bulkRegistrationSchema.parse({
        registrant: {},
        consents: {},
        players: [{ name: "" }],
      })
    ).toThrow();
  });
});

describe("bulkRegistrationActionSchema", () => {
  it("accepts valid bulk action", () => {
    const result = bulkRegistrationActionSchema.parse({
      ids: ["id1", "id2"],
      status: "APPROVED",
    });
    expect(result.ids).toHaveLength(2);
  });

  it("requires at least one id", () => {
    expect(() =>
      bulkRegistrationActionSchema.parse({ ids: [], status: "APPROVED" })
    ).toThrow();
  });

  it("rejects invalid status", () => {
    expect(() =>
      bulkRegistrationActionSchema.parse({
        ids: ["id1"],
        status: "INVALID",
      })
    ).toThrow();
  });
});
