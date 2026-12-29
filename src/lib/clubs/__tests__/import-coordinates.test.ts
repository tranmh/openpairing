import { describe, it, expect } from "vitest";
import { parseCoordinatesCsv } from "../import-coordinates";

describe("parseCoordinatesCsv", () => {
  it("parses a comma-delimited file with English headers", () => {
    const csv = [
      "zps,name,plz,city,state,lat,lon",
      "12345,SC Göppingen,73033,Göppingen,Baden-Württemberg,48.7031,9.6541",
    ].join("\n");
    const rows = parseCoordinatesCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      zps: "12345",
      name: "SC Göppingen",
      postalCode: "73033",
      city: "Göppingen",
      state: "Baden-Württemberg",
      latitude: 48.7031,
      longitude: 9.6541,
    });
  });

  it("auto-detects a semicolon delimiter and German decimal comma", () => {
    const csv = [
      "vereinsnummer;verein;plz;ort;breite;länge",
      "777;TSV Test;70173;Stuttgart;48,7758;9,1829",
    ].join("\n");
    const rows = parseCoordinatesCsv(csv);
    expect(rows[0].zps).toBe("777");
    expect(rows[0].latitude).toBeCloseTo(48.7758);
    expect(rows[0].longitude).toBeCloseTo(9.1829);
  });

  it("ignores unknown columns and tolerates missing optional fields", () => {
    const csv = ["name,foo,lat,lon", "Foreign Club,bar,50.0,8.0"].join("\n");
    const rows = parseCoordinatesCsv(csv);
    expect(rows[0].name).toBe("Foreign Club");
    expect(rows[0].zps).toBeNull();
    expect(rows[0].postalCode).toBeNull();
    expect(rows[0].latitude).toBe(50.0);
  });

  it("drops rows with neither a zps nor a name", () => {
    const csv = ["zps,name,lat,lon", ",,50.0,8.0", "1,Has Name,1,2"].join("\n");
    const rows = parseCoordinatesCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Has Name");
  });

  it("returns empty for a header-only or empty file", () => {
    expect(parseCoordinatesCsv("zps,name,lat,lon")).toEqual([]);
    expect(parseCoordinatesCsv("")).toEqual([]);
  });

  it("leaves coordinates null when unparseable", () => {
    const csv = ["zps,lat,lon", "5,n/a,"].join("\n");
    const rows = parseCoordinatesCsv(csv);
    expect(rows[0].latitude).toBeNull();
    expect(rows[0].longitude).toBeNull();
  });
});
