import { describe, expect, it } from "vitest";
import {
  REPORT_ACTIONS,
  REPORT_REFUSAL_CODES,
  REPORT_STATUSES,
  allowedReportActions,
  boardsHaveResults,
  captainMayChangeLineup,
  confirmedByRule,
  disputeOnCompletedRound,
  REPORT_MODES,
  isLateEntry,
  opponentLineupVisible,
  reportAwaitsApproval,
  reportColumns,
  reportReleased,
  reportTransition,
  type ReportAction,
  type ReportActor,
  type ReportDecision,
  type ReportEntrySide,
  type ReportMatchFacts,
  type ReportMode,
  type ReportSide,
  type ReportState,
  type ReportStatus,
  type TeamOfficialRoleName,
} from "../match-report";
import { reportDecidesMatch } from "../match-decided";

/**
 * The match-report state machine (Phase 5; review m25). Three independent
 * checks, none of them a restatement of the module's control flow:
 *
 * 1. A literal table, written from the plan by hand: every status × the
 *    captain's relation to the entry (the entering side or the other) × every
 *    action, for an ordinary match; the director's row per status; and the
 *    facts that pre-empt the table (bye, mail recipient, tiebreak round, no
 *    boards, incomplete, home-only, results the director entered).
 * 2. Invariants over every combination of state × facts × action × actor
 *    (no captain path reaches APPROVED, a mail recipient never acts, …).
 * 3. A reachability search over action sequences by named users (a home
 *    captain, an away captain, one user who is an official of both teams, the
 *    director): no single user takes a report from ENTERED to CONFIRMED, and
 *    captains alone never reach APPROVED.
 *
 * League WTO port, phase 4: every check runs for the three report modes
 * (`leagueReportMode`); CONFIRM is the table above, DIRECT and DIRECTOR have
 * their own literal tables (a CONFIRMED report without a confirmer =
 * confirmed by rule, `confirmedByRule`).
 */

const SIDES: ReportSide[] = ["HOME", "AWAY"];
const ENTRY_SIDES: ReportEntrySide[] = ["EITHER", "HOME"];
const ROLES: TeamOfficialRoleName[] = ["CAPTAIN", "DEPUTY", "MAIL_RECIPIENT"];
const BOOLS = [false, true];

const ACTORS: ReportActor[] = [{ kind: "director" }, ...SIDES.flatMap((side) => ROLES.map((role) => ({ kind: "teamOfficial" as const, side, role })))];

const ORDINARY: ReportMatchFacts = { entrySide: "EITHER", mode: "CONFIRM", isBye: false, hasBoards: true, complete: true };

/** Literal outcome: a status reached, or a refusal code. */
type Cell = ReportStatus | (typeof REPORT_REFUSAL_CODES)[number];

/**
 * Captain (or deputy) of side S on an ordinary match. `own`: S entered the
 * report; `other`: the other side did. OPEN has no entering side.
 * Columns: enter, confirm, dispute, approve, official.
 */
