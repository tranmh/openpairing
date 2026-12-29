/**
 * Club-protection threshold tests (Track A).
 *
 * Scope per CLAUDE.md "all seven TournamentType values":
 *   - Club protection is meaningful for SWISS and SWISS_TEAM (bbpPairings is used).
 *   - ROUND_ROBIN / RR_TEAM use Berger tables — no club avoidance applies.
 *   - WAM / KNOCKOUT / KNOCKOUT_TEAM are not Swiss-paired.
 *
 * The thresholds (`clubProtectionUntilRound`, `clubProtectionMinScore`) are
 * additive on top of the existing boolean `clubProtection`. Semantics:
 *   - Empty (null) thresholds preserve today's all-rounds behavior.
 *   - `currentRound > clubProtectionUntilRound` => release everyone for this
 *     round (skip the club-grouping entirely).
 *   - `playerScore >= clubProtectionMinScore` => release that player.
 *   - Either condition suffices (a player is "released" if either matches).
 *   - A released player is omitted from the club groups passed to bbpPairings.
 *   - Setting either threshold while `clubProtection=false` is dead config and
 *     must fail Zod validation.
 */
import { describe, it, expect } from "vitest";
import { buildPairingControls } from "../pairing-controls";
import { tournamentFormSchema } from "@/lib/validations/tournament";

const baseTournamentDefaults = {
  name: "T",
  type: "SWISS" as const,
  timeControlType: "STANDARD" as const,
  rounds: 7,
  sortingDisplay: "NAT_THEN_INT_RATING" as const,
  colorForHome: "WHITE" as const,
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0" as const,
  ratedFide: false,
  ratedNational: false,
  fideRatingType: "FIDE_STANDARD" as const,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
};

const makeTournament = (overrides: Record<string, unknown> = {}) => ({
  accelerationType: "NONE",
  initialColor: "AUTO",
  clubProtection: true,
  clubProtectionUntilRound: null as number | null,
  clubProtectionMinScore: null as number | null,
  rounds: 9,
  ...overrides,
});

// Helpers: three players in club 1 (p1,p2,p3), two in club 2 (p4,p5), one
// alone in club 3 (p6 — should be ignored even today). Scores let us check
// the score-threshold filter.
const players = [
  { id: "p1", clubNumber: 1 },
  { id: "p2", clubNumber: 1 },
  { id: "p3", clubNumber: 1 },
  { id: "p4", clubNumber: 2 },
  { id: "p5", clubNumber: 2 },
  { id: "p6", clubNumber: 3 },
];

