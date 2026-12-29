/**
 * Source guard (final review, finding 4): every query that lists the team
 * matches of a round orders them by `TeamPairing.matchNumber` (then `id`) —
 * `TEAM_MATCH_ORDER` from `src/lib/team/match-order.ts`. Without an
 * `orderBy` Postgres returns the rows of one round in any order, and rows a
 * generator wrote in one transaction share their `createdAt`: the round GET,
 * public pages, kiosk, exports and reports listed the same matches in a
 * different order from one request to the next.
 *
 * A query that only aggregates (scores, tiebreaks, flags, validation by id)
 * may stay unordered; such files are listed below with how many unordered
 * queries they hold and why. A new listing query fails this test until it
 * uses `TEAM_MATCH_ORDER` or is added here with its reason.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(process.cwd(), "src");

/** Unordered team-pairing queries allowed per file (path relative to src/), with why. */
const UNORDERED_ALLOWED: Record<string, { count: number; why: string }> = {
  "app/(dashboard)/tournaments/[id]/standings/page.tsx": { count: 1, why: "board performance aggregate" },
  "lib/league/public-lineup-players.ts": { count: 1, why: "set of publicly named players (team leagues M1)" },
  "lib/ingest/overwrite.ts": { count: 1, why: "SWT update: match lookup by round and teams (final review M4)" },
  "app/(dashboard)/tournaments/[id]/reports/_views/fide-rating-report-section.tsx": { count: 1, why: "per-player game aggregate" },
  "app/api/tournaments/[id]/rounds/[roundNumber]/_actions/edit-lineup.ts": { count: 1, why: "lineup validation by id" },
  "app/api/tournaments/[id]/rounds/[roundNumber]/_actions/enter-results.ts": { count: 1, why: "team result validation by id" },
  "app/api/tournaments/[id]/rounds/[roundNumber]/_actions/delete-round.ts": { count: 1, why: "deletion facts (isManual flags)" },
  "app/api/tournaments/[id]/rounds/[roundNumber]/resolve-tied-match/route.ts": { count: 1, why: "bracket slots" },
  "app/api/tournaments/[id]/teams/[teamId]/route.ts": { count: 1, why: "round numbers of a team's matches" },
  "app/api/tournaments/[id]/teams/[teamId]/missed-rounds/route.ts": { count: 1, why: "round numbers of a team's matches" },
  "app/api/tournaments/[id]/export/rating-report/route.ts": { count: 1, why: "per-player game aggregate" },
  "lib/tiebreak/team-calculator.ts": { count: 1, why: "scores" },
  "lib/league/struck-matches.ts": { count: 1, why: "set of teams with a withdrawal forfeit (league WTO port, phase 5)" },
  "lib/league/team-withdrawal-apply.ts": { count: 1, why: "set of rounds holding a team's open match (league WTO port, phase 5)" },
  "lib/tiebreak/struck-teams.ts": { count: 1, why: "a withdrawn team's appearances (league strike rule)" },
  "lib/tiebreak/withdrawal-cutoffs.ts": { count: 1, why: "withdrawn teams' last appearance (credit cut-offs)" },
  "lib/kiosk/latest-results-snapshot.ts": { count: 1, why: "recent-results feed, ordered by updatedAt" },
  "lib/late-entry/apply.ts": { count: 1, why: "a team's rows by round" },
  "lib/tournament-settings/pending-rounds-above.ts": { count: 2, why: "_count of a PENDING round's rows (its type and its query)" },
  "lib/knockout/ko-calculator.ts": { count: 1, why: "bracket slots" },
  "lib/pairing/round-generation/preview-display.ts": { count: 1, why: "scores before the round" },
  "lib/pairing/round-generation/preview-inputs.ts": { count: 1, why: "input digest, ordered by id" },
  "lib/pairing/round-generation/swiss-team.ts": { count: 2, why: "engine history and display scores" },
  "lib/pairing/round-generation/not-yet-met-round.ts": { count: 1, why: "who has met" },
  "lib/pairing/round-generation/knockout-team.ts": { count: 5, why: "home/away balance, bracket slots (the chain and the third-place chain, D3.5)" },
  "lib/pairing/round-generation/ko-chain.ts": { count: 1, why: "bracket slots (the team chain walk's include)" },
  "lib/pairing/round-generation/ko-continuation.ts": { count: 1, why: "bracket slots" },
  "lib/results/apply.ts": { count: 1, why: "one match by id" },
  "lib/results/entry.ts": { count: 1, why: "team result validation by id under the round lock" },
  "lib/results/force-complete-tx.ts": { count: 1, why: "open boards of a round under the round lock" },
  "lib/rounds/lineup.ts": { count: 1, why: "lineup validation by id under the round lock" },
  "lib/stages/engines/knockout-stage.ts": { count: 1, why: "bracket slots" },
  "lib/reports/crosstable-rounds.ts": { count: 2, why: "scores (and a league round robin's decided matches, Phase 3)" },
  "lib/league/match-facts-load.ts": { count: 2, why: "match facts / effective dates into a map by id" },
  "lib/kiosk/matchday-snapshot.ts": { count: 1, why: "which round the match day shows (a predicate over the open rounds' matches)" },
  "lib/league/held-results.ts": { count: 1, why: "rounds played: a count over each round's matches" },
  "lib/league/season-hub-load.ts": { count: 1, why: "league plan: next match day per division (min over the matches)" },
  "lib/league/match-facts-apply.ts": { count: 1, why: "the rounds of the matches naming a venue (its snapshot refresh)" },
  "lib/team/manual-pairings-apply.ts": { count: 1, why: "an edited match's facts by id (kept when it keeps its teams)" },
  "lib/league/final-table.ts": { count: 1, why: "is every match decided (the final table)" },
  "app/(dashboard)/tournaments/[id]/teams/page.tsx": { count: 1, why: "each team's last decided round (the withdraw dialog)" },
  "lib/offline/push-apply.ts": { count: 2, why: "the server's venue / host club links, by id; the server's match reports, by id (Phase 5)" },
  "lib/league/captain-view.ts": { count: 1, why: "the report status of a team's fixtures, into a map by id" },
  "lib/league/match-report-apply.ts": { count: 2, why: "the matches a director's entry touched / one match by id (report columns, official score)" },
  "lib/pairing/round-generation/generation-state.ts": { count: 1, why: "count of a round's postponed open matches" },
  "lib/stages/completed-rounds.ts": { count: 1, why: "whether a league round has a decided match" },
  "lib/reports/progress-data.ts": { count: 1, why: "scores" },
  "lib/reports/knockout-progress-data.ts": { count: 1, why: "bracket slots" },
  "lib/tournament-conversion-apply.ts": { count: 1, why: "isManual flags" },
};

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === "__tests__" || name === "generated" || name === "node_modules") continue;
      sourceFiles(path, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(path);
    }
  }
  return out;
}

