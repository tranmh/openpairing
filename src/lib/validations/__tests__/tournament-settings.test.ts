import { describe, it, expect } from "vitest";
import { ZodError } from "zod";
import { parseTournamentSettingsUpdate, storedTournamentFormValues } from "../tournament-settings";

/** A stored Tournament row as Prisma returns it (nulls, Dates, extra columns). */
const row = {
  id: "t1",
  status: "IN_PROGRESS",
  name: "Open",
  type: "SWISS",
  visibility: "PUBLISHED",
  remarks: null,
  email: null,
  timeControlType: "STANDARD",
  rounds: 7,
  dateFrom: new Date("2026-05-01T00:00:00.000Z"),
  dateTo: null,
  sortingDisplay: "NAT_THEN_INT_RATING",
  colorForHome: "WHITE",
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  ratedFide: false,
  ratedNational: true,
  fideRatingType: "FIDE_STANDARD",
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
  clubProtection: true,
  clubProtectionUntilRound: null,
  clubProtectionMinScore: null,
  rrHostPlayerId: null,
  eventId: null,
  publicSlug: "open-2026",
};

function issues(fn: () => unknown): string[] {
  try {
    fn();
  } catch (e) {
    if (e instanceof ZodError) return e.issues.map((i) => i.path.join("."));
    throw e;
  }
  return [];
}

describe("storedTournamentFormValues", () => {
  it("keeps the form's keys, dates as ISO strings, drops nulls a field rejects", () => {
    const v = storedTournamentFormValues(row);
    expect(v).not.toHaveProperty("id");
    expect(v).not.toHaveProperty("status");
    expect(v).not.toHaveProperty("remarks");
    expect(v).not.toHaveProperty("email");
    expect(v.dateFrom).toBe("2026-05-01T00:00:00.000Z");
    expect(v.eventId).toBeNull(); // eventId accepts null
  });
});

describe("parseTournamentSettingsUpdate (F-B11)", () => {
  it("a partial body is valid: nothing the row has is required", () => {
    const v = parseTournamentSettingsUpdate({ rrHostPlayerId: "p3" }, row);
    expect(v).toMatchObject({ name: "Open", rounds: 7, rrHostPlayerId: "p3" });
  });

  it("the cross-field rules see the stored value of an omitted field", () => {
    expect(parseTournamentSettingsUpdate({ clubProtectionUntilRound: 3 }, row).clubProtectionUntilRound).toBe(3);
    expect(issues(() => parseTournamentSettingsUpdate({ clubProtectionUntilRound: 3 }, { ...row, clubProtection: false })))
      .toEqual(["clubProtectionUntilRound"]);
    expect(issues(() => parseTournamentSettingsUpdate({ clubProtection: false }, { ...row, clubProtectionUntilRound: 3 })))
      .toEqual(["clubProtectionUntilRound"]);
  });

  it("a team bye's stored match points are checked against a changed scoring system", () => {
    const team = { ...row, type: "SWISS_TEAM", boardCount: 4, pairingsAccordingTo: "MATCH_POINTS_2_1_0", matchPointsForBye: 2 };
    expect(issues(() => parseTournamentSettingsUpdate({ pairingsAccordingTo: "GAME_POINTS_1_HALF_0" }, team)))
      .toEqual([]);
    expect(issues(() => parseTournamentSettingsUpdate({ pairingsAccordingTo: "GAME_POINTS_3_1_0" }, team)))
      .toEqual(["matchPointsForBye"]);
  });

  it("a sent field is validated on its own", () => {
    expect(issues(() => parseTournamentSettingsUpdate({ name: "" }, row))).toEqual(["name"]);
    expect(issues(() => parseTournamentSettingsUpdate({ rounds: 0 }, row))).toEqual(["rounds"]);
  });

  it("a body naming no form field answers the required fields' 400 as before", () => {
    expect(issues(() => parseTournamentSettingsUpdate({}, row))).toContain("name");
    expect(issues(() => parseTournamentSettingsUpdate({ breakGlass: true }, row))).toContain("name");
  });

  it("an issue the stored row already has does not block an unrelated change, but does when the body sends it", () => {
    const legacy = { ...row, type: "RR_TEAM", boardCount: 4, rrMode: "scheveningen" };
    expect(parseTournamentSettingsUpdate({ remarks: "Hall B" }, legacy).remarks).toBe("Hall B");
    expect(issues(() => parseTournamentSettingsUpdate({ rrMode: "scheveningen" }, legacy))).toEqual(["rrMode"]);
  });

  it("a stored field-level misfit does not hide a cross-field issue the body causes", () => {
    const legacy = { ...row, federation: "Germany", clubProtectionUntilRound: 3 };
    expect(issues(() => parseTournamentSettingsUpdate({ clubProtection: false }, legacy))).toEqual(["clubProtectionUntilRound"]);
    expect(parseTournamentSettingsUpdate({ remarks: "x" }, legacy).remarks).toBe("x");
  });
});
