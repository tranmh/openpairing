import { expect, it } from "vitest";
import { isAccommodationsText, isSeveralDays, offerExpired, readAccommodations } from "../schema";

it("keeps hotels as text, and refuses links that are none", () => {
  const hotel = { name: "Zum Turm", distanceKm: 0.8, url: "https://example.org" };
  expect(readAccommodations(JSON.stringify([hotel]))).toEqual([hotel]);
  expect(isAccommodationsText(JSON.stringify([{ name: "X", url: "javascript:alert(1)" }]))).toBe(false);
  expect(isAccommodationsText(JSON.stringify([{ name: " " }]))).toBe(false);
  expect(readAccommodations("nonsense")).toEqual([]);
});
it("ends a special price after its last day in Germany", () => {
  expect(offerExpired({ until: "2027-03-01" }, new Date("2027-03-01T22:30:00Z"))).toBe(false);
  expect(offerExpired({ until: "2027-03-01" }, new Date("2027-03-01T23:30:00Z"))).toBe(true);
  expect(offerExpired({}, new Date())).toBe(false);
});
it("knows a tournament of several days", () => {
  expect(isSeveralDays("2027-05-01", "2027-05-02")).toBe(true);
  expect(isSeveralDays("2027-05-01", "2027-05-01")).toBe(false);
  expect(isSeveralDays(new Date("2027-05-01"), null)).toBe(false);
});
