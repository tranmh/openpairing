import { describe, it, expect } from "vitest";
import { tournamentFormSchema, tournamentDefaults } from "../tournament";
import { eventFormSchema, eventDefaults } from "../event";
import { registrationFormSchema } from "../registration";
import {
  isParseableDateString,
  isEmptyOrParseableDateString,
} from "../date-string";

/**
 * BUG-006 exposing tests: free-form date-string fields used to accept values
 * that `new Date(...)` cannot parse. The transforms (toTournamentDbData,
 * toEventDbData, buildApprovedPlayerData) convert them to Invalid Date, which
 * Prisma rejects with a PrismaClientValidationError (verified against the
 * generated client) — a 500 for tournament/event create+update, and a
 * permanently unapprovable row for public registrations. The schemas must
 * reject exactly the unparseable values and keep every previously-working
 * format accepted.
 */

const tournamentBase = { ...tournamentDefaults, name: "Test Open" };

function firstPath(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.success ? undefined : result.error!.issues[0]?.path;
}

describe("tournamentFormSchema date strings (BUG-006)", () => {
  it.each([
    ["dateFrom", { dateFrom: "garbage" }],
    ["dateTo", { dateTo: "31.12.2026" }], // German format — Invalid Date in V8
    ["registrationDeadline", { registrationDeadline: "next monday" }],
  ])("rejects unparseable %s with the issue on that field", (field, patch) => {
    const result = tournamentFormSchema.safeParse({ ...tournamentBase, ...patch });
    expect(result.success).toBe(false);
    expect(firstPath(result)).toEqual([field]);
  });

  it("keeps every previously-working format accepted", () => {
    const result = tournamentFormSchema.safeParse({
      ...tournamentBase,
      dateFrom: "2026-04-01", // <input type="date">
      dateTo: "2026-04-05",
      registrationDeadline: "2026-04-07T23:14", // <input type="datetime-local">
    });
    expect(result.success).toBe(true);
  });

  it("keeps empty string and omitted accepted (cleared field → NULL)", () => {
    expect(
      tournamentFormSchema.safeParse({ ...tournamentBase, registrationDeadline: "" }).success,
    ).toBe(true);
    expect(tournamentFormSchema.safeParse(tournamentBase).success).toBe(true);
  });

  it("keeps a full ISO-8601 timestamp accepted", () => {
    const result = tournamentFormSchema.safeParse({
      ...tournamentBase,
      registrationDeadline: "2026-04-07T23:14:00.000Z",
    });
    expect(result.success).toBe(true);
  });
});

describe("eventFormSchema date strings (BUG-006)", () => {
  const base = { ...eventDefaults, name: "Demo Event" };

  it("rejects a single-sided garbage dateFrom (used to slip past the pair refine)", () => {
    const result = eventFormSchema.safeParse({ ...base, dateFrom: "garbage", dateTo: "" });
    expect(result.success).toBe(false);
    expect(firstPath(result)).toEqual(["dateFrom"]);
  });

  it("rejects a single-sided garbage dateTo", () => {
    const result = eventFormSchema.safeParse({ ...base, dateTo: "05/32/2026" });
    expect(result.success).toBe(false);
    expect(firstPath(result)).toEqual(["dateTo"]);
  });

  it("keeps valid, empty and omitted dates accepted", () => {
    expect(
      eventFormSchema.safeParse({ ...base, dateFrom: "2026-05-02", dateTo: "2026-05-04" }).success,
    ).toBe(true);
    expect(eventFormSchema.safeParse({ ...base, dateFrom: "", dateTo: "" }).success).toBe(true);
    const { dateFrom: _a, dateTo: _b, ...omitted } = base;
    expect(eventFormSchema.safeParse(omitted).success).toBe(true);
  });

  it("still rejects dateTo before dateFrom (pair refine unchanged)", () => {
    expect(
      eventFormSchema.safeParse({ ...base, dateFrom: "2026-05-04", dateTo: "2026-05-02" }).success,
    ).toBe(false);
  });
});

describe("registrationFormSchema.birthDate (BUG-006)", () => {
  it("rejects an unparseable birthDate from the public register endpoint", () => {
    const result = registrationFormSchema.safeParse({ name: "P1", birthDate: "not-a-date" });
    expect(result.success).toBe(false);
    expect(firstPath(result)).toEqual(["birthDate"]);
  });

  it("rejects a German-format birthDate that new Date() cannot parse", () => {
    expect(
      registrationFormSchema.safeParse({ name: "P1", birthDate: "21.03.1966" }).success,
    ).toBe(false);
  });

  it("keeps ISO date, year-only, empty and omitted accepted", () => {
    expect(registrationFormSchema.safeParse({ name: "P1", birthDate: "1966-03-21" }).success).toBe(true);
    expect(registrationFormSchema.safeParse({ name: "P1", birthDate: "1966" }).success).toBe(true);
    expect(registrationFormSchema.safeParse({ name: "P1", birthDate: "" }).success).toBe(true);
    expect(registrationFormSchema.safeParse({ name: "P1" }).success).toBe(true);
  });
});

describe("date-string predicates", () => {
  it("isParseableDateString pins the boundary cases", () => {
    expect(isParseableDateString("2026-04-01")).toBe(true);
    expect(isParseableDateString("2026-04-07T23:14")).toBe(true);
    // An impossible day is refused (decision D5/2): `new Date` would roll
    // "2026-02-30" over to 2 March and store a day nobody entered.
    expect(isParseableDateString("2026-02-30")).toBe(false);
    expect(isParseableDateString("2026-13-01")).toBe(false); // month 13 stays invalid
    expect(isParseableDateString("2024-02-29")).toBe(true); // real leap day
    expect(isParseableDateString("garbage")).toBe(false);
    expect(isParseableDateString("")).toBe(false); // "" handled by the Empty variant
    expect(isParseableDateString(" ")).toBe(false);
  });

  it("isEmptyOrParseableDateString allows unset markers", () => {
    expect(isEmptyOrParseableDateString(undefined)).toBe(true);
    expect(isEmptyOrParseableDateString("")).toBe(true);
    expect(isEmptyOrParseableDateString("nope")).toBe(false);
  });
});
