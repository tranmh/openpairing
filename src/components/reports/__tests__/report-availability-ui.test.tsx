/// <reference types="vitest/globals" />
// The toolbar's report picker and the bulk dialog's checklist offer exactly
// the report types of the availability matrix (src/lib/reports/__tests__/
// availability-matrix.ts), which the Excel export enforces too. Static markup
// with the Base UI Select / Dialog replaced by plain elements: the closed
// popups render nothing during SSR.
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { REPORT_TYPES, type ReportType } from "@/lib/reports/format";
import {
  MATRIX_TOURNAMENT_TYPES,
  expectedAvailable,
} from "@/lib/reports/__tests__/availability-matrix";

const search = vi.hoisted(() => ({ current: new URLSearchParams() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  useSearchParams: () => search.current,
  usePathname: () => "/tournaments/t1/reports",
}));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectItem: ({ value }: { value: string }) => <option value={value} />,
}));
vi.mock("@/components/ui/dialog", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Dialog: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
    DialogContent: Pass,
    DialogHeader: Pass,
    DialogTitle: Pass,
    DialogDescription: Pass,
    DialogFooter: Pass,
  };
});
vi.mock("@/components/ui/checkbox", () => ({ Checkbox: () => <input type="checkbox" /> }));
vi.mock("@/components/print/print-confirm-dialog", () => ({ PrintConfirmDialog: () => null }));
vi.mock("@/components/print/print-button", () => ({ PrintButton: () => null }));
vi.mock("../layout-config-sheet", () => ({ LayoutConfigSheet: () => null }));

import { ReportToolbar } from "../report-toolbar";
import { BulkOutputDialog } from "../bulk-output-dialog";

const cases = MATRIX_TOURNAMENT_TYPES.flatMap((tournamentType) =>
  [true, false].flatMap((ratedFide) =>
    [false, true].flatMap((viewerIsSuperAdmin) =>
      [false, true].map((leagueSeason) => [tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason] as const),
    ),
  ),
);
const expected = (
  tournamentType: (typeof MATRIX_TOURNAMENT_TYPES)[number],
  ratedFide: boolean,
  viewerIsSuperAdmin: boolean,
  leagueSeason: boolean,
) =>
  REPORT_TYPES.map((r) => r.key).filter((k) =>
    expectedAvailable(k, tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason),
  );

/** The toolbar markup without the bulk dialog it mounts (closed anyway). */
function toolbarHtml(
  tournamentType: string,
  ratedFide: boolean,
  type?: ReportType,
  viewerIsSuperAdmin?: boolean,
  query: Record<string, string> = {},
  leagueSeason?: boolean,
): string {
  search.current = new URLSearchParams({ ...(type ? { type } : {}), ...query });
  return renderToStaticMarkup(
    <ReportToolbar
      tournamentId="t1"
      publicSlugOrId="t1"
      completedRounds={[1, 2]}
      tournamentType={tournamentType}
      ratedFide={ratedFide}
      viewerIsSuperAdmin={viewerIsSuperAdmin}
      leagueSeason={leagueSeason}
    />,
  );
}

/** The report types the picker offers (its options carry the type keys). */
const REPORT_KEYS = new Set<string>(REPORT_TYPES.map((r) => r.key));
function pickerOptions(html: string): string[] {
  return [...html.matchAll(/<option value="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((value) => REPORT_KEYS.has(value));
}

describe("report picker (toolbar)", () => {
  test.each(cases)(
    "%s (ratedFide %s, super-admin viewer %s, league season %s)",
    (tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason) => {
      const offered = pickerOptions(toolbarHtml(tournamentType, ratedFide, undefined, viewerIsSuperAdmin, {}, leagueSeason));
      expect(offered).toEqual(expected(tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason));
    },
  );
});

describe("official DWZ evaluation: algorithm picker", () => {
  test("shown on the report, Botwinnik and Aljechin", () => {
    const html = toolbarHtml("SWISS", false, "official-dwz", true);
    expect(html).toContain('<option value="botwinnik"');
    expect(html).toContain('<option value="aljechin"');
  });

  test("not shown to a viewer who is not a super admin, even on the report's URL", () => {
    const html = toolbarHtml("SWISS", false, "official-dwz", undefined);
    expect(html).not.toContain('<option value="botwinnik"');
  });

  test("not shown on any other report", () => {
    const html = toolbarHtml("SWISS", false, "standings", true);
    expect(html).not.toContain('<option value="botwinnik"');
  });
});

describe("bulk dialog checklist", () => {
  // The dialog's label keys (reports.<labelKey>) in REPORT_TYPES order.
  const LABEL: Record<string, ReportType> = {
    startingRankList: "starting-rank",
    alphabeticalList: "alphabetical",
    pairings: "pairings",
    results: "results",
    standingsReport: "standings",
    standings2Col: "standings-2col",
    crosstable: "crosstable",
    progressTable: "progress",
    statistics: "statistics",
    normList: "norm-list",
    it1Report: "it1",
    it3Report: "it3",
    arbiterReport: "arbiter-report",
    playerCards: "player-cards",
    nameCards: "name-cards",
    gameProtocols: "game-protocols",
    matchProtocols: "match-protocols",
    prizeList: "prize-list",
    ratingReport: "rating-report",
    officialDwz: "official-dwz",
    upsets: "upsets",
    leagueTopScorers: "league-top-scorers",
    leagueTeamSeason: "league-team-season",
  };
  test.each(cases)("%s (ratedFide %s, super-admin viewer %s, league season %s)", (tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason) => {
    const html = renderToStaticMarkup(
      <BulkOutputDialog
        open
        onOpenChange={() => {}}
        tournamentId="t1"
        publicSlugOrId="t1"
        completedRounds={[1, 2]}
        tournamentType={tournamentType}
        ratedFide={ratedFide}
        viewerIsSuperAdmin={viewerIsSuperAdmin}
        leagueSeason={leagueSeason}
      />,
    );
    const offered = [...html.matchAll(/<span class="text-sm">reports\.([A-Za-z0-9]+)<\/span>/g)].map((m) => LABEL[m[1]]);
    expect(offered).toEqual(expected(tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason));
  });
});

// ─── Excel button: only for a report type with an Excel builder ─────────────

describe("toolbar Excel button", () => {
  /** Print-only report types: EXCEL_REPORTS has no builder (null) for them. */
  const PRINT_ONLY: ReportType[] = ["name-cards", "game-protocols", "match-protocols", "prize-list", "official-dwz", "upsets"];
  const hasExcelButton = (html: string) => />reports\.excel</.test(html);

  test.each(REPORT_TYPES.map((r) => r.key))("?type=%s", (type) => {
    // A tournament that offers the type (match protocols: team only; the
    // league reports: a team division of a league season).
    const league = type === "league-top-scorers" || type === "league-team-season";
    const tournamentType = type === "match-protocols" || league ? "SWISS_TEAM" : "SWISS";
    const html = toolbarHtml(tournamentType, true, type, true, {}, league || undefined);
    expect(html).toContain(`<option value="${type}"`);
    expect(hasExcelButton(html)).toBe(!PRINT_ONLY.includes(type));
    // The other actions stay.
    expect(html).toContain("reports.bulkOutput");
  });
});
