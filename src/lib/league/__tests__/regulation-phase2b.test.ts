import { describe, expect, it } from "vitest";
import { matchingRegulationPreset, REGULATION_PRESET_IDS, REGULATION_PRESETS, regulationTiebreakConfig } from "../regulation-presets";
import { leagueTableNotes, rowHasDeduction } from "../table-notes";
import { tournamentFormSchema, tournamentDefaults } from "@/lib/validations/tournament";
import { teamTiebreakRegistry } from "@/lib/tiebreak/team-registry";

describe("regulation presets (Phase 2b)", () => {
  it("every preset names tiebreaks of the team registry, valid settings, and a matching preset reads back", () => {
    for (const id of REGULATION_PRESET_IDS) {
      const preset = REGULATION_PRESETS[id];
      for (const tb of preset.tiebreaks) expect(teamTiebreakRegistry[tb.type], `${id} ${tb.type}`).toBeDefined();
      expect(regulationTiebreakConfig(id).map((t) => t.priority)).toEqual(preset.tiebreaks.map((_, i) => i + 1));
      const form = { ...tournamentDefaults, name: "Liga", type: "RR_TEAM" as const, boardCount: 8, matchPointsForBye: 0, ...preset.settings };
      const parsed = tournamentFormSchema.safeParse(form);
      expect(parsed.success, `${id}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
      expect(matchingRegulationPreset(preset.settings)).toBe(id);
    }
  });

  it("only the presets checked against a regulation text say so (HESSEN and NRW are not)", () => {
    expect(REGULATION_PRESET_IDS.filter((id) => !REGULATION_PRESETS[id].verified)).toEqual(["HESSEN", "NRW"]);
  });
});

describe("league table notes", () => {
  const rows = [
    { teamId: "a", name: "A", penalty: { matchPoints: 2, boardPoints: 0 } },
    { teamId: "b", name: "B", forfeitDeduction: 1.5 },
    { teamId: "c", name: "C", withdrawn: true },
  ];
  const penalties = [
    { teamId: "a", matchPoints: 2, boardPoints: 0, reason: "no-show", decidedOn: "2026-10-01", fromRound: null },
    { teamId: "a", matchPoints: 0, boardPoints: 1, reason: "later", decidedOn: "2026-12-01", fromRound: 9 },
  ];

  it("a note per deduction in effect, per § 15 (6) deduction, and the withdrawn-last rule", () => {
    expect(leagueTableNotes(rows, penalties, { withdrawnLast: true, upToRound: 5 })).toEqual([
      { key: "penalty", params: { team: "A", matchPoints: "2", boardPoints: "0", reason: "no-show", date: "2026-10-01" } },
      { key: "forfeitDeduction", params: { team: "B", boardPoints: "1.5" } },
      { key: "withdrawnLast", params: {} },
    ]);
    expect(leagueTableNotes(rows, penalties).filter((n) => n.key === "penalty")).toHaveLength(2);
    expect(rows.map(rowHasDeduction)).toEqual([true, true, false]);
  });
});

describe("division regulation fields in the settings schema", () => {
  const base = { ...tournamentDefaults, name: "Liga", type: "RR_TEAM" as const, pairingsAccordingTo: "MATCH_POINTS_2_1_0" as const, boardCount: 8, matchPointsForBye: 0 };
  const ok = (v: object) => tournamentFormSchema.safeParse({ ...base, ...v }).success;

  it("match points in order; halves; a forfeit loss may cost; not under board-point scoring; not for an individual type", () => {
    expect(ok({ leagueMatchPointsWin: 3, leagueMatchPointsForfeitLoss: -1 })).toBe(true);
    expect(ok({ leagueMatchPointsWin: 1, leagueMatchPointsDraw: 1 })).toBe(false);
    expect(ok({ leagueMatchPointsLoss: 0, leagueMatchPointsForfeitLoss: 1 })).toBe(false);
    expect(ok({ leagueMatchPointsWin: 2.25 })).toBe(false);
    expect(ok({ pairingsAccordingTo: "GAME_POINTS_1_HALF_0", leagueMatchPointsWin: 3 })).toBe(false);
    expect(ok({ type: "SWISS", leagueWithdrawnLast: true })).toBe(false);
    expect(ok({ type: "SWISS", leagueWithdrawnLast: false, targetSize: null })).toBe(true);
    expect(ok({ targetSize: 1 })).toBe(false);
  });
});
