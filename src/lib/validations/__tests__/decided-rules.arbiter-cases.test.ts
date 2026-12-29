/**
 * The rules decided for the arbiter's input (decision record D5): dates as
 * real calendar days, an end date not before the start, bye values 0 / ½ / 1,
 * a rating bound, club numbers, schedule offsets, WAM group labels. Expected
 * values by hand from the rule.
 */
import { describe, expect, it } from "vitest";
import {
  calendarDayOf,
  isCalendarDate,
  isEmptyOrParseableDateString,
  isEndBeforeStart,
  isParseableDateString,
} from "../date-string";
import { BYE_POINT_VALUES, tournamentDefaults, tournamentFormSchema } from "../tournament";
import { eventFormSchema, eventDefaults } from "../event";
import { magicLinkRequestSchema, registrationFormSchema } from "../registration";
import { playerFormSchema, playerPatchSchema } from "../player";
import { MAX_RATING, ratingSchema } from "../rating";
import { schedulePutSchema } from "../schedule";
import { isContactEmail } from "../email";
import { parseTournamentSettingsUpdate } from "../tournament-settings";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";

const base = { ...tournamentDefaults, name: "Stadtmeisterschaft 2026" };
const form = (patch: Record<string, unknown>) => tournamentFormSchema.safeParse({ ...base, ...patch });
const paths = (patch: Record<string, unknown>) => {
  const r = form(patch);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("isCalendarDate", () => {
  it.each([
    [2024, 2, 29, true],
    [2025, 2, 29, false],
    [2000, 2, 29, true], // divisible by 400
    [1900, 2, 29, false], // divisible by 100, not 400
    [2026, 4, 30, true],
    [2026, 4, 31, false],
    [2026, 12, 31, true],
    [2026, 13, 1, false],
    [2026, 0, 10, false],
    [2026, 1, 0, false],
    [2026, 1, 32, false],
    [50, 6, 1, true], // a year below 100 stays that year
  ])("%s-%s-%s → %s", (y, m, d, expected) => {
    expect(isCalendarDate(y, m, d)).toBe(expected);
  });
});

describe("isParseableDateString: what the date inputs send", () => {
  it.each([
    ["2026-04-01", true], // <input type="date">
    ["2026-04-07T23:14", true], // <input type="datetime-local">
    ["2026-04-07T23:14:59", true],
    ["2026-04-07T23:14:00.000Z", true], // toISOString of a stored value
    ["2026-04-07T23:14:00+02:00", true],
    ["2026-04-07T23:14:00-05:30", true],
    ["2024-02-29", true],
    ["0001-01-01", true],
    ["9999-12-31", true],
  ])("accepts %j", (value, expected) => {
    expect(isParseableDateString(value)).toBe(expected);
  });

  it.each([
    ["2025-02-29", "no 29 February in 2025 (new Date rolls it to 1 March)"],
    ["2026-02-30", "no 30 February"],
    ["2026-04-31", "April has 30 days"],
    ["2026-13-01", "month 13"],
    ["2026-00-10", "month 0"],
    ["2026-04-00", "day 0"],
    ["1", "a bare number (new Date reads 2001)"],
    ["2026", "a year alone"],
    ["Juni 2015", "a month name"],
    ["31.12.2026", "German dotted format"],
    ["12/31/2026", "US format"],
    ["2026-4-1", "unpadded"],
    ["2026-04-01 10:00", "a space instead of T"],
    ["2026-04-01T24:00", "hour 24"],
    ["2026-04-01T23:60", "minute 60"],
    ["2026-04-01T23:59:60", "second 60"],
    ["2026-04-01Z", "a zone without a time"],
    ["2026-04-01T10:00+15:00", "offset beyond +14:00"],
    [" 2026-04-01", "leading blank"],
    ["2026-04-01 ", "trailing blank"],
    ["", "empty (the Empty variant handles it)"],
    ["garbage", "free text"],
  ])("refuses %j (%s)", (value) => {
    expect(isParseableDateString(value)).toBe(false);
  });

  it("isEmptyOrParseableDateString: unset markers pass, a wrong day does not", () => {
    expect(isEmptyOrParseableDateString(undefined)).toBe(true);
    expect(isEmptyOrParseableDateString("")).toBe(true);
    expect(isEmptyOrParseableDateString("2025-02-29")).toBe(false);
  });
});

describe("calendarDayOf / isEndBeforeStart", () => {
  it("the day is the date part as written", () => {
    expect(calendarDayOf("2026-04-01T23:30:00-05:00")).toBe("2026-04-01");
    expect(calendarDayOf("")).toBeNull();
    expect(calendarDayOf(null)).toBeNull();
    expect(calendarDayOf("2026-02-30")).toBeNull();
  });

  it.each([
    ["2026-05-04", "2026-05-03", true],
    ["2026-05-04", "2026-05-04", false],
    ["2026-05-04", "2026-05-05", false],
    ["2026-12-31", "2027-01-01", false],
    ["2027-01-01", "2026-12-31", true],
    ["2026-05-04", "2026-05-04T00:00:00.000Z", false],
    ["2026-05-04", "", false],
    ["", "2026-05-03", false],
    [undefined, undefined, false],
    ["2026-05-04", "garbage", false], // the field rule reports garbage, not this one
  ])("from %j to %j → reversed %s", (from, to, expected) => {
    expect(isEndBeforeStart(from, to)).toBe(expected);
  });
});

describe("tournament form: dates", () => {
  it.each(TOURNAMENT_TYPES)("%s: an end date before the start is refused on dateTo", (type) => {
    expect(paths({ type, koBracketFormat: "SINGLE_ELIMINATION", dateFrom: "2026-05-04", dateTo: "2026-05-01" })).toEqual([
      "dateTo",
    ]);
  });

  it("the message is the event form's", () => {
    const r = form({ dateFrom: "2026-05-04", dateTo: "2026-05-01" });
    expect(!r.success && r.error.issues[0].message).toBe("End date must be on or after start date");
  });

  it.each([
    ["dateFrom", "2025-02-29"],
    ["dateTo", "2026-04-31"],
    ["cutoffDate", "2026-02-30"],
    ["registrationDeadline", "2026-04-07T25:00"],
    ["dateFrom", "1"],
    ["dateTo", "Juni 2015"],
  ])("%s %j is refused (an impossible or free-text date)", (field, value) => {
    expect(paths({ [field]: value })).toContain(field);
  });

  it("a settings PUT that only renames keeps working on a tournament stored with reversed dates", () => {
    const stored = {
      ...base,
      dateFrom: new Date("2026-05-04T00:00:00.000Z"),
      dateTo: new Date("2026-05-01T00:00:00.000Z"),
    };
    expect(parseTournamentSettingsUpdate({ name: "Renamed" }, stored).name).toBe("Renamed");
  });

  it("a settings PUT that sends the reversed end date again is refused on dateTo", () => {
    const stored = { ...base, dateFrom: new Date("2026-05-04T00:00:00.000Z") };
    expect(() => parseTournamentSettingsUpdate({ dateTo: "2026-05-01" }, stored)).toThrow();
  });

  it("the event form keeps refusing reversed dates and now refuses impossible days too", () => {
    const ev = { ...eventDefaults, name: "Schachtage" };
    expect(eventFormSchema.safeParse({ ...ev, dateFrom: "2026-05-04", dateTo: "2026-05-01" }).success).toBe(false);
    expect(eventFormSchema.safeParse({ ...ev, dateFrom: "2026-02-30" }).success).toBe(false);
    expect(eventFormSchema.safeParse({ ...ev, dateFrom: "2026-05-01", dateTo: "2026-05-04" }).success).toBe(true);
  });
});

describe("registration birth date", () => {
  it.each([
    ["1966", true],
    ["1966-03-21", true],
    ["2016-02-29", true],
    ["", true],
    ["2015-02-29", false],
    ["66", false],
    ["21.03.1966", false],
    ["März 1966", false],
  ])("%j → valid %s", (birthDate, valid) => {
    expect(registrationFormSchema.safeParse({ name: "P", birthDate }).success).toBe(valid);
  });
});

describe("bye points: 0, ½ or 1", () => {
  it("the allowed values", () => {
    expect([...BYE_POINT_VALUES]).toEqual([0, 0.5, 1]);
  });

  it.each([
    [0, true],
    [0.5, true],
    [1, true],
    [0.3, false],
    [0.25, false],
    [0.75, false],
    [1.5, false],
    [2, false],
    [-0.5, false],
    [Number.NaN, false],
  ])("pointsForBye %s → valid %s", (pointsForBye, valid) => {
    expect(form({ pointsForBye }).success).toBe(valid);
  });

  it.each([[0], [0.5], [1]])("pointsForRequestedBye %s is valid", (pointsForRequestedBye) => {
    expect(form({ pointsForRequestedBye }).success).toBe(true);
  });

  it.each([[0.3], [0.6], [1.5]])("pointsForRequestedBye %s is refused on its field", (pointsForRequestedBye) => {
    expect(paths({ pointsForRequestedBye })).toEqual(["pointsForRequestedBye"]);
  });

  it.each(TOURNAMENT_TYPES)("%s: the defaults (1 and ½) are valid", (type) => {
    expect(form({ type, koBracketFormat: "SINGLE_ELIMINATION" }).success).toBe(true);
  });

  it("a stored 0.3 does not block an unrelated settings change", () => {
    const stored = { ...base, pointsForBye: 0.3 };
    expect(parseTournamentSettingsUpdate({ name: "Renamed" }, stored).name).toBe("Renamed");
  });
});

describe("ratings: 0 (unrated) .. 4000", () => {
  it("the bound", () => {
    expect(MAX_RATING).toBe(4000);
  });

  it.each([
    [0, true],
    [1, true],
    [2882, true],
    [3999, true],
    [4000, true],
    [4001, false],
    [25000, false],
    [-1, false],
    [1850.5, false],
  ])("ratingSchema %s → valid %s", (value, valid) => {
    expect(ratingSchema.safeParse(value).success).toBe(valid);
  });

  it("an omitted rating is 0", () => {
    expect(ratingSchema.parse(undefined)).toBe(0);
  });

  it.each([
    ["ratingNational", 25000],
    ["ratingInternational", 25000],
  ])("player and registration refuse %s %s", (field, value) => {
    expect(playerFormSchema.safeParse({ name: "P", [field]: value }).success).toBe(false);
    expect(registrationFormSchema.safeParse({ name: "P", [field]: value }).success).toBe(false);
  });

  it("the message names the bound", () => {
    const r = playerFormSchema.safeParse({ name: "P", ratingNational: 25000 });
    expect(!r.success && r.error.issues[0].message).toContain("4000");
  });
});

describe("club number", () => {
  it.each([
    [undefined, true],
    [0, true],
    [12345, true],
    [-1, false],
    [-12345, false],
    [1.5, false],
  ])("player clubNumber %s → valid %s (same as the registration)", (clubNumber, valid) => {
    expect(playerFormSchema.safeParse({ name: "P", clubNumber }).success).toBe(valid);
    expect(registrationFormSchema.safeParse({ name: "P", clubNumber }).success).toBe(valid);
  });
});

describe("round schedule: an offset names the same instant", () => {
  const at = (dateTime: string) => ({ schedules: [{ roundNumber: 1, dateTime }] });

  it.each([
    ["2026-05-01T09:00:00Z", true],
    ["2026-05-01T09:00:00+02:00", true],
    ["2026-05-01T09:00:00-04:00", true],
    ["2026-05-01T09:00:00.123+01:00", true],
    ["2026-05-01T09:00", false],
    ["2026-05-01", false],
  ])("%j → valid %s", (dateTime, valid) => {
    expect(schedulePutSchema.safeParse(at(dateTime)).success).toBe(valid);
  });

  it("+02:00 and the UTC time two hours earlier are the same stored moment", () => {
    expect(new Date("2026-05-01T09:00:00+02:00").getTime()).toBe(new Date("2026-05-01T07:00:00Z").getTime());
  });
});

describe("WAM group labels are trimmed", () => {
  it.each([
    ["A ", "A"],
    ["  A", "A"],
    ["\tGruppe 1\n", "Gruppe 1"],
    ["A", "A"],
    ["   ", ""],
  ])("player form %j → %j", (group, stored) => {
    const r = playerFormSchema.safeParse({ name: "P", group });
    expect(r.success && r.data.group).toBe(stored);
  });

  it.each([
    ["A ", "A"],
    ["   ", null],
    ["", null],
    [null, null],
  ])("player PATCH %j → %j (blank is no group)", (group, stored) => {
    const r = playerPatchSchema.safeParse({ group });
    expect(r.success && r.data.group).toBe(stored);
  });

  it("a PATCH without a group leaves it out", () => {
    const r = playerPatchSchema.safeParse({ active: true });
    expect(r.success && "group" in r.data && r.data.group !== undefined).toBe(false);
  });

  it("a label over 100 characters is refused", () => {
    expect(playerFormSchema.safeParse({ name: "P", group: "x".repeat(101) }).success).toBe(false);
  });
});

describe("round-robin mode on a type that has none", () => {
  it.each(["WAM", "SWISS", "KNOCKOUT"] as const)("%s with rrMode scheveningen is accepted (ignored, old data not refused)", (type) => {
    expect(form({ type, rrMode: "scheveningen", koBracketFormat: "SINGLE_ELIMINATION" }).success).toBe(true);
  });
});

describe("public slug: words joined by single hyphens", () => {
  it.each([
    ["stadtmeisterschaft-2026", true],
    ["abc", true],
    ["a1-b2-c3", true],
    ["", true],
    ["-open", false],
    ["open-", false],
    ["open--2026", false],
    ["---", false],
    ["Open", false],
  ])("%j → valid %s", (publicSlug, valid) => {
    expect(form({ publicSlug }).success).toBe(valid);
  });

  it("the error is on publicSlug", () => {
    expect(paths({ publicSlug: "open-" })).toEqual(["publicSlug"]);
  });

  it("a stored slug with a trailing hyphen keeps saving when sent back unchanged (the edit form sends every field)", () => {
    const stored = { ...base, publicSlug: "open-" };
    expect(parseTournamentSettingsUpdate({ ...stored, name: "Renamed" }, stored).name).toBe("Renamed");
  });

  it("a stored bye of 0.3 sent back unchanged with the whole form keeps saving", () => {
    const stored = { ...base, pointsForBye: 0.3 };
    expect(parseTournamentSettingsUpdate({ ...stored, name: "Renamed" }, stored).name).toBe("Renamed");
  });

  it("a changed slug meets the rule", () => {
    const stored = { ...base, publicSlug: "open-" };
    expect(() => parseTournamentSettingsUpdate({ ...stored, publicSlug: "open--2" }, stored)).toThrow();
    expect(parseTournamentSettingsUpdate({ ...stored, publicSlug: "open-2" }, stored).publicSlug).toBe("open-2");
  });
});

describe("contact email: an internationalized domain is accepted", () => {
  it.each([
    ["info@schachverein-müllheim.de", true],
    ["a@xn--mller-kva.de", true],
    ["spieler@example.de", true],
    ["jörg@example.de", false],
    ["a@exa mple.de", false],
    ["a@b.de/x", false],
    ["@müller.de", false],
    ["müller.de", false],
    ["a@müller", false],
  ])("%j → valid %s", (email, valid) => {
    expect(isContactEmail(email)).toBe(valid);
    expect(playerFormSchema.safeParse({ name: "P", email }).success).toBe(valid);
    expect(magicLinkRequestSchema.safeParse({ email }).success).toBe(valid);
    expect(form({ email }).success).toBe(valid);
  });
});
