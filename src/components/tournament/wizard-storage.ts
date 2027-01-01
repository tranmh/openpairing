/** The wizard's entries in this browser tab: leaving the page and coming back loses nothing. Cleared once the tournament exists. */
import type { TournamentFormValues } from "@/lib/validations/tournament";
import type { StagePlan } from "@/lib/wizard/stage-plan";

const KEY = "openpairing:new-tournament";

export interface WizardEntries {
  values: TournamentFormValues;
  plan: StagePlan;
  expected: number | "";
  step: string;
}

export function readEntries(): WizardEntries | null {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as WizardEntries | null;
    return stored?.values && stored.plan ? stored : null;
  } catch {
    return null;
  }
}

/** Null clears them. A full or blocked storage is no error: the page works without. */
export function keepEntries(entries: WizardEntries | null): void {
  try {
    if (entries) window.sessionStorage.setItem(KEY, JSON.stringify(entries));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}
