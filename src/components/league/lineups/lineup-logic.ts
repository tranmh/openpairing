/**
 * The pure decisions of the lineup dialog (docs/plans/team-leagues.md,
 * Phase 4): a board's choice as a form value, the draft lineup it makes,
 * the rule settings of the answer, and the violations of the draft — the
 * single-team rules, run in the browser before saving (the cross-team rules
 * need the season's matches: the server checks them on save and answers an
 * explained block).
 */
import type { MatchLineupsJson } from "@/lib/league/lineup-route";
import { seatsOf, squadFactsOf, type LineupEntry } from "@/lib/league/lineup-entries";
import {
  CROSS_TEAM_RULES,
  LINEUP_RULES,
  NO_CROSS_TEAM_FACTS,
  RESULT_RULES,
  checkLineupSide,
  type LineupRuleSettings,
  type LineupSideKey,
  type LineupViolation,
} from "@/lib/league/lineup-rules";

export type LineupSideJson = NonNullable<MatchLineupsJson["home"]>;

/** A board's choice: `s:<squad entry id>`, `p:<player id>` or "" (empty). */
export type BoardChoice = string;

/** The form values of a side's stored lineup (one choice per board). */
export function choicesOf(side: { lineup: { entries: readonly Pick<LineupEntry, "board" | "squadEntryId" | "playerId">[] } | null }, boardCount: number): BoardChoice[] {
  const out: BoardChoice[] = Array.from({ length: boardCount }, () => "");
  for (const e of side.lineup?.entries ?? []) {
    if (e.board < 1 || e.board > boardCount) continue;
    out[e.board - 1] = e.squadEntryId ? `s:${e.squadEntryId}` : e.playerId ? `p:${e.playerId}` : "";
  }
  return out;
}

/** The draft lineup of the choices (empty boards left out). */
export function draftEntries(side: LineupSideJson, choices: readonly BoardChoice[]): LineupEntry[] {
  const out: LineupEntry[] = [];
  choices.forEach((c, i) => {
    const board = i + 1;
    if (c.startsWith("s:")) {
      const e = side.squad.find((x) => x.id === c.slice(2));
      if (e) out.push({ board, playerId: null, squadEntryId: e.id, name: e.name, rank: e.rank, teamNumber: e.teamNumber, reserveTeamNumber: e.reserveTeamNumber, isGuest: e.isGuest });
    } else if (c.startsWith("p:")) {
      const p = side.players.find((x) => x.id === c.slice(2));
      if (p) out.push({ board, playerId: p.id, squadEntryId: null, name: p.name, rank: null, teamNumber: null, isGuest: false });
    }
  });
  return out;
}

/** The request body of the choices. */
export function submitEntries(choices: readonly BoardChoice[]): { board: number; squadEntryId?: string; playerId?: string }[] {
  const out: { board: number; squadEntryId?: string; playerId?: string }[] = [];
  choices.forEach((c, i) => {
    if (c.startsWith("s:")) out.push({ board: i + 1, squadEntryId: c.slice(2) });
    else if (c.startsWith("p:")) out.push({ board: i + 1, playerId: c.slice(2) });
  });
  return out;
}

/** The rule settings of the answer: the rules that apply, with their values. */
export function settingsOf(json: Pick<MatchLineupsJson, "rules" | "settings">): LineupRuleSettings {
  const on = new Set<string>(json.rules);
  return {
    enabled: Object.fromEntries(LINEUP_RULES.map((r) => [r, on.has(r)])) as LineupRuleSettings["enabled"],
    ...json.settings,
  };
}

/** The single-team violations of a draft (no cross-team rule, no result rule). */
export function draftViolations(json: MatchLineupsJson, side: LineupSideKey, choices: readonly BoardChoice[]): LineupViolation[] {
  const s = json[side];
  if (!s) return [];
  const entries = draftEntries(s, choices);
  const input = {
    side,
    teamNumber: s.team.clubTeamNumber,
    squad: s.squad.map(squadFactsOf),
    seats: seatsOf(entries, s.squad),
  };
  const matchDate = json.matchDate ? new Date(json.matchDate) : null;
  return checkLineupSide(input, { boardCount: json.boardCount, matchDate }, settingsOf(json), NO_CROSS_TEAM_FACTS).filter(
    (v) => !CROSS_TEAM_RULES.has(v.rule) && !RESULT_RULES.has(v.rule),
  );
}

/** The stored cross-team violations of a side the lineup did not accept (checked by the server). */
export function openCrossTeamViolations(side: LineupSideJson): LineupViolation[] {
  const accepted = side.lineup?.acceptedRules ?? [];
  return side.violations.filter((v) => CROSS_TEAM_RULES.has(v.rule) && !accepted.includes(v.rule));
}

/** The boards a violation names (one, several, or none). */
export function violationBoards(v: Pick<LineupViolation, "board" | "boards">): number[] {
  return v.boards ?? (v.board === null ? [] : [v.board]);
}
