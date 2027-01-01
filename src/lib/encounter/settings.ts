/**
 * What the encounter settings of a tournament may not combine
 * (docs/plans/swiss-encounters.md). Pure: the tournament schema refuses on it
 * and the settings form explains it beside the fields, so both say the same.
 */
import { GROUP_KNOCKOUT_FORM } from "@/lib/wam/game-form";
import { encounterConfigOf, hasEncounterSettings, type EncounterColumns, type EncounterConfig } from "./config";

/** Why the settings are refused; the form's texts are `encounter.issue_<code>`. */
export const ENCOUNTER_ISSUES = {
  oddGames: "Without draws the number of games per encounter must be odd",
  pointsOrder: "A win must score more than a loss, and a draw between the two",
  fideMode: "FIDE mode allows one game per round only",
  acceleration: "Accelerated pairings are not available with several games per round",
  onlinePlay: "Online play is not available with several games per round",
} as const;

export type EncounterIssue = keyof typeof ENCOUNTER_ISSUES;

export interface EncounterSettings extends Partial<EncounterColumns> {
  type?: string;
  fideMode?: string;
  accelerationType?: string;
  onlinePlay?: boolean;
  wamGameForm?: string | null;
}

/** The encounter rules the settings describe; null with one game per round or another system. */
export function encounterConfigOfSettings(settings: EncounterSettings): EncounterConfig | null {
  return hasEncounterSettings(settings.type) && settings.wamGameForm !== GROUP_KNOCKOUT_FORM ? encounterConfigOf(settings) : null;
}

/**
 * FIDE mode, the acceleration and online play are built on one game per
 * round: the C.04 rules, the Baku virtual points, one online game per pairing.
 */
export function encounterIssues(settings: EncounterSettings): EncounterIssue[] {
  const config = encounterConfigOfSettings(settings);
  if (!config) return [];
  const { win, draw, loss } = config.points;
  const issues: EncounterIssue[] = [];
  if (!config.drawsAllowed && config.games % 2 === 0) issues.push("oddGames");
  if (!(win > loss && win >= draw && draw >= loss)) issues.push("pointsOrder");
  if (settings.fideMode === "ACTIVE") issues.push("fideMode");
  if (settings.accelerationType && settings.accelerationType !== "NONE") issues.push("acceleration");
  if (settings.onlinePlay) issues.push("onlinePlay");
  return issues;
}
