import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GameResult, RoundStatus } from "@/generated/prisma/client";
import { parseSwiXml } from "../parse";

const REAL_FILE = join(__dirname, "../../__tests__/fixtures/real/portal64godwz/tournament.swi");
const CRAFTED_DIR = join(__dirname, "../../__tests__/fixtures/crafted");

function read(name: string): string {
  return readFileSync(join(CRAFTED_DIR, name), "utf-8");
}

describe("parseSwiXml — real portal64godwz fixture", () => {
  it("parses tournament, players, and the pairing per the legacy TestImportSWI expectations", () => {
    const xml = readFileSync(REAL_FILE, "utf-8");
    const result = parseSwiXml(xml);

    expect(result.errors).toEqual([]);
    expect(result.tournament.name).toBe("Test Tournament");
    expect(result.tournament.location).toBe("Test City");
    expect(result.tournament.dateFrom).toBe("2024-01-15");

    expect(result.players).toHaveLength(2);
    expect(result.players[0]).toMatchObject({
      name: "Player One",
      ratingNational: 1500,
      federation: "USA",
      pairingNumber: 1,
      startingRank: 1,
    });
    expect(result.players[1]).toMatchObject({
      name: "Player Two",
      ratingNational: 1600,
      federation: "GER",
      pairingNumber: 2,
    });

    expect(result.rounds).toHaveLength(1);
    expect(result.rounds[0].roundNumber).toBe(1);
    expect(result.rounds[0].status).toBe(RoundStatus.COMPLETED);
    expect(result.rounds[0].pairings).toEqual([
      {
        boardNumber: 1,
        whitePairingNumber: 1,
        blackPairingNumber: 2,
        result: GameResult.WHITE_WIN,
        isManual: false,
      },
    ]);

    expect(result.recordsSkipped).toBe(0);
    expect(result.recordsProcessed).toBe(1 + 2 + 1); // tournament + players + pairings
  });
});

describe("parseSwiXml — crafted anomalies", () => {
  it("throws on malformed XML (mirrors Go's importSWI decode-error path, which is fatal)", () => {
    const xml = read("swi-malformed.xml");
    expect(() => parseSwiXml(xml)).toThrow(/SWI XML parse error/);
  });

  it("throws when there is no <tournament> root element", () => {
    const xml = read("swi-no-tournament-root.xml");
    expect(() => parseSwiXml(xml)).toThrow(/missing <tournament> root/);
  });

  it("keeps the first occurrence of a duplicate SWI player id, records a DUPLICATE_PLAYER_ID error, skips the rest", () => {
    const xml = read("swi-duplicate-player-ids.xml");
    const result = parseSwiXml(xml);

    expect(result.players).toHaveLength(2); // id 1 (first) + id 2
    expect(result.players[0].name).toBe("First Occurrence");
    expect(result.errors).toContainEqual(
      expect.objectContaining({ code: "DUPLICATE_PLAYER_ID" }),
    );
    expect(result.recordsSkipped).toBe(1);
  });

  it("skips a pairing referencing an unknown player id, records UNKNOWN_PLAYER_REF, keeps the valid pairing", () => {
    const xml = read("swi-unknown-player-ref.xml");
    const result = parseSwiXml(xml);

    expect(result.rounds.flatMap((r) => r.pairings)).toHaveLength(1);
    expect(result.errors).toContainEqual(
      expect.objectContaining({ code: "UNKNOWN_PLAYER_REF" }),
    );
    expect(result.recordsSkipped).toBe(1);
  });

  it("skips a <player> with an empty name (fails Zod min(1)), records INVALID_PLAYER, keeps the other player", () => {
    const xml = read("swi-empty-name.xml");
    const result = parseSwiXml(xml);

    expect(result.players).toHaveLength(1);
    expect(result.players[0].name).toBe("Player Two");
    expect(result.errors).toContainEqual(
      expect.objectContaining({ code: "INVALID_PLAYER" }),
    );
    expect(result.recordsSkipped).toBe(1);
  });

  it("maps an unrecognized result token to NOT_PLAYED with an UNRECOGNIZED_RESULT warning, without dropping the pairing", () => {
    const xml = read("swi-unrecognized-result.xml");
    const result = parseSwiXml(xml);

    expect(result.rounds[0].pairings[0].result).toBe(GameResult.NOT_PLAYED);
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: "UNRECOGNIZED_RESULT" }),
    );
    expect(result.errors).toEqual([]);
    expect(result.recordsSkipped).toBe(0);
  });

  it("falls back to fallbackName / default when the tournament name attribute is empty", () => {
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?><tournament name="" date="2024-01-01"><player id="1" name="Solo"/></tournament>';
    expect(parseSwiXml(xml).tournament.name).toBe("Imported Tournament");
    expect(parseSwiXml(xml, { fallbackName: "From Filename" }).tournament.name).toBe(
      "From Filename",
    );
  });
});
