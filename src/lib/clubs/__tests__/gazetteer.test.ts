import { describe, it, expect } from "vitest";
import { createGazetteer, type PlaceRecord } from "../gazetteer";

const fixture: PlaceRecord[] = [
  { name: "Göppingen", lat: 48.70276, lng: 9.6534, state: "Baden-Württemberg", population: 58000 },
  // Two "Neustadt" entries in different states with different populations.
  { name: "Neustadt", lat: 49.35009, lng: 8.13886, state: "Rheinland-Pfalz", population: 53000 },
  { name: "Neustadt", lat: 51.023, lng: 14.213, state: "Sachsen", population: 12000 },
  { name: "Berlin", lat: 52.52437, lng: 13.41053, state: "Berlin", population: 3426354 },
];

describe("createGazetteer / lookupTown", () => {
  it("matches across umlaut folding (ASCII and umlaut spellings)", () => {
    const gz = createGazetteer(fixture);
    const asciiHit = gz.lookupTown("Goeppingen");
    const umlautHit = gz.lookupTown("göppingen");
    expect(asciiHit).not.toBeNull();
    expect(umlautHit).not.toBeNull();
    expect(asciiHit!.city).toBe("Göppingen");
    expect(umlautHit!.city).toBe("Göppingen");
    expect(asciiHit).toEqual(umlautHit);
  });

  it("breaks ambiguous-name ties by highest population when no stateHint", () => {
    const gz = createGazetteer(fixture);
    const hit = gz.lookupTown("Neustadt");
    expect(hit).not.toBeNull();
    expect(hit!.state).toBe("Rheinland-Pfalz");
    expect(hit!.lat).toBe(49.35009);
  });

  it("prefers a candidate matching stateHint over the higher-population one", () => {
    const gz = createGazetteer(fixture);
    const hit = gz.lookupTown("Neustadt", "Sachsen");
    expect(hit).not.toBeNull();
    expect(hit!.state).toBe("Sachsen");
    expect(hit).not.toHaveProperty("population"); // shape has no population
    expect(hit!.lat).toBe(51.023);
  });

  it("falls back to highest population overall when stateHint matches nothing", () => {
    const gz = createGazetteer(fixture);
    const hit = gz.lookupTown("Neustadt", "Bayern");
    expect(hit).not.toBeNull();
    expect(hit!.state).toBe("Rheinland-Pfalz");
  });

  it("returns null for an unknown town", () => {
    const gz = createGazetteer(fixture);
    expect(gz.lookupTown("Nowhereville")).toBeNull();
  });

  it("returns the { lat, lng, city, state } shape with the original (non-normalized) name", () => {
    const gz = createGazetteer(fixture);
    const hit = gz.lookupTown("berlin");
    expect(hit).toEqual({
      lat: 52.52437,
      lng: 13.41053,
      city: "Berlin",
      state: "Berlin",
    });
  });
});
