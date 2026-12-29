import { describe, it, expect } from "vitest";
import { parseTeamRegistrationData } from "../approve-team";
import {
  InvalidRegistrationDataError,
  readRegistrationEnvelope,
  buildApprovedPlayerData,
} from "../approve-player";

const storedTeamData = {
  name: "SC Beispielstadt I",
  shortName: "SCB I",
  captainName: "Max Mustermann",
  players: [
    { name: "Anna Beispiel", ratingNational: 1900, ratingInternational: 1850 },
    { name: "Bernd Beispiel", ratingNational: 1800, ratingInternational: 0 },
    { name: "Clara Beispiel", ratingNational: 1700, ratingInternational: 0 },
  ],
  _registrant: {
    registrantName: "Max Mustermann",
    registrantRelationship: "OTHER",
  },
  _consents: {
    acceptedPrivacyVersion: "1.0",
    photoConsent: true,
    profileConsent: false,
  },
  _preferredLocale: "de",
  _userId: "user-captain-1",
};

describe("parseTeamRegistrationData", () => {
  it("parses a stored teamData envelope", () => {
    const parsed = parseTeamRegistrationData("reg-1", storedTeamData);
    expect(parsed.name).toBe("SC Beispielstadt I");
    expect(parsed.players.map((p) => p.name)).toEqual([
      "Anna Beispiel",
      "Bernd Beispiel",
      "Clara Beispiel",
    ]);
  });

  it("throws InvalidRegistrationDataError for a roster-less blob", () => {
    expect(() =>
      parseTeamRegistrationData("reg-1", { name: "SC X" })
    ).toThrow(InvalidRegistrationDataError);
  });

  it("throws InvalidRegistrationDataError for a nameless team", () => {
    expect(() =>
      parseTeamRegistrationData("reg-1", { ...storedTeamData, name: "" })
    ).toThrow(InvalidRegistrationDataError);
  });
});

describe("team registration envelope + player data reuse", () => {
  it("readRegistrationEnvelope reads the team-level envelope fields", () => {
    const envelope = readRegistrationEnvelope(storedTeamData);
    expect(envelope.userId).toBe("user-captain-1");
    expect(envelope.photoConsent).toBe(true);
    expect(envelope.profileConsent).toBe(false);
    expect(envelope.preferredLocale).toBe("de");
    expect(envelope.registrant?.registrantRelationship).toBe("OTHER");
  });

  it("buildApprovedPlayerData builds board players with consecutive ranks", () => {
    const parsed = parseTeamRegistrationData("reg-1", storedTeamData);
    const envelope = readRegistrationEnvelope(storedTeamData);
    const rows = parsed.players.map((player, i) =>
      buildApprovedPlayerData(player, envelope, "user-captain-1", {
        tournamentId: "t-1",
        defaultFeeStatus: "UNPAID",
        startingRank: 5 + i,
        roundsExist: false,
        email: "captain@example.com",
      })
    );
    expect(rows.map((r) => r.startingRank)).toEqual([5, 6, 7]);
    expect(rows[0].name).toBe("Anna Beispiel");
    expect(rows[0].photoConsent).toBe(true);
    // Captain relationship is OTHER — profile auto-claim stays off, but the
    // registrant block is still recorded on the player.
    expect(rows[0].registeredBy).toMatchObject({
      registrantRelationship: "OTHER",
    });
    // roundsExist=false → no atStart snapshot at insert time.
    expect(rows[0].ratingNationalAtStart).toBeUndefined();
  });

  it("snapshots atStart ratings for late entries (rounds exist)", () => {
    const parsed = parseTeamRegistrationData("reg-1", storedTeamData);
    const envelope = readRegistrationEnvelope(storedTeamData);
    const row = buildApprovedPlayerData(parsed.players[0], envelope, null, {
      tournamentId: "t-1",
      defaultFeeStatus: "PAID",
      startingRank: 1,
      roundsExist: true,
      email: "captain@example.com",
    });
    expect(row.ratingNationalAtStart).toBe(1900);
    expect(row.ratingInternationalAtStart).toBe(1850);
    expect(row.entryFeeStatus).toBe("PAID");
  });
});
