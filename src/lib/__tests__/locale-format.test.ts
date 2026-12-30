import { afterEach, describe, expect, it, vi } from "vitest";
import { localeFormat } from "../locale-format";
import { locales } from "@/i18n/config";

const de = localeFormat("de");

describe("localeFormat in German", () => {
  it("writes dates and numbers the German way", () => {
    const d = new Date("2026-06-14T00:00:00Z");
    expect(de.day(d)).toBe("14.06.2026");
    expect(de.dayMonth(new Date("2026-12-28T00:00:00Z"))).toBe("28.12.");
    expect(de.number(1674)).toBe("1.674");
    expect(de.score(14.5)).toBe("14,5");
    expect(de.score(7)).toBe("7");
    expect(de.tiebreak(38)).toBe("38,00");
  });

  it("shows one date when a period starts and ends on the same day", () => {
    expect(de.dayRange("2026-06-14", "2026-06-14")).toBe("14.06.2026");
    expect(de.dayRange("2026-06-14", null)).toBe("14.06.2026");
    expect(de.dayRange("2026-06-14", "2026-06-16")).toBe("14.06.2026 – 16.06.2026");
    expect(de.dayRange(null, null)).toBe("");
  });

  it("answers nothing for a missing or broken value", () => {
    expect(de.day(null)).toBe("");
    expect(de.dateTime("not-a-date")).toBe("");
    expect(de.time(undefined)).toBe("");
  });

  it("shows a moment in German time on a server running in UTC", () => {
    expect(de.dateTime("2026-06-14T16:30:00Z")).toBe("14.06.2026, 18:30");
    expect(de.date("2026-06-14T22:30:00Z")).toBe("15.06.2026");
    expect(de.time("2026-01-14T16:05:00Z")).toBe("17:05");
  });
});

describe("the machine's own settings do not matter", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = zone;
    vi.unstubAllGlobals();
  });

  it.each(["America/New_York", "UTC", "Pacific/Auckland"])("keeps a plain day in %s, in the browser too", (tz) => {
    process.env.TZ = tz;
    vi.stubGlobal("window", {});
    expect(de.day("2026-06-14T00:00:00.000Z")).toBe("14.06.2026");
    expect(de.dayRange("2026-06-14T00:00:00.000Z", "2026-06-14T00:00:00.000Z")).toBe("14.06.2026");
    expect(de.month("2026-01-01T00:00:00.000Z")).toContain("2026");
  });
});

it("knows every language of the app, English with the day first", () => {
  for (const locale of locales) expect(localeFormat(locale).day("2026-06-14")).not.toBe("");
  expect(localeFormat("en").day("2026-06-14")).toBe("14/06/2026");
});
