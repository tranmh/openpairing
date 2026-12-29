/**
 * Tiebreak presets of the leagues (docs/plans/team-leagues.md, Phase 2;
 * docs/plans/team-leagues-diff-findings.md, F1 / F3 / F5): the order a league
 * director applies in one click in a team tournament's tiebreak settings.
 * Match points always rank first (the team table's primary score); a preset is
 * the chain after them.
 *
 * Each preset is replayed against real seasons by the differential harness
 * (`src/lib/tiebreak/__tests__/league-real-seasons.test.ts`; the preset test
 * pins every preset to a chain of the fixtures' `expectations.json`).
 *
 * The withdrawn-team rule of the SVW (WTO § 8 (2), F2) is not a tiebreak: it
 * is the division setting `leagueStrikeWithdrawnPercent`.
 *
 * Pure: no database access.
 */
import type { TiebreakType } from "@/generated/prisma/enums";

export interface PresetTiebreak {
  type: TiebreakType;
  parameters?: Record<string, unknown>;
}

export const LEAGUE_TIEBREAK_PRESET_IDS = ["DSB_BUNDESLIGA", "SVW", "MP_BP_BERLIN"] as const;
export type LeagueTiebreakPresetId = (typeof LEAGUE_TIEBREAK_PRESET_IDS)[number];

export const LEAGUE_TIEBREAK_PRESETS: Record<LeagueTiebreakPresetId, readonly PresetTiebreak[]> = {
  // Schachbundesliga TO 17.1: match points, board points, then a shared place (F3).
  DSB_BUNDESLIGA: [{ type: "TEAM_GAME_POINTS" }],
  // SVW WTO § 15 (2): match points, board points, then from the direct
  // encounters "primär die Mannschafts-, sekundär die Brettpunkte" (the tied
  // group's mini-table, P13) "und dann die Berliner Wertung" (TEAM_BERLIN
  // without a parameter = the direct encounters; F1, F5). The same chain as
  // the SVW regulation preset (regulation-presets.ts).
  SVW: [
    { type: "TEAM_GAME_POINTS" },
    { type: "TEAM_DIRECT_ENCOUNTER", parameters: { miniTable: true } },
    { type: "TEAM_BERLIN" },
  ],
  // The common order of many regional leagues: match points, board points,
  // the Berlin count over all matches.
  MP_BP_BERLIN: [{ type: "TEAM_GAME_POINTS" }, { type: "TEAM_BERLIN", parameters: { allMatches: true } }],
};

/** The preset as the tiebreak config's items (priority 1..n). */
export function presetTiebreakConfig(
  id: LeagueTiebreakPresetId,
): { type: TiebreakType; priority: number; parameters?: Record<string, unknown> }[] {
  return LEAGUE_TIEBREAK_PRESETS[id].map((tb, i) => ({
    type: tb.type,
    priority: i + 1,
    ...(tb.parameters ? { parameters: { ...tb.parameters } } : {}),
  }));
}

function sameParameters(a: Record<string, unknown> | null | undefined, b: Record<string, unknown> | undefined): boolean {
  // `directEncounterOnly` is TEAM_BERLIN's no-op alias of before the WTO port
  // (the direct encounters are its meaning without a parameter now).
  const truthy = (p: Record<string, unknown> | null | undefined) =>
    Object.fromEntries(
      Object.entries(p ?? {}).filter(([k, v]) => k !== "directEncounterOnly" && v !== undefined && v !== false && v !== null),
    );
  return JSON.stringify(truthy(a)) === JSON.stringify(truthy(b));
}

/** The preset a configured chain is (same types, order and parameters), or null. */
export function matchingTiebreakPreset(
  config: readonly { type: string; priority: number; parameters?: Record<string, unknown> | null }[],
): LeagueTiebreakPresetId | null {
  const ordered = [...config].sort((a, b) => a.priority - b.priority);
  for (const id of LEAGUE_TIEBREAK_PRESET_IDS) {
    const preset = LEAGUE_TIEBREAK_PRESETS[id];
    if (preset.length !== ordered.length) continue;
    if (preset.every((tb, i) => tb.type === ordered[i].type && sameParameters(ordered[i].parameters, tb.parameters))) {
      return id;
    }
  }
  return null;
}