const CAPTAIN_TABLE: Record<string, [Cell, Cell, Cell, Cell, Cell]> = {
  "OPEN": ["ENTERED", "REPORT_NOTHING_ENTERED", "REPORT_NOTHING_ENTERED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "ENTERED/own": ["ENTERED", "REPORT_OWN_ENTRY", "REPORT_OWN_ENTRY", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "ENTERED/other": ["REPORT_AWAITS_YOUR_ANSWER", "CONFIRMED", "DISPUTED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "CONFIRMED/own": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "CONFIRMED/other": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "DISPUTED/own": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "DISPUTED/other": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "APPROVED/own": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "APPROVED/other": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
};

/**
 * DIRECT (SVW WTO § 13 (1) e): a captain's entry stands at once — CONFIRMED by
 * rule ("CONFIRMED-rule": no confirmer); the other side may only dispute it,
 * the entering side may correct it. "CONFIRMED/…" = confirmed by a user (a
 * report from before a mode change): locked as in CONFIRM. An ENTERED report
 * (from before a mode change) is answered as in CONFIRM.
 */
const DIRECT_TABLE: Record<string, [Cell, Cell, Cell, Cell, Cell]> = {
  "OPEN": ["CONFIRMED", "REPORT_NOTHING_ENTERED", "REPORT_NOTHING_ENTERED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "ENTERED/own": ["CONFIRMED", "REPORT_OWN_ENTRY", "REPORT_OWN_ENTRY", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "ENTERED/other": ["REPORT_AWAITS_YOUR_ANSWER", "CONFIRMED", "DISPUTED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "CONFIRMED-rule/own": ["CONFIRMED", "REPORT_OWN_ENTRY", "REPORT_OWN_ENTRY", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "CONFIRMED-rule/other": ["REPORT_AWAITS_YOUR_ANSWER", "REPORT_COUNTS_AS_REPORTED", "DISPUTED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "CONFIRMED/own": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "CONFIRMED/other": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "DISPUTED/own": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "DISPUTED/other": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "APPROVED/own": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "APPROVED/other": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
};

/** DIRECTOR: the entry stays ENTERED until the director approves it; the other side may dispute, never confirm. */
const DIRECTOR_MODE_TABLE: Record<string, [Cell, Cell, Cell, Cell, Cell]> = {
  "OPEN": ["ENTERED", "REPORT_NOTHING_ENTERED", "REPORT_NOTHING_ENTERED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "ENTERED/own": ["ENTERED", "REPORT_OWN_ENTRY", "REPORT_OWN_ENTRY", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "ENTERED/other": ["REPORT_AWAITS_YOUR_ANSWER", "REPORT_DIRECTOR_APPROVES", "DISPUTED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "CONFIRMED-rule/own": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "CONFIRMED-rule/other": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "CONFIRMED/own": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "CONFIRMED/other": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "DISPUTED/own": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "DISPUTED/other": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "APPROVED/own": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
  "APPROVED/other": ["REPORT_LOCKED", "REPORT_LOCKED", "REPORT_LOCKED", "REPORT_DIRECTOR_ONLY", "REPORT_DIRECTOR_ONLY"],
};

const CAPTAIN_TABLES: Record<ReportMode, Record<string, [Cell, Cell, Cell, Cell, Cell]>> = {
  CONFIRM: CAPTAIN_TABLE,
  DIRECT: DIRECT_TABLE,
  DIRECTOR: DIRECTOR_MODE_TABLE,
};

/** The director on an ordinary match, per status. Columns: enter, confirm, dispute, approve, official. */
const DIRECTOR_TABLE: Record<ReportStatus, [Cell, Cell, Cell, Cell, Cell]> = {
  OPEN: ["APPROVED", "REPORT_DIRECTOR_DECIDES", "REPORT_DIRECTOR_DECIDES", "APPROVED", "OPEN"],
  ENTERED: ["APPROVED", "REPORT_DIRECTOR_DECIDES", "REPORT_DIRECTOR_DECIDES", "APPROVED", "ENTERED"],
  CONFIRMED: ["APPROVED", "REPORT_DIRECTOR_DECIDES", "REPORT_DIRECTOR_DECIDES", "APPROVED", "CONFIRMED"],
  DISPUTED: ["APPROVED", "REPORT_DIRECTOR_DECIDES", "REPORT_DIRECTOR_DECIDES", "APPROVED", "DISPUTED"],
  APPROVED: ["APPROVED", "REPORT_DIRECTOR_DECIDES", "REPORT_DIRECTOR_DECIDES", "APPROVED", "APPROVED"],
};

const COLUMNS: ReportAction[] = ["enter", "confirm", "dispute", "approve", "official"];

function cellOf(d: ReportDecision): Cell {
  return d.ok ? d.status : d.code;
}

describe("reportTransition — the literal table (review m25)", () => {
  for (const mode of REPORT_MODES) {
    for (const side of SIDES) {
      for (const role of ["CAPTAIN", "DEPUTY"] as const) {
        const actor: ReportActor = { kind: "teamOfficial", side, role, userId: `u-${side}` };
        const other: ReportSide = side === "HOME" ? "AWAY" : "HOME";
        it(`${mode}: ${role} of ${side}: every status × relation × action`, () => {
          for (const [key, row] of Object.entries(CAPTAIN_TABLES[mode])) {
            const [statusKey, relation] = key.split("/") as [string, "own" | "other" | undefined];
            const byRule = statusKey === "CONFIRMED-rule";
            const status = (byRule ? "CONFIRMED" : statusKey) as ReportStatus;
            const reportedSide = relation === undefined ? null : relation === "own" ? side : other;
            const state: ReportState = {
              status,
              reportedSide,
              reportedById: relation === undefined ? null : `u-${reportedSide}`,
              // By rule: nobody confirmed it; else a confirmer where one could have confirmed.
              confirmedById: byRule ? null : status === "CONFIRMED" ? `u-${relation === "own" ? other : side}` : null,
            };
            COLUMNS.forEach((action, i) => {
              expect(cellOf(reportTransition(state, { ...ORDINARY, mode }, action, actor)), `${key} ${action}`).toBe(row[i]);
            });
          }
        });
      }
    }

    it(`${mode}: the director, every status × action`, () => {
      for (const status of REPORT_STATUSES) {
        for (const confirmedById of [null, "u"]) {
          COLUMNS.forEach((action, i) => {
            expect(
              cellOf(reportTransition({ status, reportedSide: "HOME", confirmedById }, { ...ORDINARY, mode }, action, { kind: "director" })),
              `${status} ${action}`,
            ).toBe(DIRECTOR_TABLE[status][i]);
          });
        }
      }
    });
  }

  const homeCap: ReportActor = { kind: "teamOfficial", side: "HOME", role: "CAPTAIN", userId: "h" };
  const awayCap: ReportActor = { kind: "teamOfficial", side: "AWAY", role: "CAPTAIN", userId: "a" };
  const mail: ReportActor = { kind: "teamOfficial", side: "HOME", role: "MAIL_RECIPIENT", userId: "m" };
  const director: ReportActor = { kind: "director" };
  const OPEN: ReportState = { status: "OPEN", reportedSide: null };
  const ENTERED_HOME: ReportState = { status: "ENTERED", reportedSide: "HOME", reportedById: "h" };

  // [state, facts, action, actor, expected] — the facts that pre-empt the table.
  const PRE_EMPTING: [string, ReportState, ReportMatchFacts, ReportAction, ReportActor, Cell][] = [
    ["a bye: nobody", OPEN, { ...ORDINARY, isBye: true }, "enter", homeCap, "REPORT_NOT_A_MATCH"],
    ["a bye: not even the director", OPEN, { ...ORDINARY, isBye: true }, "enter", director, "REPORT_NOT_A_MATCH"],
    ["a bye: not the director's approval", ENTERED_HOME, { ...ORDINARY, isBye: true }, "approve", director, "REPORT_NOT_A_MATCH"],
    ["a mail recipient enters nothing", OPEN, ORDINARY, "enter", mail, "REPORT_ROLE"],
    ["a mail recipient confirms nothing", { status: "ENTERED", reportedSide: "AWAY" }, ORDINARY, "confirm", mail, "REPORT_ROLE"],
    ["a mail recipient on a tiebreak round: the role first", OPEN, { ...ORDINARY, tiebreakRound: true }, "enter", mail, "REPORT_ROLE"],
    ["a tiebreak sub-round: no captain entry (m1)", OPEN, { ...ORDINARY, tiebreakRound: true }, "enter", homeCap, "REPORT_TIEBREAK_ROUND"],
    ["a tiebreak sub-round: no captain answer (m1)", ENTERED_HOME, { ...ORDINARY, tiebreakRound: true }, "confirm", awayCap, "REPORT_TIEBREAK_ROUND"],
    ["a tiebreak sub-round: the director enters", OPEN, { ...ORDINARY, tiebreakRound: true }, "enter", director, "APPROVED"],
    ["no boards: no captain entry", OPEN, { ...ORDINARY, hasBoards: false, complete: false }, "enter", homeCap, "REPORT_NO_BOARDS"],
    ["no boards: no approval", OPEN, { ...ORDINARY, hasBoards: false, complete: false }, "approve", director, "REPORT_INCOMPLETE"],
    ["no boards: no official score", OPEN, { ...ORDINARY, hasBoards: false, complete: false }, "official", director, "REPORT_NO_BOARDS"],
    ["no boards: the director's entry still approves", OPEN, { ...ORDINARY, hasBoards: false, complete: false }, "enter", director, "APPROVED"],
    ["incomplete: a captain's entry needs every board", OPEN, { ...ORDINARY, complete: false }, "enter", homeCap, "REPORT_INCOMPLETE"],
    ["incomplete: the own correction too", ENTERED_HOME, { ...ORDINARY, complete: false }, "enter", homeCap, "REPORT_INCOMPLETE"],
    ["incomplete: no approval", ENTERED_HOME, { ...ORDINARY, complete: false }, "approve", director, "REPORT_INCOMPLETE"],
    ["incomplete: a confirmation does not read it", ENTERED_HOME, { ...ORDINARY, complete: false }, "confirm", awayCap, "CONFIRMED"],
    ["home only: the away side does not enter", OPEN, { ...ORDINARY, entrySide: "HOME" }, "enter", awayCap, "REPORT_HOME_ONLY"],
    ["home only: before the lock is named", { status: "APPROVED", reportedSide: "HOME" }, { ...ORDINARY, entrySide: "HOME" }, "enter", awayCap, "REPORT_HOME_ONLY"],
    ["home only: the away side confirms", ENTERED_HOME, { ...ORDINARY, entrySide: "HOME" }, "confirm", awayCap, "CONFIRMED"],
    ["home only: the home side enters", OPEN, { ...ORDINARY, entrySide: "HOME" }, "enter", homeCap, "ENTERED"],
    ["results the director entered: no captain entry over them (M2)", OPEN, { ...ORDINARY, resultsEntered: true }, "enter", homeCap, "REPORT_RESULTS_BY_DIRECTOR"],
    ["results the director entered: incomplete too (M2)", OPEN, { ...ORDINARY, resultsEntered: true, complete: false }, "enter", awayCap, "REPORT_RESULTS_BY_DIRECTOR"],
    ["the captain's own entry carries results: the correction stays allowed", ENTERED_HOME, { ...ORDINARY, resultsEntered: true }, "enter", homeCap, "ENTERED"],
    ["results entered: the director corrects", OPEN, { ...ORDINARY, resultsEntered: true }, "enter", director, "APPROVED"],
    ["the same user on both teams never confirms the own entry", ENTERED_HOME, ORDINARY, "confirm", { kind: "teamOfficial", side: "AWAY", role: "CAPTAIN", userId: "h" }, "REPORT_OWN_ENTRY"],
  ];
  for (const [name, state, facts, action, actor, expected] of PRE_EMPTING) {
    it(name, () => {
      expect(cellOf(reportTransition(state, facts, action, actor))).toBe(expected);
    });
  }
});

function* everyCase() {
  for (const mode of REPORT_MODES)
    for (const status of REPORT_STATUSES)
      for (const confirmedById of [null, "u-c"])
        for (const reportedSide of [null, ...SIDES] as (ReportSide | null)[])
          for (const entrySide of ENTRY_SIDES)
            for (const isBye of BOOLS)
              for (const hasBoards of BOOLS)
                for (const complete of BOOLS)
                  for (const resultsEntered of BOOLS)
                    for (const tiebreakRound of BOOLS)
                      for (const action of REPORT_ACTIONS)
                        for (const actor of ACTORS)
                          yield {
                            state: { status, reportedSide, confirmedById } as ReportState,
                            facts: { entrySide, mode, isBye, hasBoards, complete, resultsEntered, tiebreakRound } as ReportMatchFacts,
                            action,
                            actor,
                          };
}

describe("reportTransition — invariants over every combination", () => {
  it("holds the workflow's invariants", () => {
    let n = 0;
    for (const c of everyCase()) {
      n += 1;
      const d = reportTransition(c.state, c.facts, c.action, c.actor);
      const label = JSON.stringify(c);
      if (c.facts.isBye) expect(d.ok, label).toBe(false);
      if (!d.ok) continue;
      if (c.actor.kind === "teamOfficial") {
        // No captain path reaches APPROVED; a mail recipient never acts.
        expect(d.status, label).not.toBe("APPROVED");
        expect(c.actor.role, label).not.toBe("MAIL_RECIPIENT");
        expect(c.facts.tiebreakRound, label).toBe(false);
        expect(c.facts.hasBoards, label).toBe(true);
        expect(c.action === "approve" || c.action === "official", label).toBe(false);
        const standing = c.facts.mode === "DIRECT" && confirmedByRule(c.state);
        if (c.action === "enter") {
          // DIRECT: the entry stands by rule at once; else it waits (ENTERED).
          expect(d.status, label).toBe(c.facts.mode === "DIRECT" ? "CONFIRMED" : "ENTERED");
          expect(d.reportedSide, label).toBe(c.actor.side);
          expect(d.writesResults, label).toBe(true);
          expect(c.facts.complete, label).toBe(true);
          // Results from outside the workflow are never overwritten by a captain (M2).
          if (c.state.status === "OPEN") expect(c.facts.resultsEntered, label).toBe(false);
          else {
            expect(c.state.status === "ENTERED" || standing, label).toBe(true);
            expect(c.state.reportedSide, label).toBe(c.actor.side);
          }
          if (c.facts.entrySide === "HOME") expect(c.actor.side, label).toBe("HOME");
        } else {
          // confirm / dispute: only the other side's answer to an entry.
          expect(c.state.status === "ENTERED" || standing, label).toBe(true);
          expect(c.state.reportedSide, label).not.toBe(c.actor.side);
          expect(d.writesResults, label).toBe(false);
          // Nothing to confirm in DIRECT (it stands) or DIRECTOR (the director approves).
          if (c.action === "confirm") {
            expect(standing, label).toBe(false);
            expect(c.facts.mode, label).not.toBe("DIRECTOR");
          }
        }
      } else {
        expect(c.action === "confirm" || c.action === "dispute", label).toBe(false);
        if (c.action !== "official") expect(d.status, label).toBe("APPROVED");
        else expect(d.status, label).toBe(c.state.status);
      }
    }
    expect(n).toBe(3 * 5 * 2 * 3 * 2 * 32 * 5 * 7);
  });

  it("uses every refusal code somewhere", () => {
    const seen = new Set<string>();
    for (const c of everyCase()) {
      const d = reportTransition(c.state, c.facts, c.action, c.actor);
      if (!d.ok) seen.add(d.code);
    }
    expect([...seen].sort()).toEqual([...REPORT_REFUSAL_CODES].sort());
  });
});

describe("reportTransition — reachability over action sequences", () => {
  // Named users: a home captain, an away deputy, one user who is captain of both teams, the director.
  const USERS: { id: string; actors: ReportActor[] }[] = [
    { id: "home", actors: [{ kind: "teamOfficial", side: "HOME", role: "CAPTAIN", userId: "home" }] },
    { id: "away", actors: [{ kind: "teamOfficial", side: "AWAY", role: "DEPUTY", userId: "away" }] },
    {
      id: "both",
      actors: [
        { kind: "teamOfficial", side: "HOME", role: "CAPTAIN", userId: "both" },
        { kind: "teamOfficial", side: "AWAY", role: "CAPTAIN", userId: "both" },
      ],
    },
    { id: "director", actors: [{ kind: "director" }] },
  ];

  type Node = { state: ReportState; enteredBy: string | null; path: string[] };

  function explore(users: typeof USERS, mode: ReportMode = "CONFIRM"): Node[] {
    const start: Node = { state: { status: "OPEN", reportedSide: null, reportedById: null, confirmedById: null }, enteredBy: null, path: [] };
    const seen = new Set<string>();
    const out: Node[] = [];
    const queue = [start];
    while (queue.length > 0) {
      const node = queue.shift()!;
      const key = `${node.state.status}|${node.state.reportedSide}|${node.state.reportedById}|${node.state.confirmedById}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(node);
      for (const u of users)
        for (const actor of u.actors)
          for (const action of REPORT_ACTIONS) {
            const d = reportTransition(node.state, { ...ORDINARY, mode }, action, actor);
            if (!d.ok) continue;
            const entering = action === "enter" && actor.kind === "teamOfficial";
            const next: Node = {
              state: {
                status: d.status,
                reportedSide: d.reportedSide,
                reportedById: entering ? u.id : node.state.reportedById,
                // A confirmation names its user; an entry or a dispute clears it (by rule: null).
                confirmedById: action === "confirm" ? u.id : entering || action === "dispute" ? null : node.state.confirmedById,
              },
              enteredBy: entering ? u.id : node.enteredBy,
              path: [...node.path, `${u.id}:${action}`],
            };
            // ENTERED → CONFIRMED by the very user who entered it: never.
            if (node.state.status === "ENTERED" && d.status === "CONFIRMED") expect(u.id, next.path.join(" ")).not.toBe(node.enteredBy);
            // A confirmation by a user is never the entering user's.
            if (action === "confirm") expect(u.id, next.path.join(" ")).not.toBe(node.enteredBy);
            queue.push(next);
          }
    }
    return out;
  }

  it("no single user takes ENTERED to CONFIRMED, even an official of both teams", () => {
    const nodes = explore(USERS);
    expect(nodes.some((n) => n.state.status === "CONFIRMED")).toBe(true);
  });

  it("captains alone never reach APPROVED", () => {
    const nodes = explore(USERS.filter((u) => u.id !== "director"));
    expect(nodes.map((n) => n.state.status)).not.toContain("APPROVED");
    expect(new Set(nodes.map((n) => n.state.status))).toEqual(new Set(["OPEN", "ENTERED", "CONFIRMED", "DISPUTED"]));
  });

  it("DIRECT: captains reach CONFIRMED by rule and DISPUTED, never ENTERED or APPROVED, never a user's confirmation", () => {
    const nodes = explore(USERS.filter((u) => u.id !== "director"), "DIRECT");
    expect(new Set(nodes.map((n) => n.state.status))).toEqual(new Set(["OPEN", "CONFIRMED", "DISPUTED"]));
    for (const n of nodes) if (n.state.status === "CONFIRMED") expect(n.state.confirmedById, n.path.join(" ")).toBeNull();
  });

  it("DIRECTOR: captains reach ENTERED and DISPUTED only; the director approves", () => {
    expect(new Set(explore(USERS.filter((u) => u.id !== "director"), "DIRECTOR").map((n) => n.state.status))).toEqual(new Set(["OPEN", "ENTERED", "DISPUTED"]));
    expect(explore(USERS, "DIRECTOR").map((n) => n.state.status)).toContain("APPROVED");
  });
});

describe("reportTransition — named cases", () => {
  const facts: ReportMatchFacts = { entrySide: "EITHER", mode: "CONFIRM", isBye: false, hasBoards: true, complete: true };
  const homeCaptain: ReportActor = { kind: "teamOfficial", side: "HOME", role: "CAPTAIN", userId: "u-home" };
  const awayCaptain: ReportActor = { kind: "teamOfficial", side: "AWAY", role: "CAPTAIN", userId: "u-away" };

  it("nobody confirms their own entry — not even a user who is an official of both teams", () => {
    const entered: ReportState = { status: "ENTERED", reportedSide: "HOME", reportedById: "u-both" };
    expect(reportTransition(entered, facts, "confirm", { kind: "teamOfficial", side: "AWAY", role: "CAPTAIN", userId: "u-both" })).toEqual({
      ok: false,
      code: "REPORT_OWN_ENTRY",
    });
    expect(reportTransition(entered, facts, "confirm", awayCaptain).ok).toBe(true);
  });

  it("the home-only setting lets the away side confirm but not enter", () => {
    const home = { ...facts, entrySide: "HOME" as const };
    expect(reportTransition({ status: "OPEN", reportedSide: null }, home, "enter", awayCaptain)).toEqual({ ok: false, code: "REPORT_HOME_ONLY" });
    const entered = reportTransition({ status: "OPEN", reportedSide: null }, home, "enter", homeCaptain);
    expect(entered).toMatchObject({ ok: true, status: "ENTERED", reportedSide: "HOME" });
    expect(reportTransition({ status: "ENTERED", reportedSide: "HOME" }, home, "confirm", awayCaptain)).toMatchObject({ ok: true, status: "CONFIRMED" });
  });

  it("the director reaches APPROVED from every state with an entry", () => {
    for (const status of REPORT_STATUSES) {
      expect(reportTransition({ status, reportedSide: "AWAY" }, facts, "enter", { kind: "director" })).toMatchObject({ ok: true, status: "APPROVED", writesResults: true });
      expect(reportTransition({ status, reportedSide: "AWAY" }, facts, "approve", { kind: "director" })).toMatchObject({ ok: true, status: "APPROVED" });
    }
  });

  it("an official score keeps the status", () => {
    for (const status of REPORT_STATUSES) {
      expect(reportTransition({ status, reportedSide: null }, facts, "official", { kind: "director" })).toMatchObject({ ok: true, status });
    }
  });
});

describe("reportColumns", () => {
  const now = new Date("2026-12-20T10:00:00Z");
  const captain = (side: ReportSide): ReportActor => ({ kind: "teamOfficial", side, role: "CAPTAIN" });
  const ok = (status: ReportStatus, reportedSide: ReportSide | null) => ({ ok: true as const, status, reportedSide, writesResults: false });

  it("a captain's entry restarts the report and carries its late flag", () => {
    const cols = reportColumns({ status: "OPEN", reportedSide: null, reportLate: false }, "enter", captain("HOME"), ok("ENTERED", "HOME"), {
      userId: "u1",
      now,
      late: true,
    });
    expect(cols).toEqual({
      reportStatus: "ENTERED",
      reportedById: "u1",
      reportedSide: "HOME",
      reportedAt: now,
      reportLate: true,
      confirmedById: null,
      confirmedAt: null,
      approvedById: null,
      approvedAt: null,
    });
  });

  it("a correction by the same side keeps an earlier late flag; a new entry does not", () => {
    const late = { status: "ENTERED" as const, reportedSide: "HOME" as const, reportLate: true };
    expect(reportColumns(late, "enter", captain("HOME"), ok("ENTERED", "HOME"), { userId: "u1", now }).reportLate).toBe(true);
    expect(reportColumns({ status: "OPEN", reportedSide: null, reportLate: true }, "enter", captain("AWAY"), ok("ENTERED", "AWAY"), { userId: "u2", now }).reportLate).toBe(false);
  });

  it("a confirmation stamps the confirmer; a dispute only the status", () => {
    const before = { status: "ENTERED" as const, reportedSide: "HOME" as const, reportLate: false };
    expect(reportColumns(before, "confirm", captain("AWAY"), ok("CONFIRMED", "HOME"), { userId: "u2", now })).toEqual({
      reportStatus: "CONFIRMED",
      confirmedById: "u2",
      confirmedAt: now,
    });
    expect(reportColumns(before, "dispute", captain("AWAY"), ok("DISPUTED", "HOME"), { userId: "u2", now })).toEqual({
      reportStatus: "DISPUTED",
      confirmedById: null,
      confirmedAt: null,
    });
  });

  it("DIRECT (league WTO port, phase 4): an entry is confirmed by rule — a time, no confirmer; a dispute takes it back", () => {
    const cols = reportColumns({ status: "OPEN", reportedSide: null, reportLate: false }, "enter", captain("HOME"), ok("CONFIRMED", "HOME"), { userId: "u1", now });
    expect(cols).toMatchObject({ reportStatus: "CONFIRMED", reportedById: "u1", confirmedById: null, confirmedAt: now, approvedById: null });
    const standing = { status: "CONFIRMED" as const, reportedSide: "HOME" as const, confirmedById: null, reportLate: true };
    // The own correction keeps the late flag of the standing entry.
    expect(reportColumns(standing, "enter", captain("HOME"), ok("CONFIRMED", "HOME"), { userId: "u1", now }).reportLate).toBe(true);
    expect(reportColumns(standing, "dispute", captain("AWAY"), ok("DISPUTED", "HOME"), { userId: "u2", now })).toEqual({
      reportStatus: "DISPUTED",
      confirmedById: null,
      confirmedAt: null,
    });
  });

  it("the director's entry and approval stamp the approver; an official score changes nothing else", () => {
    const before = { status: "DISPUTED" as const, reportedSide: "HOME" as const, reportLate: false };
    for (const action of ["enter", "approve"] as const) {
      expect(reportColumns(before, action, { kind: "director" }, ok("APPROVED", "HOME"), { userId: "d", now })).toEqual({
        reportStatus: "APPROVED",
        approvedById: "d",
        approvedAt: now,
      });
    }
    expect(reportColumns(before, "official", { kind: "director" }, ok("DISPUTED", "HOME"), { userId: "d", now })).toEqual({ reportStatus: "DISPUTED" });
  });
});

describe("the entry window", () => {
  const start = new Date("2026-12-20T09:00:00Z");
  it("flags an entry after the window, never before or without one", () => {
    expect(isLateEntry(start, 24, new Date("2026-12-21T09:00:00Z"))).toBe(false);
    expect(isLateEntry(start, 24, new Date("2026-12-21T09:00:01Z"))).toBe(true);
    expect(isLateEntry(start, 0, new Date("2026-12-20T09:00:01Z"))).toBe(true);
    expect(isLateEntry(start, null, new Date("2030-01-01T00:00:00Z"))).toBe(false);
    expect(isLateEntry(null, 24, new Date("2030-01-01T00:00:00Z"))).toBe(false);
  });
});

describe("release and decision predicates", () => {
  it("reportDecidesMatch: CONFIRMED and APPROVED only (the single definition)", () => {
    expect(REPORT_STATUSES.filter((s) => reportDecidesMatch({ reportStatus: s } as Parameters<typeof reportDecidesMatch>[0]))).toEqual(["CONFIRMED", "APPROVED"]);
  });

  it("reportReleased: no report and approved always; the rest with the flag", () => {
    for (const s of REPORT_STATUSES) {
      expect(reportReleased(s, true)).toBe(true);
      expect(reportReleased(s, false)).toBe(s === "OPEN" || s === "APPROVED");
    }
    expect(reportReleased(null, false)).toBe(true);
  });

  it("reportAwaitsApproval: ENTERED, CONFIRMED, DISPUTED", () => {
    expect(REPORT_STATUSES.filter((s) => reportAwaitsApproval(s))).toEqual(["ENTERED", "CONFIRMED", "DISPUTED"]);
  });

  it("opponentLineupVisible (review M4): built boards; with the flag only once both lineups are in — never before the own", () => {
    const v = (releaseLineups: boolean, boardsBuilt: boolean, ownSubmitted: boolean, opponentSubmitted: boolean) =>
      opponentLineupVisible({ releaseLineups, boardsBuilt, ownSubmitted, opponentSubmitted });
    expect(v(false, false, true, true)).toBe(false);
    expect(v(false, true, true, true)).toBe(true);
    expect(v(true, false, false, true)).toBe(false);
    expect(v(true, false, true, false)).toBe(false);
    expect(v(true, false, true, true)).toBe(true);
  });

  it("captainMayChangeLineup (review M4): not once both lineups are in; the second side's first lineup is allowed", () => {
    expect(captainMayChangeLineup({ ownSubmitted: false, opponentSubmitted: false })).toBe(true);
    expect(captainMayChangeLineup({ ownSubmitted: true, opponentSubmitted: false })).toBe(true);
    expect(captainMayChangeLineup({ ownSubmitted: false, opponentSubmitted: true })).toBe(true);
    expect(captainMayChangeLineup({ ownSubmitted: true, opponentSubmitted: true })).toBe(false);
  });

  it("boardsHaveResults (review M2): a result on a board between two players", () => {
    expect(boardsHaveResults([{ result: "NOT_PLAYED", blackPlayerId: "b" }])).toBe(false);
    expect(boardsHaveResults([{ result: "WHITE_WIN_FORFEIT", blackPlayerId: null }])).toBe(false);
    expect(boardsHaveResults([{ result: "DRAW", blackPlayerId: "b" }])).toBe(true);
  });
});

describe("allowedReportActions", () => {
  const facts = { entrySide: "EITHER" as const, mode: "CONFIRM" as const, isBye: false, hasBoards: true };
  it("no captain button over results the director entered, none on a tiebreak round", () => {
    const home: ReportActor = { kind: "teamOfficial", side: "HOME", role: "CAPTAIN" };
    expect(allowedReportActions({ status: "OPEN", reportedSide: null }, { ...facts, resultsEntered: true }, home)).toEqual([]);
    expect(allowedReportActions({ status: "OPEN", reportedSide: null }, { ...facts, tiebreakRound: true }, home)).toEqual([]);
  });

  it("the buttons of each side through a whole report", () => {
    const home: ReportActor = { kind: "teamOfficial", side: "HOME", role: "CAPTAIN" };
    const away: ReportActor = { kind: "teamOfficial", side: "AWAY", role: "DEPUTY" };
    const mail: ReportActor = { kind: "teamOfficial", side: "AWAY", role: "MAIL_RECIPIENT" };
    expect(allowedReportActions({ status: "OPEN", reportedSide: null }, facts, home)).toEqual(["enter"]);
    expect(allowedReportActions({ status: "ENTERED", reportedSide: "HOME" }, facts, home)).toEqual(["enter"]);
    expect(allowedReportActions({ status: "ENTERED", reportedSide: "HOME" }, facts, away)).toEqual(["confirm", "dispute"]);
    expect(allowedReportActions({ status: "CONFIRMED", reportedSide: "HOME" }, facts, away)).toEqual([]);
    expect(allowedReportActions({ status: "OPEN", reportedSide: null }, facts, mail)).toEqual([]);
    expect(allowedReportActions({ status: "DISPUTED", reportedSide: "HOME" }, facts, { kind: "director" })).toEqual(["enter", "approve", "official"]);
  });

  it("DIRECT and DIRECTOR follow the mode (league WTO port, phase 4)", () => {
    const home: ReportActor = { kind: "teamOfficial", side: "HOME", role: "CAPTAIN" };
    const away: ReportActor = { kind: "teamOfficial", side: "AWAY", role: "CAPTAIN" };
    const direct = { ...facts, mode: "DIRECT" as const };
    const byRule: ReportState = { status: "CONFIRMED", reportedSide: "HOME", confirmedById: null };
    expect(allowedReportActions({ status: "OPEN", reportedSide: null }, direct, home)).toEqual(["enter"]);
    expect(allowedReportActions(byRule, direct, home)).toEqual(["enter"]);
    expect(allowedReportActions(byRule, direct, away)).toEqual(["dispute"]);
    // A completed round: only the dispute of the standing entry remains.
    expect(allowedReportActions(byRule, direct, home, { roundCompleted: true })).toEqual([]);
    expect(allowedReportActions(byRule, direct, away, { roundCompleted: true })).toEqual(["dispute"]);
    const director = { ...facts, mode: "DIRECTOR" as const };
    expect(allowedReportActions({ status: "ENTERED", reportedSide: "HOME" }, director, away)).toEqual(["dispute"]);
    expect(allowedReportActions({ status: "ENTERED", reportedSide: "HOME" }, director, away, { roundCompleted: true })).toEqual([]);
  });

  it("disputeOnCompletedRound: only a DIRECT entry standing by rule, only a dispute", () => {
    const byRule: ReportState = { status: "CONFIRMED", reportedSide: "HOME", confirmedById: null };
    expect(disputeOnCompletedRound(byRule, "DIRECT", "dispute")).toBe(true);
    expect(disputeOnCompletedRound(byRule, "DIRECT", "enter")).toBe(false);
    expect(disputeOnCompletedRound(byRule, "CONFIRM", "dispute")).toBe(false);
    expect(disputeOnCompletedRound({ ...byRule, confirmedById: "u" }, "DIRECT", "dispute")).toBe(false);
    expect(disputeOnCompletedRound({ status: "ENTERED", reportedSide: "HOME" }, "DIRECT", "dispute")).toBe(false);
  });
});
