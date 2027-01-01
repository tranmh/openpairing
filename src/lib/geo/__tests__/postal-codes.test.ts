import { describe, expect, it } from "vitest";
import { distanceKm, findPostalCode, nearestPostalCode, tournamentPoint } from "../postal-codes";
import { readNearbyQuery } from "../nearby";

const at = (plz: string) => findPostalCode(plz)!;

describe("postal codes", () => {
  it("knows codes and names", () => {
    expect(at("10115").name).toBe("Berlin");
    expect(findPostalCode("00000")).toBeNull();
    expect(findPostalCode("")).toBeNull();
  });
  it("measures the straight line", () => {
    // Berlin - Hamburg about 255 km, Köln - Bonn about 25 km.
    expect(distanceKm(at("10115"), at("20095"))).toBeGreaterThan(245);
    expect(distanceKm(at("10115"), at("20095"))).toBeLessThan(265);
    expect(distanceKm(at("50667"), at("53111"))).toBeCloseTo(24.5, -1);
    expect(distanceKm(at("10115"), at("10115"))).toBe(0);
  });
  it("finds the nearest code, and none far from Germany", () => {
    expect(nearestPostalCode(at("68159"))?.code).toBe("68159");
    expect(nearestPostalCode({ lat: 40.7, lng: -74 })).toBeNull();
  });
  it("places a tournament by its coordinates, its code, else the code in its venue", () => {
    const none = { latitude: null, longitude: null, postalCode: null, location: null };
    expect(tournamentPoint(none)).toBeNull();
    expect(tournamentPoint({ ...none, location: "Vereinsheim, Karlsruhe" })).toBeNull();
    expect(tournamentPoint({ ...none, location: "Schulstr. 5, 68159 Mannheim" })).toMatchObject({ code: "68159" });
    expect(tournamentPoint({ ...none, postalCode: "10115", location: "68159 Mannheim" })).toMatchObject({ code: "10115" });
    expect(tournamentPoint({ ...none, latitude: 1, longitude: 2, postalCode: "10115" })).toEqual({ lat: 1, lng: 2 });
  });
});

it("reads the search from the address and refuses nonsense", () => {
  const read = (s: string) => readNearbyQuery((k) => new URLSearchParams(s).get(k), new Date("2027-01-05T12:00:00Z"));
  expect(read("plz=10115")).toEqual({ plz: "10115", radius: 50, timeControl: null, from: "2027-01-05", to: "", sort: "distance", page: 1 });
  expect(read("plz=10115&radius=10&tc=RAPID&from=&to=2027-02-30x&sort=date&page=-3")).toMatchObject({ radius: 10, timeControl: "RAPID", from: "", to: "", sort: "date", page: 1 });
  expect(read("radius=9999")).toMatchObject({ radius: 50 });
});
