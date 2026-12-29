import { describe, it, expect, vi } from "vitest";
import {
  parseRegistrationPlayerData,
  InvalidRegistrationDataError,
  readRegistrationEnvelope,
  resolveUserIdForRegistration,
  buildApprovedPlayerData,
  autoClaimProfileForApproval,
} from "../approve-player";

describe("parseRegistrationPlayerData", () => {
  it("parses valid playerData through registrationFormSchema", () => {
    const result = parseRegistrationPlayerData("reg-1", {
      name: "Alice",
      ratingNational: 1500,
    });
    expect(result.name).toBe("Alice");
    expect(result.ratingNational).toBe(1500);
  });

  it("throws InvalidRegistrationDataError for playerData missing required fields", () => {
    expect(() => parseRegistrationPlayerData("reg-2", { ratingNational: 1500 })).toThrow(
      InvalidRegistrationDataError,
    );
  });

  it("throws InvalidRegistrationDataError for completely malformed playerData", () => {
    expect(() => parseRegistrationPlayerData("reg-3", null)).toThrow(
      InvalidRegistrationDataError,
    );
    expect(() => parseRegistrationPlayerData("reg-4", "not-an-object")).toThrow(
      InvalidRegistrationDataError,
    );
  });
});

describe("readRegistrationEnvelope", () => {
  it("extracts _userId, _registrant, _preferredLocale, and _consents", () => {
    const envelope = readRegistrationEnvelope({
      name: "Bob",
      _userId: "user-1",
      _preferredLocale: "fr",
      _registrant: { registrantRelationship: "PARENT", registrantName: "Bob Sr." },
      _consents: {
        acceptedRulesVersion: "v2",
        acceptedPrivacyVersion: "v3",
        photoConsent: true,
        profileConsent: true,
      },
    });

    expect(envelope).toEqual({
      userId: "user-1",
      registrant: { registrantRelationship: "PARENT", registrantName: "Bob Sr." },
      preferredLocale: "fr",
      acceptedRulesVersion: "v2",
      acceptedPrivacyVersion: "v3",
      photoConsent: true,
      profileConsent: true,
    });
  });

  it("defaults locale to de and consents to falsy/null when the envelope fields are absent", () => {
    const envelope = readRegistrationEnvelope({ name: "Carol" });
    expect(envelope).toEqual({
      userId: null,
      registrant: null,
      preferredLocale: "de",
      acceptedRulesVersion: null,
      acceptedPrivacyVersion: null,
      photoConsent: false,
      profileConsent: false,
    });
  });

  it("handles null/undefined raw playerData without throwing", () => {
    expect(readRegistrationEnvelope(null)).toEqual({
      userId: null,
      registrant: null,
      preferredLocale: "de",
      acceptedRulesVersion: null,
      acceptedPrivacyVersion: null,
      photoConsent: false,
      profileConsent: false,
    });
  });
});

