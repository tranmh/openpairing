// Arbiter cases: the pure decisions of the report stage scoping
// (stage-scopes.ts), the report headers of stages and groups, and which
// reports the bulk dialog offers / sends (availability.ts, excel-support.ts,
// components/reports/bulk-output-logic.ts) for odd inputs.
import { describe, expect, it } from "vitest";
import type { TournamentType } from "@/generated/prisma/client";
import {
  mayBeGroupedStage,
  needsStageScopes,
  reportHeaderForGroup,
  reportHeaderForStage,
  spansSeveralStages,
  type ReportStageRound,
} from "../stage-scopes";
import type { ReportTournamentInfo } from "../types";
import { availableReportTypes, isReportAvailable } from "../availability";
import { hasExcelExport, isExcelReportBuildable } from "../excel-support";
import { REPORT_TYPES, type ReportType } from "../format";
import {
  bulkDialogReportTypes,
  bulkReportCount,
  bulkReportsParam,
} from "@/components/reports/bulk-output-logic";

const r = (roundNumber: number, stageId: string | null, status = "COMPLETED"): ReportStageRound => ({
  roundNumber,
  status,
  stageId,
});

const ALL_TYPES: TournamentType[] = [
  "SWISS",
  "ROUND_ROBIN",
  "WAM",
  "KNOCKOUT",
  "SWISS_TEAM",
  "RR_TEAM",
  "KNOCKOUT_TEAM",
];

describe("spansSeveralStages", () => {
  it.each([
    ["no rounds", [], false],
    ["classic tournament (no stage ids)", [r(1, null), r(2, null)], false],
    ["one stage", [r(1, "s0"), r(2, "s0")], false],
    ["one stage plus legacy rounds without a stage", [r(1, null), r(2, "s0")], false],
    ["two stages", [r(1, "s0"), r(2, "s1")], true],
    ["two stages, the second only PENDING", [r(1, "s0"), r(2, "s1", "PENDING")], true],
    ["three stages out of order", [r(3, "s2"), r(1, "s0"), r(2, "s1")], true],
    ["an empty-string stage id counts as none", [r(1, ""), r(2, "s0")], false],
  ])("%s → %s", (_label, rounds, expected) => {
    expect(spansSeveralStages(rounds)).toBe(expected);
  });
});

describe("mayBeGroupedStage — only round robins, WAM and the individual Swiss whose rounds carry one stage", () => {
  const oneStage = [r(1, "s0"), r(2, "s0")];

  it.each(ALL_TYPES.map((t) => [t, t === "SWISS" || t === "ROUND_ROBIN" || t === "RR_TEAM" || t === "WAM"] as const))(
    "%s with one stage → %s",
    (type, expected) => {
      expect(mayBeGroupedStage(type, oneStage)).toBe(expected);
    },
  );

  it("no type known: never", () => {
    expect(mayBeGroupedStage(undefined, oneStage)).toBe(false);
  });

  it("round robin without stage ids (classic) → no stage read", () => {
    expect(mayBeGroupedStage("ROUND_ROBIN", [r(1, null)])).toBe(false);
  });

  it("round robin before round 1 (no rounds) → no stage read", () => {
    expect(mayBeGroupedStage("RR_TEAM", [])).toBe(false);
  });

  it("round robin spanning two stages is not 'maybe grouped' (it is a pipeline)", () => {
    expect(mayBeGroupedStage("ROUND_ROBIN", [r(1, "s0"), r(2, "s1")])).toBe(false);
  });
});

describe("needsStageScopes", () => {
  it.each(ALL_TYPES)("%s spanning two stages always needs the stage loaders", (type) => {
    expect(needsStageScopes(type, [r(1, "s0"), r(5, "s1")])).toBe(true);
  });

  it.each(ALL_TYPES)("%s, classic rounds without stage: never", (type) => {
    expect(needsStageScopes(type, [r(1, null), r(2, null)])).toBe(false);
  });

  it("a team Swiss with one stage: classic reading (no query)", () => {
    expect(needsStageScopes("SWISS_TEAM", [r(1, "s0")])).toBe(false);
  });

  it("a WAM or an individual Swiss with one stage: the loaders decide on the groups", () => {
    expect(needsStageScopes("WAM", [r(1, "s0")])).toBe(true);
    expect(needsStageScopes("SWISS", [r(1, "s0")])).toBe(true);
  });
});