describe("buildPairingControls — club-protection thresholds", () => {
  it("respects clubProtectionUntilRound: groups present at/below cutoff, empty above", () => {
    const tournament = makeTournament({ clubProtectionUntilRound: 5 });

    // Round 5 (== cutoff) — groups still present.
    const atCutoff = buildPairingControls(tournament, players, [], 5, new Map());
    expect(atCutoff?.clubGroups).toBeDefined();
    expect(atCutoff?.clubGroups).toHaveLength(2);
    expect(atCutoff?.clubGroups).toContainEqual(["p1", "p2", "p3"]);
    expect(atCutoff?.clubGroups).toContainEqual(["p4", "p5"]);

    // Round 6 (> cutoff) — every player released, no groups.
    const afterCutoff = buildPairingControls(
      tournament,
      players,
      [],
      6,
      new Map()
    );
    expect(afterCutoff?.clubGroups).toBeUndefined();
    expect(afterCutoff?.releasedPlayerIds).toBeDefined();
    // All player IDs are released past the cutoff.
    for (const p of players) {
      expect(afterCutoff?.releasedPlayerIds?.has(p.id)).toBe(true);
    }
  });

  it("respects clubProtectionMinScore: players at/above threshold are released", () => {
    const tournament = makeTournament({ clubProtectionMinScore: 4 });
    const scores = new Map<string, number>([
      ["p1", 4.5], // released
      ["p2", 3.5], // grouped
      ["p3", 2.0], // grouped
      ["p4", 4.0], // released (== threshold)
      ["p5", 1.5], // grouped
    ]);

    const result = buildPairingControls(tournament, players, [], 3, scores);
    // p1 released; p4 released. Club 1 remaining: [p2, p3]. Club 2 remaining: [p5] — too small to group.
    expect(result?.clubGroups).toBeDefined();
    expect(result?.clubGroups).toHaveLength(1);
    expect(result?.clubGroups).toContainEqual(["p2", "p3"]);
    expect(result?.releasedPlayerIds?.has("p1")).toBe(true);
    expect(result?.releasedPlayerIds?.has("p4")).toBe(true);
    expect(result?.releasedPlayerIds?.has("p2")).toBe(false);
    expect(result?.releasedPlayerIds?.has("p3")).toBe(false);
    expect(result?.releasedPlayerIds?.has("p5")).toBe(false);
  });

  it("combines both thresholds: released by either condition", () => {
    const tournament = makeTournament({
      clubProtectionUntilRound: 5,
      clubProtectionMinScore: 4,
    });
    const scores = new Map<string, number>([
      ["p1", 4.5], // released by score
      ["p2", 3.0], // not released
      ["p3", 2.0], // not released
      ["p4", 1.0], // not released
      ["p5", 1.0], // not released
    ]);

    // Round 4 (<= cutoff). Score threshold still active.
    const result = buildPairingControls(tournament, players, [], 4, scores);
    expect(result?.clubGroups).toBeDefined();
    // p1 released. Club 1 remaining: [p2, p3]. Club 2 still [p4, p5].
    expect(result?.clubGroups).toHaveLength(2);
    expect(result?.clubGroups).toContainEqual(["p2", "p3"]);
    expect(result?.clubGroups).toContainEqual(["p4", "p5"]);
    expect(result?.releasedPlayerIds?.has("p1")).toBe(true);

    // Round 6 (> cutoff). Round threshold dominates — everyone released.
    const past = buildPairingControls(tournament, players, [], 6, scores);
    expect(past?.clubGroups).toBeUndefined();
  });

  it("with neither threshold set, behaves exactly like today (all rounds, full groups)", () => {
    const tournament = makeTournament({
      clubProtectionUntilRound: null,
      clubProtectionMinScore: null,
    });
    const scores = new Map<string, number>([
      ["p1", 10],
      ["p2", 10],
    ]);

    // Any round, any scores — full groups present.
    const r1 = buildPairingControls(tournament, players, [], 1, scores);
    const r9 = buildPairingControls(tournament, players, [], 9, scores);
    for (const r of [r1, r9]) {
      expect(r?.clubGroups).toBeDefined();
      expect(r?.clubGroups).toHaveLength(2);
      expect(r?.clubGroups).toContainEqual(["p1", "p2", "p3"]);
      expect(r?.clubGroups).toContainEqual(["p4", "p5"]);
    }
  });

  it("clubProtection=false: no groups regardless of threshold values", () => {
    const tournament = makeTournament({
      clubProtection: false,
      clubProtectionUntilRound: 5,
      clubProtectionMinScore: 4,
    });
    const scores = new Map<string, number>([["p1", 0]]);
    const result = buildPairingControls(tournament, players, [], 1, scores);
    expect(result?.clubGroups).toBeUndefined();
    // Released set is also irrelevant when the protection is off — must be
    // either undefined or empty (we don't care).
    expect(result?.releasedPlayerIds === undefined || result.releasedPlayerIds.size === 0).toBe(true);
  });
});

describe("tournamentFormSchema — club-protection cross-field validation", () => {
  it("accepts thresholds when clubProtection=true", () => {
    const parsed = tournamentFormSchema.safeParse({
      ...baseTournamentDefaults,
      clubProtection: true,
      clubProtectionUntilRound: 5,
      clubProtectionMinScore: 4.5,
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts null/undefined thresholds with clubProtection=false (today's behavior)", () => {
    const parsed = tournamentFormSchema.safeParse({
      ...baseTournamentDefaults,
      clubProtection: false,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects clubProtectionUntilRound when clubProtection=false", () => {
    const parsed = tournamentFormSchema.safeParse({
      ...baseTournamentDefaults,
      clubProtection: false,
      clubProtectionUntilRound: 5,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects clubProtectionMinScore when clubProtection=false", () => {
    const parsed = tournamentFormSchema.safeParse({
      ...baseTournamentDefaults,
      clubProtection: false,
      clubProtectionMinScore: 3.5,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects either threshold when clubProtection is omitted (treated as false)", () => {
    const parsed = tournamentFormSchema.safeParse({
      ...baseTournamentDefaults,
      clubProtectionUntilRound: 5,
    });
    expect(parsed.success).toBe(false);
  });
});
