// src/app/(dashboard)/tournaments/[id]/reports/__tests__/reports-wam-groups.test.tsx
import { describe, test, expect, vi } from "vitest";

/**
 * The reports of a WAM stage (final review, finding 2): its groups are the
 * `Player.group` labels (no `StageGroup` rows), and groups that never played
 * each other have no common table. The standings, two-column standings,
 * crosstable and progress reports print one table per WAM group, in the WAM
 * group order, the tables the WAM calculator ranks (`calculateWamStandings`);
 * the prize list awards no overall place from a grouped WAM stage.
 *
 * Fixtures (src/test/report-page-harness.tsx, WAM "single": p1–p3 in group A,
 * p4–p6 in group B, rounds 1–2 COMPLETED, 3 PAIRED):
 * - WAM → knockout in its group phase (every round in stage 0),
 * - WAM → knockout while the bracket is played (round 3 in the knockout stage),
 * - a plain WAM (one stage).
 */

vi.mock("@/lib/db", async () => ({
  db: (await import("@/test/report-page-harness")).fakeDb,
}));
// The viewer is no SUPER_ADMIN (its DB role; the DWZ engine test stays refused).
vi.mock("@/lib/reports/viewer", () => ({ viewerIsSuperAdmin: async () => false }));
vi.mock("@/lib/tournament-access", async () => ({ getTournamentAccess: async () => (await import("@/test/server-page")).dashboardAccess() }));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({ user: { id: "u1", role: "ARBITER" } })),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/tournaments/t1/reports",
}));
vi.mock("next/link", async () => ({
  default: (await import("@/test/report-page-harness")).LinkStub,
}));
vi.mock("next-intl/server", async () => {
  const { translator } = await import("@/test/report-page-harness");
  return {
    getTranslations: async (arg?: string | { namespace?: string }) =>
      translator(typeof arg === "string" ? arg : arg?.namespace),
    getLocale: async () => "en",
  };
});
vi.mock("next-intl", async () => {
  const { translator } = await import("@/test/report-page-harness");
  return {
    useTranslations: (ns?: string) => translator(ns),
    useLocale: () => "en",
    NextIntlClientProvider: ({ children }: { children: unknown }) => children,
  };
});
vi.mock("@/lib/tiebreak/calculator", async () => ({
  calculateStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateStandings,
}));
vi.mock("@/lib/tiebreak/team-calculator", async () => ({
  calculateTeamStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateTeamStandings,
}));
vi.mock("@/lib/reports/progress-data", async () => {
  const { fakeCalculators } = await import("@/test/report-page-harness");
  return {
    loadProgressTable: fakeCalculators.loadProgressTable,
    loadTeamProgressTable: fakeCalculators.loadTeamProgressTable,
  };
});
vi.mock("@/lib/wam/wam-calculator", async () => ({
  calculateWamStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateWamStandings,
  isWamGroupRound: () => true,
}));
vi.mock("@/lib/stages/final-ranking", async () => ({
  loadFinalRanking: (await import("@/test/report-page-harness")).fakeCalculators.loadFinalRanking,
}));
vi.mock("@/components/tournament/tournament-hero", async () => ({
  TournamentHero: (await import("@/test/report-page-harness")).propsStub("tournament-hero"),
}));
vi.mock("@/components/reports/report-toolbar", async () => ({
  ReportToolbar: (await import("@/test/report-page-harness")).propsStub("report-toolbar"),
}));



import ReportsPage from "../page";
import { buildFixture, harness, loadFixture, renderPage, type Fixture } from "@/test/report-page-harness";

async function render(fixture: Fixture, search: Record<string, string>) {
  loadFixture(fixture);
  const element = await ReportsPage({
    params: Promise.resolve({ id: "t1" }),
    searchParams: Promise.resolve(search),
  });
  const html = await renderPage(element);
  return { html, calls: [...harness.calls] };
}

type Phase = "groups" | "bracket" | "plain";

/** The WAM fixture as a WAM → knockout pipeline (or the plain WAM). */
function wamFixture(phase: Phase): Fixture {
  const f = buildFixture("WAM");
  if (phase === "plain") return f;
  const stages = [
    { id: "s0", tournamentId: "t1", index: 0, name: "Gruppenphase", pairingSystem: "WAM", status: phase === "groups" ? "ACTIVE" : "COMPLETED", isPlayoff: false, rounds: 2, config: {} },
    { id: "s1", tournamentId: "t1", index: 1, name: "Finale", pairingSystem: "KNOCKOUT", status: phase === "groups" ? "PENDING" : "ACTIVE", isPlayoff: false, rounds: 0, config: {} },
  ];
  if (phase === "bracket") {
    const r3 = f.rounds.find((r) => r.roundNumber === 3)!;
    r3.stageId = "s1";
    r3.koRoundIndex = 0;
  }
  for (const stage of stages) (stage as Record<string, unknown>).roundsList = f.rounds.filter((r) => r.stageId === stage.id);
  f.stages.splice(0, f.stages.length, ...stages);
  return f;
}