describe("report headers of a stage and a group", () => {
  const info: ReportTournamentInfo = {
    name: "Stadtmeisterschaft 2026",
    type: "SWISS",
    dateFrom: new Date(Date.UTC(2026, 0, 10)),
    dateTo: null,
    location: "Köln",
  };

  it("a stage adds its name and its own system as the type line", () => {
    expect(reportHeaderForStage(info, { name: "Finale", pairingSystem: "KNOCKOUT" })).toEqual({
      ...info,
      name: "Stadtmeisterschaft 2026 — Finale",
      type: "KNOCKOUT",
    });
  });

  it("a stage-only system (placement bracket) keeps the tournament's type", () => {
    expect(reportHeaderForStage(info, { name: "Platzierung", pairingSystem: "PLACEMENT_BRACKET" }).type).toBe("SWISS");
  });

  it("the implicit stage of a single-stage tournament leaves the header as it is", () => {
    const h = reportHeaderForStage(info, { name: "Stage 1", pairingSystem: "ROUND_ROBIN", implicit: true });
    expect(h).toBe(info);
  });

  it("a group of a pipeline stage: '<tournament> — <stage> — <group>'", () => {
    expect(
      reportHeaderForGroup(info, { name: "Vorrunde", pairingSystem: "ROUND_ROBIN" }, { label: "Gruppe A" }).name,
    ).toBe("Stadtmeisterschaft 2026 — Vorrunde — Gruppe A");
  });

  it("a group of an implicit stage: '<tournament> — <group>', type unchanged", () => {
    const h = reportHeaderForGroup(info, { name: "x", pairingSystem: "RR_TEAM", implicit: true }, { label: "B" });
    expect(h.name).toBe("Stadtmeisterschaft 2026 — B");
    expect(h.type).toBe("SWISS");
  });

  it("dates and location pass through; the input header is not mutated", () => {
    const h = reportHeaderForGroup(info, { name: "S", pairingSystem: "WAM" }, { label: "1" });
    expect(h.dateFrom).toBe(info.dateFrom);
    expect(h.location).toBe("Köln");
    expect(info.name).toBe("Stadtmeisterschaft 2026");
  });

  it("RTL and long labels are concatenated verbatim", () => {
    const label = "مجموعة ١";
    expect(reportHeaderForGroup(info, { name: "S", pairingSystem: "WAM" }, { label }).name.endsWith(label)).toBe(true);
  });
});

describe("availability: inputs outside the seven types", () => {
  it("an unknown type string counts as a non-individual tournament", () => {
    const input = { tournamentType: "SOMETHING", ratedFide: true };
    expect(isReportAvailable("player-cards", input)).toBe(false);
    expect(isReportAvailable("match-protocols", input)).toBe(true);
    expect(isReportAvailable("norm-list", input)).toBe(false);
    expect(isReportAvailable("it3", input)).toBe(true);
    expect(isReportAvailable("standings", input)).toBe(true);
  });

  it("the experimental DWZ report is never offered without the super-admin flag, for any type", () => {
    for (const tournamentType of ALL_TYPES) {
      expect(availableReportTypes({ tournamentType, ratedFide: true }).map((x) => x.key)).not.toContain(
        "official-dwz",
      );
    }
  });

  it("a non-FIDE individual Swiss offers 15 of 21 types to a normal arbiter", () => {
    // minus norm-list, it1, it3, rating-report, match-protocols, official-dwz
    expect(availableReportTypes({ tournamentType: "SWISS", ratedFide: false }).map((x) => x.key)).toEqual([
      "starting-rank", "alphabetical", "pairings", "results", "standings", "standings-2col",
      "crosstable", "progress", "statistics", "arbiter-report", "player-cards", "name-cards",
      "game-protocols", "prize-list", "upsets",
    ]);
  });

  it("a FIDE-rated team Swiss: IT3 and the rating report, but no norm list / IT1 / player cards", () => {
    const keys = availableReportTypes({ tournamentType: "SWISS_TEAM", ratedFide: true }).map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["it3", "rating-report", "match-protocols"]));
    expect(keys).not.toContain("norm-list");
    expect(keys).not.toContain("it1");
    expect(keys).not.toContain("player-cards");
  });
});

