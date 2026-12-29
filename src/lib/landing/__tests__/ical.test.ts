import { describe, it, expect } from "vitest";
import { buildCalendar, buildSingleEvent } from "../ical";

const T1 = {
  id: "tournament-1",
  name: "Spring Open",
  publicSlug: "spring-open",
  dateFrom: new Date(Date.UTC(2026, 4, 1, 9, 0)),
  dateTo: new Date(Date.UTC(2026, 4, 3, 18, 0)),
  location: "Berlin, Germany",
  description: null,
};

const T2_NO_END = {
  ...T1,
  id: "tournament-2",
  name: "Day Blitz",
  publicSlug: "day-blitz",
  dateTo: null,
};

const T3_NO_DATE = {
  ...T1,
  id: "tournament-3",
  name: "TBD",
  publicSlug: "tbd",
  dateFrom: null,
  dateTo: null,
};

describe("buildCalendar", () => {
  it("produces a valid VCALENDAR for a single tournament", () => {
    const { value, error } = buildCalendar([T1], "https://example.com");
    expect(error).toBeUndefined();
    expect(value).toMatch(/^BEGIN:VCALENDAR/);
    expect(value).toMatch(/END:VCALENDAR/);
    expect(value).toContain("BEGIN:VEVENT");
    expect(value).toContain("END:VEVENT");
    expect(value).toContain("SUMMARY:Spring Open");
    expect(value).toContain("UID:tournament-1@openpairing2");
    expect(value).toContain("LOCATION:Berlin\\, Germany");
    expect(value).toContain("URL:https://example.com/public/tournaments/spring-open");
    // Start date encoded YYYYMMDDTHHMMSSZ
    expect(value).toMatch(/DTSTART:20260501T090000Z/);
    expect(value).toMatch(/DTEND:20260503T180000Z/);
  });

  it("falls back to a 1-day duration when dateTo is missing", () => {
    const { value, error } = buildCalendar([T2_NO_END], "https://example.com");
    expect(error).toBeUndefined();
    expect(value).toContain("DTSTART:20260501T090000Z");
    // ics renders durations as DURATION:PnD
    expect(value).toMatch(/DURATION:P\d+D/);
  });

  it("skips tournaments without a dateFrom", () => {
    const { value } = buildCalendar([T1, T3_NO_DATE], "https://example.com");
    expect(value).toContain("UID:tournament-1@openpairing2");
    expect(value).not.toContain("UID:tournament-3@openpairing2");
  });

  it("returns an empty VCALENDAR (not an error) when no tournaments have dates", () => {
    const { value, error } = buildCalendar([T3_NO_DATE], "https://example.com");
    expect(error).toBeUndefined();
    expect(value).toMatch(/^BEGIN:VCALENDAR/);
    expect(value).toMatch(/END:VCALENDAR/);
    expect(value).not.toContain("BEGIN:VEVENT");
  });

  it("URL falls back to id when publicSlug is null", () => {
    const noSlug = { ...T1, publicSlug: null };
    const { value } = buildCalendar([noSlug], "https://example.com");
    expect(value).toContain("URL:https://example.com/public/tournaments/tournament-1");
  });
});

describe("buildSingleEvent", () => {
  it("produces a calendar containing exactly one event", () => {
    const { value } = buildSingleEvent(T1, "https://example.com");
    const eventCount = (value.match(/BEGIN:VEVENT/g) ?? []).length;
    expect(eventCount).toBe(1);
  });
});
