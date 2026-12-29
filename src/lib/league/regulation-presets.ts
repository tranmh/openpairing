/**
 * Regulation presets of a league division (docs/plans/team-leagues.md,
 * Phase 2b): scoring, the regulation options and the tiebreak order set
 * together in one click (`POST /api/tournaments/[id]/league-regulation`).
 * The tiebreak-only presets stay in ./tiebreak-presets.ts.
 *
 * Sources. Each preset restates what the old Portal64 portal computed for
 * the federation (`portal64/includes/ergebnis/anzeigeCommand/<federation>/Tabelle.php`,
 * read 2026-12; no code copied) next to the regulation text quoted in
 * docs/plans/team-leagues-diff-findings.md. Portal64 is old code: where a
 * federation's current regulation may differ, or Portal64 takes the order
 * from per-league data rather than from code, the preset says so in its help
 * text (`league.regulationPresets.<id>.help`) — `verified: false` below. A
 * league director checks the preset against the regulation in force.
 *
 * Pure: no database access.
 */
import type { LeagueReportEntrySide, LeagueReportMode, TiebreakType } from "@/generated/prisma/enums";
import type { TeamScoring } from "@/lib/team/bye-points";
import { WTO_LINEUP_VALUES, type ResolvedLineupValues } from "./lineup-rules";
import { WTO_SQUAD_RULES, type DivisionSquadRules } from "./squad-rules";

export const REGULATION_PRESET_IDS = ["SVW", "HESSEN", "NRW", "BUNDESLIGA"] as const;
export type RegulationPresetId = (typeof REGULATION_PRESET_IDS)[number];

/** The Tournament columns a preset writes (null / false = off, the scoring system's value). */
export interface RegulationSettings {
  pairingsAccordingTo: TeamScoring;
  leagueMatchPointsWin: number | null;
  leagueMatchPointsDraw: number | null;
  leagueMatchPointsLoss: number | null;
  leagueMatchPointsForfeitLoss: number | null;
  leagueOutcomeHalfBoards: boolean;
  leagueWithdrawnLast: boolean;
  leagueForfeitDeduction: boolean;
  /** § 15 (6) at a first place that is no promotion place (Phase 2b review finding 10). */
  leagueDeductionTitle: boolean;
  leagueStrikeWithdrawnPercent: number | null;
  /** Which side's captain enters the result (SVW WTO § 13 (1) e: the home team). */
  leagueReportEntrySide: LeagueReportEntrySide;
  /** Who decides a captain's entry (league WTO port; the behaviour of DIRECT is phase 4). */
  leagueReportMode: LeagueReportMode;
}

/** The lineup values a preset writes into `Tournament.leagueLineupRules` (merged: the rule switches stay). */
export type RegulationLineupValues = Omit<ResolvedLineupValues, "minPlayers">;

export interface RegulationPreset {
  settings: RegulationSettings;
  /** Merged into the division's `leagueLineupRules` (league WTO port, phase 1). */
  lineupValues: RegulationLineupValues;
  /** Written as the division's `leagueSquadRules`. */
  squadRules: DivisionSquadRules;
  /** The tiebreak chain after the match points (priority 1..n). */
  tiebreaks: readonly { type: TiebreakType; parameters?: Record<string, unknown> }[];
  /** False: parts of the preset could not be checked against the regulation in force (see its help text). */
  verified: boolean;
  /**
   * False: the report, lineup and squad-list values (`leagueReportEntrySide`,
   * `leagueReportMode`, `lineupValues`, `squadRules`) are the SVW WTO's,
   * not checked against this federation's regulation (league WTO port,
   * phase 1: the other presets take the WTO values for the fields added then).
   */
  listRulesVerified: boolean;
}