describe("excel-support", () => {
  it.each(["name-cards", "game-protocols", "match-protocols", "prize-list", "official-dwz", "upsets"] as ReportType[])(
    "%s is print only",
    (type) => {
      expect(hasExcelExport(type)).toBe(false);
    },
  );

  it("every other type has an Excel export (17 of 22)", () => {
    expect(REPORT_TYPES.filter((t) => hasExcelExport(t.key))).toHaveLength(17);
  });

  it("buildable needs both: offered and exported (super admin + DWZ test is still not buildable)", () => {
    expect(isExcelReportBuildable("official-dwz", { tournamentType: "SWISS", ratedFide: true, viewerIsSuperAdmin: true })).toBe(false);
    expect(isExcelReportBuildable("norm-list", { tournamentType: "SWISS", ratedFide: false })).toBe(false);
    expect(isExcelReportBuildable("norm-list", { tournamentType: "ROUND_ROBIN", ratedFide: true })).toBe(true);
  });
});

describe("bulk dialog: count and request", () => {
  const offered = bulkDialogReportTypes("print", { tournamentType: "SWISS", ratedFide: false });
  const sel = (entries: [ReportType, number[]][]) => new Map<ReportType, readonly number[]>(entries);

  it("nothing selected: count 0, empty parameter", () => {
    expect(bulkReportCount(sel([]), offered)).toBe(0);
    expect(bulkReportsParam(sel([]), offered)).toBe("");
  });

  it("a round-specific type counts once per round, in the order of the rounds chosen", () => {
    const s = sel([["pairings", [3, 1, 2]]]);
    expect(bulkReportCount(s, offered)).toBe(3);
    expect(bulkReportsParam(s, offered)).toBe("pairings:3,pairings:1,pairings:2");
  });

  it("a round-specific type with no round chosen counts 0 and sends nothing", () => {
    const s = sel([["standings", []], ["crosstable", []]]);
    expect(bulkReportCount(s, offered)).toBe(1);
    expect(bulkReportsParam(s, offered)).toBe("crosstable");
  });

  it("a whole-tournament type ignores any rounds attached to it", () => {
    const s = sel([["crosstable", [1, 2, 3]]]);
    expect(bulkReportCount(s, offered)).toBe(1);
    expect(bulkReportsParam(s, offered)).toBe("crosstable");
  });

  it("keeps the selection order, not the catalogue order", () => {
    const s = sel([["statistics", []], ["starting-rank", []], ["results", [5]]]);
    expect(bulkReportsParam(s, offered)).toBe("statistics,starting-rank,results:5");
    expect(bulkReportCount(s, offered)).toBe(3);
  });

  it("a type the checklist does not list (norm list, not FIDE-rated) is neither counted nor sent", () => {
    const s = sel([["norm-list", []], ["crosstable", []]]);
    expect(bulkReportCount(s, offered)).toBe(1);
    expect(bulkReportsParam(s, offered)).toBe("crosstable");
  });

  it("switching to Excel drops the print-only selections from the request", () => {
    const excel = bulkDialogReportTypes("excel", { tournamentType: "SWISS", ratedFide: false });
    const s = sel([["name-cards", []], ["game-protocols", [1]], ["standings", [1]]]);
    expect(bulkReportsParam(s, excel)).toBe("standings:1");
    expect(bulkReportCount(s, excel)).toBe(1);
  });

  it("match protocols of a team tournament, two rounds", () => {
    const team = bulkDialogReportTypes("print", { tournamentType: "RR_TEAM", ratedFide: false });
    const s = sel([["match-protocols", [1, 2]]]);
    expect(bulkReportsParam(s, team)).toBe("match-protocols:1,match-protocols:2");
  });

  it("the same round chosen twice is sent twice (the dialog does not deduplicate)", () => {
    const s = sel([["results", [2, 2]]]);
    expect(bulkReportCount(s, offered)).toBe(2);
    expect(bulkReportsParam(s, offered)).toBe("results:2,results:2");
  });
});