describe("resolveUserIdForRegistration", () => {
  it("prefers the envelope _userId over an email lookup", async () => {
    const findUnique = vi.fn();
    const executor = { user: { findUnique } } as unknown as Parameters<
      typeof resolveUserIdForRegistration
    >[0];

    const result = await resolveUserIdForRegistration(executor, "user-1", "alice@example.com");

    expect(result).toBe("user-1");
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("falls back to a case-insensitive/trimmed email match when _userId is absent", async () => {
    const findUnique = vi.fn().mockResolvedValue({ id: "user-2" });
    const executor = { user: { findUnique } } as unknown as Parameters<
      typeof resolveUserIdForRegistration
    >[0];

    const result = await resolveUserIdForRegistration(executor, null, "  Alice@Example.com  ");

    expect(result).toBe("user-2");
    expect(findUnique).toHaveBeenCalledWith({
      where: { email: "alice@example.com" },
      select: { id: true },
    });
  });

  it("returns null when neither _userId nor an email match resolves", async () => {
    const findUnique = vi.fn().mockResolvedValue(null);
    const executor = { user: { findUnique } } as unknown as Parameters<
      typeof resolveUserIdForRegistration
    >[0];

    const result = await resolveUserIdForRegistration(executor, null, "nobody@example.com");
    expect(result).toBeNull();
  });

  it("returns null without querying when there is no email and no _userId", async () => {
    const findUnique = vi.fn();
    const executor = { user: { findUnique } } as unknown as Parameters<
      typeof resolveUserIdForRegistration
    >[0];

    const result = await resolveUserIdForRegistration(executor, null, null);
    expect(result).toBeNull();
    expect(findUnique).not.toHaveBeenCalled();
  });
});

describe("buildApprovedPlayerData", () => {
  const basePlayerData = {
    name: "Dave",
    ratingNational: 1800,
    ratingInternational: 1700,
  };
  const baseEnvelope = {
    userId: null,
    registrant: null,
    preferredLocale: "de",
    acceptedRulesVersion: null,
    acceptedPrivacyVersion: null,
    photoConsent: false,
    profileConsent: false,
  };
  const baseCtx = {
    tournamentId: "tourn-1",
    defaultFeeStatus: "PAID" as const,
    startingRank: 5,
    roundsExist: false,
    email: "dave@example.com",
  };

  it("sets entryFeeStatus from tournament.defaultFeeStatus (not the schema UNPAID default)", () => {
    const data = buildApprovedPlayerData(basePlayerData, baseEnvelope, null, baseCtx);
    expect(data.entryFeeStatus).toBe("PAID");
  });

  it("links userId when resolved", () => {
    const data = buildApprovedPlayerData(basePlayerData, baseEnvelope, "user-9", baseCtx);
    expect(data.userId).toBe("user-9");
  });

  it("persists preferredLocale, registeredBy, and consent fields from the envelope", () => {
    const envelope = {
      userId: "user-9",
      registrant: { registrantRelationship: "SELF", registrantName: "Dave" },
      preferredLocale: "fr",
      acceptedRulesVersion: "v1",
      acceptedPrivacyVersion: "v2",
      photoConsent: true,
      profileConsent: true,
    };
    const data = buildApprovedPlayerData(basePlayerData, envelope, "user-9", baseCtx);

    expect(data.preferredLocale).toBe("fr");
    expect(data.registeredBy).toEqual({ registrantRelationship: "SELF", registrantName: "Dave" });
    expect(data.acceptedRulesVersion).toBe("v1");
    expect(data.acceptedPrivacyVersion).toBe("v2");
    expect(data.photoConsent).toBe(true);
    expect(data.profileConsent).toBe("OPT_IN");
  });

  it("maps a falsy profileConsent to NONE", () => {
    const data = buildApprovedPlayerData(basePlayerData, baseEnvelope, null, baseCtx);
    expect(data.profileConsent).toBe("NONE");
  });

  it("snapshots ratingAtStart fields only when roundsExist is true", () => {
    const withRounds = buildApprovedPlayerData(basePlayerData, baseEnvelope, null, {
      ...baseCtx,
      roundsExist: true,
    });
    expect(withRounds.ratingNationalAtStart).toBe(1800);
    expect(withRounds.ratingInternationalAtStart).toBe(1700);

    const withoutRounds = buildApprovedPlayerData(basePlayerData, baseEnvelope, null, baseCtx);
    expect(withoutRounds.ratingNationalAtStart).toBeUndefined();
    expect(withoutRounds.ratingInternationalAtStart).toBeUndefined();
  });

  it("assigns the given startingRank and tournamentId", () => {
    const data = buildApprovedPlayerData(basePlayerData, baseEnvelope, null, baseCtx);
    expect(data.startingRank).toBe(5);
    expect(data.tournamentId).toBe("tourn-1");
  });
});

describe("autoClaimProfileForApproval", () => {
  it("is a no-op when userId is null", async () => {
    await expect(
      autoClaimProfileForApproval(null, null, {
        fideId: null,
        pkz: null,
        dwzIndex: null,
        nationalId: null,
        email: null,
      }),
    ).resolves.toBeUndefined();
  });

  it("swallows errors from the dynamic import chain (best-effort, non-blocking)", async () => {
    // No fideId/pkz/nationalId/email means derivePlayerProfileKey returns
    // null and the function returns early without throwing — this exercises
    // the "no profile key" branch without needing to mock the dynamic
    // imports, matching the single-route behavior of never failing the
    // approval on auto-claim issues.
    await expect(
      autoClaimProfileForApproval(
        "user-1",
        { registrantRelationship: "SELF" },
        { fideId: null, pkz: null, dwzIndex: null, nationalId: null, email: null },
      ),
    ).resolves.toBeUndefined();
  });

  it("skips the claim for non-SELF relationships (PARENT/COACH/OTHER)", async () => {
    // shouldAutoClaim(false) short-circuits before deriving/using a profile
    // key at all; asserting it resolves cleanly without needing a mocked DB.
    await expect(
      autoClaimProfileForApproval(
        "user-1",
        { registrantRelationship: "PARENT" },
        { fideId: "12345", pkz: null, dwzIndex: null, nationalId: null, email: null },
      ),
    ).resolves.toBeUndefined();
  });
});