/** The lineup values of the SVW WTO (docs/plans/league-wto-rules.md). */
const WTO_LINEUP: RegulationLineupValues = {
  forfeitCap: WTO_LINEUP_VALUES.forfeitCap,
  lockInAppearances: WTO_LINEUP_VALUES.lockInAppearances,
  guestsPerMatch: WTO_LINEUP_VALUES.guestsPerMatch,
  violations: WTO_LINEUP_VALUES.violations,
  weekendIsOneDay: WTO_LINEUP_VALUES.weekendIsOneDay,
  postponeLastRound: WTO_LINEUP_VALUES.postponeLastRound,
  postponePastNextRound: WTO_LINEUP_VALUES.postponePastNextRound,
};

/** The report settings of the SVW WTO § 13 (1) e: the home captain reports, the entry decides. */
const WTO_REPORT = { leagueReportEntrySide: "HOME", leagueReportMode: "DIRECT" } as const;

const MP_2_1_0: Pick<
  RegulationSettings,
  "pairingsAccordingTo" | "leagueMatchPointsWin" | "leagueMatchPointsDraw" | "leagueMatchPointsLoss" | "leagueMatchPointsForfeitLoss"
> = {
  pairingsAccordingTo: "MATCH_POINTS_2_1_0",
  leagueMatchPointsWin: null,
  leagueMatchPointsDraw: null,
  leagueMatchPointsLoss: null,
  leagueMatchPointsForfeitLoss: null,
};

export const REGULATION_PRESETS: Record<RegulationPresetId, RegulationPreset> = {
  // Württemberg (SVW WTO). Portal64 svw/Tabelle.php, preset "svw1": withdrawn
  // teams first sorted last (`zurueckgezogen`), match points 2 / 1 / 0, board
  // points, then the mini-table of the direct encounters (`SpU`: match
  // points, board points, Berlin count) — WTO § 15 (2) "aus den direkten
  // Begegnungen"; the mini-table reading is finding P13, the Berlin count of
  // the direct matches F5 / P9. § 15 (6) deduction (P8, Portal64
  // `checkByes`), § 8 (2) struck matches below 50 % played (F2), § 8 (3)
  // withdrawn teams last / relegated (P6). Portal64 does not strike (F2);
  // the WTO does. League WTO port, phase 1: the SVW WTO is the default of
  // every league division (applied automatically, `league-defaults.ts`).
  SVW: {
    settings: {
      ...MP_2_1_0,
      leagueOutcomeHalfBoards: false,
      leagueWithdrawnLast: true,
      leagueForfeitDeduction: true,
      // § 15 (6) Satz 1: "… über Auf- und Abstieg, Titel oder Qualifikation
      // …" — the title is named, so the first place's border decides too (the
      // WTO text wins over Portal64's former practice, P8).
      leagueDeductionTitle: true,
      leagueStrikeWithdrawnPercent: 50,
      ...WTO_REPORT,
    },
    lineupValues: WTO_LINEUP,
    squadRules: WTO_SQUAD_RULES,
    // § 15 (2): MP, BP, then the direct encounters' MP, BP, then their Berlin
    // count (TEAM_BERLIN without a parameter).
    tiebreaks: [
      { type: "TEAM_GAME_POINTS" },
      { type: "TEAM_DIRECT_ENCOUNTER", parameters: { miniTable: true } },
      { type: "TEAM_BERLIN" },
    ],
    verified: true,
    listRulesVerified: true,
  },
  // Hessen. Portal64 hessen/Tabelle.php, default branch: match points 2 / 1 /
  // 0 (a 0:0 is worth nothing), then fewer minus points, board points, more
  // matches played — no withdrawn-last sort, no deduction. With every match
  // counted the minus points follow from the match points, so the order is
  // match points, board points, then a shared place. Not checked against the
  // HSB regulation in force.
  HESSEN: {
    settings: {
      ...MP_2_1_0,
      leagueOutcomeHalfBoards: false,
      leagueWithdrawnLast: false,
      leagueForfeitDeduction: false,
      leagueDeductionTitle: false,
      leagueStrikeWithdrawnPercent: null,
      ...WTO_REPORT,
    },
    lineupValues: WTO_LINEUP,
    squadRules: WTO_SQUAD_RULES,
    tiebreaks: [{ type: "TEAM_GAME_POINTS" }],
    verified: false,
    listRulesVerified: false,
  },
  // Nordrhein-Westfalen. Portal64 nrw/Tabelle.php treats "nrw" like the
  // generic SVW branch: withdrawn teams sorted last, match points per league
  // (`mpSieg` / `mpRemis` / `mpVerlust` / `mpVerlustKL`) and up to five sort
  // keys read from each league's own settings (`sort1`…`sort5`) — the order
  // is data, not code. The preset is a common order (match points 2 / 1 / 0,
  // board points, direct encounter, Berlin count) and is not checked against
  // the NRW regulation.
  NRW: {
    settings: {
      ...MP_2_1_0,
      leagueOutcomeHalfBoards: false,
      leagueWithdrawnLast: true,
      leagueForfeitDeduction: false,
      leagueDeductionTitle: false,
      leagueStrikeWithdrawnPercent: null,
      ...WTO_REPORT,
    },
    lineupValues: WTO_LINEUP,
    squadRules: WTO_SQUAD_RULES,
    // The Berlin count over every match (the meaning of a bare TEAM_BERLIN
    // before the WTO port).
    tiebreaks: [
      { type: "TEAM_GAME_POINTS" },
      { type: "TEAM_DIRECT_ENCOUNTER" },
      { type: "TEAM_BERLIN", parameters: { allMatches: true } },
    ],
    verified: false,
    listRulesVerified: false,
  },
  // Schachbundesliga. Portal64's "buli" match-point mode (`mpmodus`, in
  // svw / nrw / svs Tabelle.php): a team's own board points against half the
  // boards — "1 Mannschaftspunkt [für] genau 4 Brettpunkte" (SchachBL TO
  // 16.2, quoted at `teamMatchOutcome`); match points, board points, then a
  // shared place (TO 17.1, finding F3); withdrawn teams last (TO 15.3, P6).
  BUNDESLIGA: {
    settings: {
      ...MP_2_1_0,
      leagueOutcomeHalfBoards: true,
      leagueWithdrawnLast: true,
      leagueForfeitDeduction: false,
      leagueDeductionTitle: false,
      leagueStrikeWithdrawnPercent: null,
      ...WTO_REPORT,
    },
    lineupValues: WTO_LINEUP,
    squadRules: WTO_SQUAD_RULES,
    tiebreaks: [{ type: "TEAM_GAME_POINTS" }],
    verified: true,
    listRulesVerified: false,
  },
};

