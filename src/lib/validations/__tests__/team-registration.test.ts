import { describe, it, expect } from "vitest";
import {
  teamRegistrationSchema,
  teamRegistrationPlayerSchema,
} from "../team-registration";

const validPlayer = { name: "Anna Beispiel", ratingNational: 1500, ratingInternational: 0 };

const validSubmission = {
  teamName: "SC Beispielstadt I",
  teamShortName: "SCB I",
  captainName: "Max Mustermann",
  players: [validPlayer, { ...validPlayer, name: "Bernd Beispiel" }],
  consents: {
    acceptedPrivacyVersion: "1.0",
    photoConsent: false,
    profileConsent: false,
  },
};

describe("teamRegistrationSchema", () => {
  it("accepts a valid team submission", () => {
    const parsed = teamRegistrationSchema.parse(validSubmission);
    expect(parsed.teamName).toBe("SC Beispielstadt I");
    expect(parsed.players).toHaveLength(2);
    expect(parsed.consents.acceptedPrivacyVersion).toBe("1.0");
  });

  it("rejects a missing team name", () => {
    expect(() =>
      teamRegistrationSchema.parse({ ...validSubmission, teamName: "" })
    ).toThrow();
  });

  it("rejects an empty roster", () => {
    expect(() =>
      teamRegistrationSchema.parse({ ...validSubmission, players: [] })
    ).toThrow();
  });

  it("rejects more than 20 players", () => {
    const players = Array.from({ length: 21 }, (_, i) => ({
      ...validPlayer,
      name: `Spieler ${i + 1}`,
    }));
    expect(() =>
      teamRegistrationSchema.parse({ ...validSubmission, players })
    ).toThrow();
  });

  it("rejects a roster entry without a name", () => {
    expect(() =>
      teamRegistrationSchema.parse({
        ...validSubmission,
        players: [{ ...validPlayer, name: "" }],
      })
    ).toThrow();
  });

  it("rejects an unparseable birthDate on a roster entry", () => {
    expect(() =>
      teamRegistrationSchema.parse({
        ...validSubmission,
        players: [{ ...validPlayer, birthDate: "not-a-date" }],
      })
    ).toThrow();
  });

  it("requires the consents block", () => {
    const { consents: _consents, ...withoutConsents } = validSubmission;
    expect(() => teamRegistrationSchema.parse(withoutConsents)).toThrow();
  });
});

describe("teamRegistrationPlayerSchema", () => {
  it("strips per-player registrant/consent fields from the type", () => {
    const parsed = teamRegistrationPlayerSchema.parse({
      ...validPlayer,
      fideId: "12345678",
      club: "SC Beispielstadt",
    });
    expect(parsed).not.toHaveProperty("registrantRelationship");
    expect(parsed).not.toHaveProperty("acceptedPrivacyVersion");
    expect(parsed.club).toBe("SC Beispielstadt");
  });
});
