/**
 * When a club may change its team lists during the season (league WTO port,
 * phase 3; SVW WTO § 12 (2) Satz 6 / 7: "Nachmeldungen sind nur bis zur
 * drittletzten Runde der jeweiligen Klasse zulässig", Ober-/Verbandsliga
 * "nur bis zum 31.12."). Pure.
 *
 * Two periods per division (the division the changed team plays in):
 * - **Before round 1** (no round of the division other than a PENDING
 *   placeholder): the season's `Event.squadDeadline` is the deadline of the
 *   initial lists (SQUAD_AFTER_DEADLINE, as before the port).
 * - **From round 1**: the division's change window
 *   (`leagueSquadRules.changeWindow`) — every change is a late entry
 *   (`SquadEntry.lateEntry`), and with `lateApproval` it counts once the
 *   director approves it (§ 6 (3)). The season deadline no longer applies.
 *
 * Window modes:
 * - `UNTIL_NTH_LAST_ROUND` (default, N = `lastRounds` = 3): open while at
 *   least N rounds of the division are still to be played. A round counts as
 *   played once it is COMPLETED or its scheduled day has come (the legacy
 *   Portal64 rule counted match days by date only: the rule of the reference
 *   branch, `feat/league-seasons:src/lib/league/roster-window.ts`). With an
 *   `untilDate` too, the earlier of both closes it.
 * - `UNTIL_DATE`: open until the end of `untilDate` (league day); no date = open.
 * - `ALWAYS`: open.
 * - `DIRECTOR_ONLY`: closed for the club side; the director changes the lists.
 *
 * A closed window refuses a club admin's change (plain 409); the director's
 * is the class-i block SQUAD_WINDOW_CLOSED, except under DIRECTOR_ONLY,
 * where the director is the one who changes the lists.
 */
import { leagueDay } from "./league-time";
import type { SquadChangeWindow } from "./squad-rules";

export interface DivisionRounds {
  /** The planned rounds (`Tournament.rounds`). */
  totalRounds: number;
  /** The Round rows (a PENDING placeholder is no round yet). */
  rounds: readonly { roundNumber: number; status: string }[];
  /** The scheduled dates per round (`RoundSchedule`). */
  schedule: readonly { roundNumber: number; dateTime: Date }[];
}

export type SquadWindowClosed =
  | { code: "DIRECTOR_ONLY" }
  | { code: "DATE_PASSED"; date: string }
  | { code: "TOO_FEW_ROUNDS_LEFT"; remaining: number; required: number; untilRound: number };

export type SquadWindow = { open: true } | { open: false; reason: SquadWindowClosed };

/** Is round 1 there (a round other than a PENDING placeholder)? */
export function divisionStarted(rounds: DivisionRounds["rounds"]): boolean {
  return rounds.some((r) => r.status !== "PENDING");
}

/** Has a round been played (COMPLETED, or its scheduled date has come)? */
export function isRoundPlayed(roundNumber: number, d: DivisionRounds, now: Date): boolean {
  if (d.rounds.find((r) => r.roundNumber === roundNumber)?.status === "COMPLETED") return true;
  const date = d.schedule.find((s) => s.roundNumber === roundNumber)?.dateTime;
  return date !== undefined && date.getTime() <= now.getTime();
}

function totalOf(d: DivisionRounds): number {
  return Math.max(d.totalRounds, ...d.rounds.map((r) => r.roundNumber), 0);
}

/** The rounds of the division still to be played. */
export function roundsToBePlayed(d: DivisionRounds, now: Date): number {
  let remaining = 0;
  for (let n = 1; n <= totalOf(d); n++) if (!isRoundPlayed(n, d, now)) remaining++;
  return remaining;
}

/** The change window of a started division for the club side. */
export function squadChangeWindow(window: SquadChangeWindow, d: DivisionRounds, now: Date): SquadWindow {
  if (window.mode === "ALWAYS") return { open: true };
  if (window.mode === "DIRECTOR_ONLY") return { open: false, reason: { code: "DIRECTOR_ONLY" } };
  const datePassed = window.untilDate !== null && leagueDay(now) > window.untilDate.slice(0, 10);
  if (window.mode === "UNTIL_DATE") {
    return datePassed ? { open: false, reason: { code: "DATE_PASSED", date: window.untilDate!.slice(0, 10) } } : { open: true };
  }
  const required = Math.max(1, window.lastRounds);
  const remaining = roundsToBePlayed(d, now);
  if (remaining < required) {
    return { open: false, reason: { code: "TOO_FEW_ROUNDS_LEFT", remaining, required, untilRound: Math.max(1, totalOf(d) - required + 1) } };
  }
  if (datePassed) return { open: false, reason: { code: "DATE_PASSED", date: window.untilDate!.slice(0, 10) } };
  return { open: true };
}

/** The window as one sentence's ICU parameters (block and refusal alike). */
export function windowParams(reason: SquadWindowClosed, division: string): Record<string, string | number> {
  switch (reason.code) {
    case "DATE_PASSED":
      return { reason: reason.code, division, date: reason.date, round: 0, remaining: 0 };
    case "TOO_FEW_ROUNDS_LEFT":
      return { reason: reason.code, division, date: "", round: reason.untilRound, remaining: reason.remaining };
    default:
      return { reason: reason.code, division, date: "", round: 0, remaining: 0 };
  }
}