/** The preset as the tiebreak config's items (priority 1..n). */
export function regulationTiebreakConfig(
  id: RegulationPresetId,
): { type: TiebreakType; priority: number; parameters?: Record<string, unknown> }[] {
  return REGULATION_PRESETS[id].tiebreaks.map((tb, i) => ({
    type: tb.type,
    priority: i + 1,
    ...(tb.parameters ? { parameters: { ...tb.parameters } } : {}),
  }));
}

/**
 * The division's `leagueLineupRules` JSON with the preset's values merged in
 * (the rule switches and the minimum players stay as stored). Every key is
 * written explicitly, so the stored text says what the preset set.
 */
export function regulationLineupRulesText(id: RegulationPresetId, stored: string | null): string {
  let base: Record<string, unknown> = {};
  if (stored) {
    try {
      const parsed: unknown = JSON.parse(stored);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) base = parsed as Record<string, unknown>;
    } catch {
      base = {};
    }
  }
  return JSON.stringify({ ...base, ...REGULATION_PRESETS[id].lineupValues });
}

/** The preset whose settings a division has (every column equal), or null. */
export function matchingRegulationPreset(settings: Partial<RegulationSettings>): RegulationPresetId | null {
  for (const id of REGULATION_PRESET_IDS) {
    const preset = REGULATION_PRESETS[id].settings;
    const same = (Object.keys(preset) as (keyof RegulationSettings)[]).every(
      (k) => (settings[k] ?? null) === (preset[k] ?? null) || (preset[k] === false && !settings[k]),
    );
    if (same) return id;
  }
  return null;
}
