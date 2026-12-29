import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { previewSwiXml } from "../preview";

const REAL_FILE = join(__dirname, "../../__tests__/fixtures/real/portal64godwz/tournament.swi");
const CRAFTED_DIR = join(__dirname, "../../__tests__/fixtures/crafted");

describe("previewSwiXml — real portal64godwz fixture", () => {
  it("matches the legacy previewSWI contract (TotalRecords = tournament + players + pairings)", () => {
    const xml = readFileSync(REAL_FILE, "utf-8");
    const preview = previewSwiXml(xml);

    expect(preview.totalRecords).toBe(4); // 1 tournament + 2 players + 1 pairing
    expect(preview.headers).toEqual(["Tournament", "Players", "Pairings"]);
    expect(preview.metadata).toEqual({
      tournamentCount: 1,
      playerCount: 2,
      pairingCount: 1,
    });
    expect(preview.errors).toEqual([]);

    expect(preview.sampleData[0]).toMatchObject({ type: "tournament", name: "Test Tournament" });
    expect(preview.sampleData[1]).toMatchObject({ type: "player", name: "Player One" });
    expect(preview.sampleData[2]).toMatchObject({ type: "pairing", round: "1", result: "1-0" });
  });
});

describe("previewSwiXml — malformed input", () => {
  it("does NOT throw on malformed XML — reports it in errors instead (mirrors Go's previewSWI, unlike importSWI)", () => {
    const xml = readFileSync(join(CRAFTED_DIR, "swi-malformed.xml"), "utf-8");
    const preview = previewSwiXml(xml);

    expect(preview.errors.length).toBeGreaterThan(0);
    expect(preview.totalRecords).toBe(0);
    expect(preview.sampleData).toEqual([]);
  });

  it("reports a missing <tournament> root as an error, not a throw", () => {
    const xml = readFileSync(join(CRAFTED_DIR, "swi-no-tournament-root.xml"), "utf-8");
    const preview = previewSwiXml(xml);
    expect(preview.errors.length).toBeGreaterThan(0);
  });
});
