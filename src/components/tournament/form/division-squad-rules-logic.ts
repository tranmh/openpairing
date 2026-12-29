/**
 * The division's squad-list rules as the settings form edits them (league
 * WTO port, phase 1): `leagueSquadRules` is JSON text; the form shows every
 * value with the WTO's filled in (`readDivisionSquadRules`) and writes back
 * only what differs from the WTO (`squadRulesText`; all-WTO = null).
 */
import { readDivisionSquadRules, squadRulesText, type DivisionSquadRules } from "@/lib/league/squad-rules";

export type SquadRulesForm = DivisionSquadRules;

export function squadRulesForm(stored: string | null | undefined): SquadRulesForm {
  return readDivisionSquadRules(stored ?? null);
}

export function squadRulesFormText(form: SquadRulesForm): string | null {
  return squadRulesText(form);
}

/** A number input's value: null for an empty field. */
export function nullableIntOf(v: string): number | null {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}