/** The text from `open` (index of an opening bracket) to its matching close. */
function balanced(src: string, open: number): string {
  const pairs: Record<string, string> = { "(": ")", "{": "}" };
  const close = pairs[src[open]];
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === src[open]) depth++;
    else if (src[i] === close && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

interface Query {
  line: number;
  ordered: boolean;
}

/** The team-pairing list queries of a file: `teamPairing.findMany(…)` and `teamPairings: {…}` / `: true` in a query. */
function teamPairingQueries(src: string): Query[] {
  const out: Query[] = [];
  const lineOf = (i: number) => src.slice(0, i).split("\n").length;
  const isOrdered = (block: string) => /TEAM_MATCH_ORDER|matchNumber:\s*"asc"/.test(block);
  const inComment = (i: number) => /^\s*(\*|\/\/)/.test(src.slice(src.lastIndexOf("\n", i) + 1, i));
  for (const m of src.matchAll(/teamPairing\.findMany\(/g)) {
    if (inComment(m.index)) continue;
    const block = balanced(src, m.index + m[0].length - 1);
    out.push({ line: lineOf(m.index), ordered: isOrdered(block) });
  }
  // `teamPairings: {…}`, `: true`, or a conditional include (`cond ? {…} : false`).
  for (const m of src.matchAll(/\bteamPairings:\s*(?:[^,{};]*?\?\s*)?(\{|true\b)/g)) {
    if (inComment(m.index)) continue;
    if (m[1] === "true") {
      out.push({ line: lineOf(m.index), ordered: false });
      continue;
    }
    const block = balanced(src, m.index + m[0].length - 1);
    // A type declaration or a relation filter (`some`) is not a query.
    if (!/\b(select|include|orderBy)\s*:/.test(block)) continue;
    out.push({ line: lineOf(m.index), ordered: isOrdered(block) });
  }
  return out;
}

describe("team matches are listed in match order", () => {
  const files = sourceFiles(ROOT);
  const unordered = new Map<string, number[]>();
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    if (!/teamPairing/.test(src)) continue;
    const lines = teamPairingQueries(src).filter((q) => !q.ordered).map((q) => q.line);
    if (lines.length > 0) unordered.set(relative(ROOT, file), lines);
  }

  it("every unordered team-pairing query is an aggregate listed in UNORDERED_ALLOWED", () => {
    const offenders = [...unordered.entries()]
      .filter(([file, lines]) => lines.length > (UNORDERED_ALLOWED[file]?.count ?? 0))
      .map(([file, lines]) => `${file}: unordered at lines ${lines.join(", ")}`);
    expect(offenders).toEqual([]);
  });

  it("the allow list is not stale", () => {
    const stale = Object.entries(UNORDERED_ALLOWED)
      .filter(([file, { count }]) => (unordered.get(file)?.length ?? 0) < count)
      .map(([file]) => file);
    expect(stale).toEqual([]);
  });

  it("the listing queries named in the finding are ordered", () => {
    for (const file of [
      // The round GET / PATCH answer: its loader (moved out of the route).
      "lib/rounds/load-round.ts",
      "app/api/tournaments/[id]/rounds/[roundNumber]/team-pairings/route.ts",
      "app/public/tournaments/[slugOrId]/pairings/page.tsx",
      "app/(dashboard)/tournaments/[id]/pairings/page.tsx",
      "app/(dashboard)/tournaments/[id]/reports/_views/context.ts",
      "lib/kiosk/pairings-snapshot.ts",
      "lib/export/excel-reports.ts",
      "lib/backup.ts",
    ]) {
      const queries = teamPairingQueries(readFileSync(join(ROOT, file), "utf8"));
      expect(queries.some((q) => q.ordered), file).toBe(true);
    }
  });
});
