import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateXML } from "xmllint-wasm";
import type { StandingEntry, PairingData } from "../drivers/tournament-driver";

/** Verify standings are properly ordered: ranks sequential, points descending */
export function expectStandingsOrdered(standings: StandingEntry[]) {
  expect(standings.length).toBeGreaterThan(0);

  for (let i = 1; i < standings.length; i++) {
    expect(standings[i].rank).toBeGreaterThanOrEqual(standings[i - 1].rank);
    if (standings[i].rank > standings[i - 1].rank) {
      expect(standings[i].score).toBeLessThanOrEqual(
        standings[i - 1].score
      );
    }
  }
}

/** Verify all players appear in standings */
export function expectAllPlayersPresent(
  standings: StandingEntry[],
  playerCount: number
) {
  expect(standings).toHaveLength(playerCount);
}

/** Verify no forbidden pair appears in pairings */
export function expectNoPairingConflict(
  pairings: PairingData[],
  forbiddenPairs: { player1Id: string; player2Id: string }[]
) {
  for (const pairing of pairings) {
    if (!pairing.blackPlayerId) continue;
    for (const fp of forbiddenPairs) {
      const isPaired =
        (pairing.whitePlayerId === fp.player1Id &&
          pairing.blackPlayerId === fp.player2Id) ||
        (pairing.whitePlayerId === fp.player2Id &&
          pairing.blackPlayerId === fp.player1Id);
      expect(isPaired, `Forbidden pair found: ${fp.player1Id} vs ${fp.player2Id}`).toBe(false);
    }
  }
}

/** Verify TRF export has valid structure */
export function expectValidTrf(trf: string, playerCount: number) {
  expect(trf).toBeTruthy();
  const lines = trf.split("\n");
  // Should have tournament name (012)
  expect(lines.some((l) => l.startsWith("012"))).toBe(true);
  // Should have player lines (001)
  const playerLines = lines.filter((l) => l.startsWith("001"));
  expect(playerLines).toHaveLength(playerCount);
}

/** Verify DWZ XML matches the DSB Wertungsportal schema structure. */
export function expectValidDwzXml(xml: string) {
  expect(xml).toBeTruthy();
  expect(xml).toContain("<?xml");
  expect(xml).toContain("DSB_DWZ_TournamentReport");
  expect(xml).toContain("http://www.schachbund.de/XMLSchema");
  expect(xml).toContain("<tournament>");
  expect(xml).toContain("<players>");
  expect(xml).toContain("<games>");
}

/** Committed DSB Wertungsportal schema (revision 2.5.1). */
const DWZ_XSD_PATH = resolve(
  __dirname,
  "..",
  "..",
  "src",
  "lib",
  "export",
  "__tests__",
  "fixtures",
  "dsb-dwz-tournament-2.5.1.xsd",
);

let dwzXsdContents: string | null = null;

/**
 * Validate DWZ export XML against the committed XSD via `xmllint-wasm`
 * (WASM build of libxml2 — runs everywhere, no native xmllint required).
 *
 * Unlike {@link expectValidDwzXml} (substring checks), this catches real
 * schema-conformance failures in the route's DB→XML wiring: dangling
 * tournamentPlayerNumber keyrefs, duplicate player numbers, out-of-range
 * values, mis-ordered elements, etc.
 */
export async function expectDwzXmlValidatesAgainstSchema(xml: string) {
  dwzXsdContents ??= readFileSync(DWZ_XSD_PATH, "utf8");
  const result = await validateXML({
    xml: [{ fileName: "report.xml", contents: xml }],
    schema: [{ fileName: "dsb-dwz-tournament-2.5.1.xsd", contents: dwzXsdContents }],
  });
  expect(
    result.valid,
    `DWZ XML failed XSD validation:\n${result.errors.map((e) => e.rawMessage).join("\n")}`,
  ).toBe(true);
}

/** Verify pairings are cross-group only (Scheveningen) */
export function expectCrossGroupOnly(
  pairings: PairingData[],
  playerGroups: Map<string, string> // playerId → group
) {
  for (const p of pairings) {
    if (!p.blackPlayerId) continue;
    const whiteGroup = playerGroups.get(p.whitePlayerId);
    const blackGroup = playerGroups.get(p.blackPlayerId);
    if (whiteGroup && blackGroup) {
      expect(
        whiteGroup !== blackGroup,
        `Same-group pairing: ${p.whitePlayerId}(${whiteGroup}) vs ${p.blackPlayerId}(${blackGroup})`
      ).toBe(true);
    }
  }
}

/** Verify host plays in every game (Simultaneous) */
export function expectHostPlaysAll(
  pairings: PairingData[],
  hostId: string
) {
  for (const p of pairings) {
    if (!p.blackPlayerId) continue;
    const hostInvolved =
      p.whitePlayerId === hostId || p.blackPlayerId === hostId;
    expect(
      hostInvolved,
      `Host ${hostId} missing from pairing ${p.id}`
    ).toBe(true);
  }
}

/** Verify pairings are within-group only (WAM) */
export function expectWithinGroupOnly(
  pairings: PairingData[],
  playerGroups: Map<string, string>
) {
  for (const p of pairings) {
    if (!p.blackPlayerId) continue;
    const whiteGroup = playerGroups.get(p.whitePlayerId);
    const blackGroup = playerGroups.get(p.blackPlayerId);
    if (whiteGroup && blackGroup) {
      expect(
        whiteGroup === blackGroup,
        `Cross-group pairing: ${p.whitePlayerId}(${whiteGroup}) vs ${p.blackPlayerId}(${blackGroup})`
      ).toBe(true);
    }
  }
}