const PLAYERS = ["Alpha, Anna", "Beta, Bernd", "Gamma, Gerd", "Delta, Dora", "Epsilon, Emil", "Zeta, Zoe"];
const GROUP_A = ["Alpha, Anna", "Beta, Bernd", "Gamma, Gerd"];
const GROUP_B = ["Delta, Dora", "Epsilon, Emil", "Zeta, Zoe"];
const SCOPE_A = '{"entrantIds":["p1","p2","p3"],"stageId":"s0"}';
const SCOPE_B = '{"entrantIds":["p4","p5","p6"],"stageId":"s0"}';
const HEADER: Record<Phase, string> = {
  groups: "Characterization Open — Gruppenphase — ",
  bracket: "Characterization Open — Gruppenphase — ",
  plain: "Characterization Open — ",
};

/** The printed tables by their header: group label → the player names printed under it. */
function tablesByGroup(html: string, header: string) {
  return html
    .split(header)
    .slice(1)
    .map((chunk) => ({
      group: /^[AB]\b/.exec(chunk)?.[0],
      names: PLAYERS.filter((n) => chunk.includes(n)),
    }))
    .filter((t) => t.group);
}

/** A printed prize amount ("100.00 EUR", React's text separators allowed). */
const amount = (n: number) => new RegExp(`${n}\\.00(?:<!-- -->| )*EUR`);
const calledWith = (calls: string[], fn: string) => calls.filter((c) => c.startsWith(`${fn}(`));

describe.each<Phase>(["groups", "bracket", "plain"])("WAM stage (%s): one table per WAM group", (phase) => {
  test.each(["standings", "standings-2col", "crosstable"])("%s", async (type) => {
    const { html, calls } = await render(wamFixture(phase), { type, round: "2" });
    const tables = tablesByGroup(html, HEADER[phase]);
    expect(tables.map((t) => t.group)).toEqual(["A", "B"]);
    // Each table holds its own group only (the two-column report may split it).
    for (const t of tables) {
      const own = t.group === "A" ? GROUP_A : GROUP_B;
      expect(t.names.every((n) => own.includes(n)), `${t.group}: ${t.names}`).toBe(true);
    }
    // Ranked by the WAM group tables, never by one score table across the groups.
    expect(calledWith(calls, "calculateWamStandings").length).toBeGreaterThan(0);
    expect(calledWith(calls, "calculateStandings").filter((c) => !c.includes("entrantIds"))).toEqual([]);
  });

  test("progress", async () => {
    const { calls } = await render(wamFixture(phase), { type: "progress" });
    expect(calledWith(calls, "loadProgressTable")).toEqual([
      `loadProgressTable("t1", {"scope":${SCOPE_A},"upToRound":2})`,
      `loadProgressTable("t1", {"scope":${SCOPE_B},"upToRound":2})`,
    ]);
  });

  test("prize list: no overall place awarded, each group's ranking", async () => {
    const { html } = await render(wamFixture(phase), { type: "prize-list" });
    expect(html).not.toMatch(amount(100));
    expect(html).not.toMatch(amount(50));
    const sections = html.split('data-testid="prize-list-group"').slice(1);
    expect(sections.map((s) => /<h3[^>]*>([^<]+)<\/h3>/.exec(s)?.[1])).toEqual(["A", "B"]);
    // A pipeline: the bracket decides later; a plain WAM: the organiser assigns.
    expect(html).toContain(phase === "plain" ? "prizeListReport.groupsPreliminary" : "prizeListReport.preliminaryGrouped");
  });
});

describe("a WAM whose players have one group label (or none) prints one table as before", () => {
  test("no group labels: the classic tables and prizes", async () => {
    const f = buildFixture("WAM");
    for (const p of f.players) p.group = null;
    const { html, calls } = await render(f, { type: "standings", round: "2" });
    expect(calledWith(calls, "calculateWamStandings")).toEqual([]);
    expect(html).not.toContain("Characterization Open — A");
    const prizes = await render(f, { type: "prize-list" });
    // Alpha and Gamma both on 1.5 points share by the Hort system (D6):
    // 50 + 37.50 and 25 + 37.50.
    expect(prizes.html).toMatch(/87\.50(?:<!-- -->| )*EUR/);
    expect(prizes.html).toMatch(/62\.50(?:<!-- -->| )*EUR/);
  });
});
