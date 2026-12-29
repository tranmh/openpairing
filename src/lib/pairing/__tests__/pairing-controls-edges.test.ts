/**
 * Edge cases for buildPairingControls not covered by pairing-controls.test.ts
 * / pairing-controls.club-thresholds.test.ts: the undefined-return contract,
 * the documented backward-compat behavior when currentRound/playerScores are
 * omitted, and degenerate player fields.
 */
import { describe, it, expect } from "vitest";
import { buildPairingControls } from "../pairing-controls";

const makeTournament = (overrides = {}) => ({
  accelerationType: "NONE",
  initialColor: "AUTO",
  clubProtection: false,
  rounds: 9,
  ...overrides,
});

describe("buildPairingControls — inactive config", () => {
  it("returns undefined when nothing at all is active (rounds=0, all controls off)", () => {
    const result = buildPairingControls(
      makeTournament({ rounds: 0 }),
      [{ id: "p1", clubNumber: null }],
      []
    );
    expect(result).toBeUndefined();
  });

  it("returns undefined for rounds=0 even with clubProtection on but no groupable players", () => {
    const result = buildPairingControls(
      makeTournament({ rounds: 0, clubProtection: true }),
      [
        { id: "p1", clubNumber: 1 }, // alone in club 1 — no group
        { id: "p2", clubNumber: null },
      ],
      []
    );
    expect(result).toBeUndefined();
  });

  it("handles an empty player list (only totalRounds emitted)", () => {
    const result = buildPairingControls(
      makeTournament({ clubProtection: true }),
      [],
      []
    );
    expect(result).toEqual({ totalRounds: 9 });
  });

  it("ignores negative clubNumbers (only > 0 groups)", () => {
    const result = buildPairingControls(
      makeTournament({ clubProtection: true }),
      [
        { id: "p1", clubNumber: -5 },
        { id: "p2", clubNumber: -5 },
        { id: "p3", clubNumber: 2 },
        { id: "p4", clubNumber: 2 },
      ],
      []
    );
    expect(result?.clubGroups).toEqual([["p3", "p4"]]);
  });

  it("groups ALL players when everyone shares one club", () => {
    const players = Array.from({ length: 4 }, (_, i) => ({
      id: `p${i + 1}`,
      clubNumber: 7,
    }));
    const result = buildPairingControls(
      makeTournament({ clubProtection: true }),
      players,
      []
    );
    expect(result?.clubGroups).toEqual([["p1", "p2", "p3", "p4"]]);
  });
});

describe("buildPairingControls — threshold backward compatibility", () => {
  const players = [
    { id: "p1", clubNumber: 1 },
    { id: "p2", clubNumber: 1 },
  ];

  it("ignores clubProtectionUntilRound when currentRound is omitted (docstring contract)", () => {
    const result = buildPairingControls(
      makeTournament({ clubProtection: true, clubProtectionUntilRound: 1 }),
      players,
      []
      // currentRound omitted → cutoff cannot fire, groups stay
    );
    expect(result?.clubGroups).toEqual([["p1", "p2"]]);
    expect(result?.releasedPlayerIds).toBeUndefined();
  });

  it("ignores clubProtectionMinScore when playerScores is omitted", () => {
    const result = buildPairingControls(
      makeTournament({ clubProtection: true, clubProtectionMinScore: 0 }),
      players,
      [],
      3
      // playerScores omitted → nobody can meet the threshold
    );
    expect(result?.clubGroups).toEqual([["p1", "p2"]]);
    expect(result?.releasedPlayerIds).toBeUndefined();
  });

  it("minScore=0 releases every player with a score entry (0 >= 0), keeping absentees grouped", () => {
    const result = buildPairingControls(
      makeTournament({ clubProtection: true, clubProtectionMinScore: 0 }),
      [
        { id: "p1", clubNumber: 1 }, // score 0 → released
        { id: "p2", clubNumber: 1 }, // no score entry → stays grouped
        { id: "p3", clubNumber: 1 }, // no score entry → stays grouped
      ],
      [],
      2,
      new Map([["p1", 0]])
    );
    expect(result?.releasedPlayerIds?.has("p1")).toBe(true);
    expect(result?.clubGroups).toEqual([["p2", "p3"]]);
  });
});
