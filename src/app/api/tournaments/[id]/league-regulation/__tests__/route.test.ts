/**
 * POST /api/tournaments/[id]/league-regulation (team leagues, Phase 2b): a
 * regulation preset sets the scoring, the options and the tiebreak order in
 * one transaction, both changes audited. Review finding 15: rounds with
 * results and a bye reset are explained blocks the director accepts; the
 * settings PUT's rules hold; the public slug's pages are revalidated.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn(), requireConfigPermission: vi.fn(async () => null) }));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/rounds/lock", () => ({ lockTournamentRow: vi.fn(async () => "RR_TEAM") }));
vi.mock("@/lib/db", () => {
  const db = {
    tournament: { findUnique: vi.fn(), update: vi.fn() },
    round: { count: vi.fn(async () => 0), aggregate: vi.fn(async () => ({ _count: { _all: 0 }, _max: { roundNumber: null } })) },
    tiebreakConfig: { findMany: vi.fn(async () => []), deleteMany: vi.fn(), createMany: vi.fn() },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  return { db };
});

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { revalidatePath } from "next/cache";
import { REGULATION_PRESETS, REGULATION_PRESET_IDS } from "@/lib/league/regulation-presets";
import { presetTouchesLockedFields } from "@/lib/league/regulation-apply";
import { POST } from "../route";

const post = (preset: string, acknowledge?: string[]) =>
  POST(
    new Request("http://localhost/x", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ preset, ...(acknowledge ? { acknowledge } : {}) }),
    }),
    { params: Promise.resolve({ id: "d1" }) },
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({ session: { user: { id: "u1", role: "ARBITER" } }, tournament: { id: "d1" }, permission: "OWNER" } as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue({ id: "d1", type: "RR_TEAM", boardCount: 8, matchPointsForBye: 2 } as never);
  vi.mocked(db.round.count).mockResolvedValue(0 as never);
  vi.mocked(db.tournament.update).mockImplementation((async (a: { data: object }) => ({ id: "d1", ...a.data })) as never);
});

describe("POST league-regulation", () => {
  it("SVW: 2-1-0, withdrawn last, § 15 (6) with the title, strike at 50 %, the home captain reports, the WTO lineup and list rules, BP → mini-table → Berlin count of the direct matches", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "d1", type: "RR_TEAM", boardCount: 8, matchPointsForBye: 2, leagueLineupRules: '{"rules":{"boardOrder":false},"minPlayers":6,"forfeitCap":null}',
    } as never);
    const res = await post("SVW");
    expect(res.status).toBe(200);
    const data = vi.mocked(db.tournament.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(data).toMatchObject({
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      leagueWithdrawnLast: true,
      leagueForfeitDeduction: true,
      leagueDeductionTitle: true,
      leagueStrikeWithdrawnPercent: 50,
      leagueOutcomeHalfBoards: false,
      leagueReportEntrySide: "HOME",
      leagueReportMode: "DIRECT",
      matchPointsForBye: 2,
      // The WTO list rules are the defaults: nothing to store.
      leagueSquadRules: null,
    });
    // The lineup values merge into the stored rules: the switches and the minimum stay.
    expect(JSON.parse(data.leagueLineupRules as string)).toEqual({
      rules: { boardOrder: false },
      minPlayers: 6,
      forfeitCap: 2,
      lockInAppearances: 3,
      guestsPerMatch: null,
      violations: "WARN",
      // League WTO port, phase 4: § 12 (4) Satz 2.
      weekendIsOneDay: true,
      postponeLastRound: true,
      postponePastNextRound: true,
    });
    expect(vi.mocked(db.tiebreakConfig.createMany).mock.calls[0]?.[0]?.data).toEqual([
      { tournamentId: "d1", tiebreakType: "TEAM_GAME_POINTS", priority: 1, parameters: undefined },
      { tournamentId: "d1", tiebreakType: "TEAM_DIRECT_ENCOUNTER", priority: 2, parameters: { miniTable: true } },
      { tournamentId: "d1", tiebreakType: "TEAM_BERLIN", priority: 3, parameters: undefined },
    ]);
    expect(vi.mocked(logAudit).mock.calls.map((c) => c[0]?.type)).toEqual(["TOURNAMENT_SETTINGS_UPDATED", "TIEBREAK_CONFIG_UPDATED"]);
  });

  it("Bundesliga: the half-the-boards outcome; a team knockout is refused; an unknown preset is a 400", async () => {
    expect((await post("BUNDESLIGA")).status).toBe(200);
    expect(vi.mocked(db.tournament.update).mock.calls[0][0].data).toMatchObject({ leagueOutcomeHalfBoards: true });
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({ id: "d1", type: "KNOCKOUT_TEAM", boardCount: 8 } as never);
    expect((await post("SVW")).status).toBe(400);
    expect((await post("BAYERN")).status).toBe(400);
  });

  it("rounds with results: an explained block; accepted, the preset applies and the override is audited", async () => {
    vi.mocked(db.round.count).mockResolvedValue(3 as never);
    const refused = await post("SVW");
    expect(refused.status).toBe(409);
    const body = await refused.json();
    expect(body.block).toMatchObject({ code: "REGULATION_PRESET_AFTER_RESULTS", overridable: true });
    expect(db.tournament.update).not.toHaveBeenCalled();
    expect(vi.mocked(db.round.count).mock.calls[0][0]).toEqual({ where: { tournamentId: "d1", status: { in: ["IN_PROGRESS", "COMPLETED"] } } });

    const accepted = await post("SVW", ["REGULATION_PRESET_AFTER_RESULTS"]);
    expect(accepted.status).toBe(200);
    expect(vi.mocked(logAudit).mock.calls.map((c) => c[0]?.type)).toEqual(["BLOCK_OVERRIDDEN", "TOURNAMENT_SETTINGS_UPDATED", "TIEBREAK_CONFIG_UPDATED"]);
    expect((vi.mocked(logAudit).mock.calls[0][0] as { meta?: unknown }).meta).toMatchObject({ block: "REGULATION_PRESET_AFTER_RESULTS", rounds: 3, regulationPreset: "SVW" });
  });

  it("a bye worth points the preset's scoring does not allow is reset to 0 only once the director accepted it", async () => {
    // Bundesliga's half-the-boards outcome (2 / 1 / 0) — a bye stored as 3 does not fit.
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ id: "d1", type: "RR_TEAM", boardCount: 8, matchPointsForBye: 3 } as never);
    const refused = await post("BUNDESLIGA");
    expect(refused.status).toBe(409);
    expect((await refused.json()).block).toMatchObject({ code: "REGULATION_PRESET_BYE_RESET" });
    expect(db.tournament.update).not.toHaveBeenCalled();
    const accepted = await post("BUNDESLIGA", ["REGULATION_PRESET_BYE_RESET"]);
    expect(accepted.status).toBe(200);
    expect(vi.mocked(db.tournament.update).mock.calls[0][0].data).toMatchObject({ matchPointsForBye: 0 });
  });

  it("the public slug's pages are revalidated along with the id's", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ id: "d1", type: "RR_TEAM", boardCount: 8, matchPointsForBye: 2, publicSlug: "oberliga" } as never);
    expect((await post("SVW")).status).toBe(200);
    const paths = vi.mocked(revalidatePath).mock.calls.map((c) => c[0]);
    expect(paths).toContain("/public/tournaments/d1");
    expect(paths).toContain("/public/tournaments/oberliga");
  });

  it("a test copy's visibility rule holds: a published test copy is refused", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "d1", type: "RR_TEAM", boardCount: 8, matchPointsForBye: 2, isTestCopy: true, visibility: "PUBLISHED",
    } as never);
    const res = await post("SVW");
    expect(res.status).toBe(409);
    expect((await res.json()).block).toMatchObject({ code: "TEST_COPY_NOT_PUBLIC" });
  });

  it.each(REGULATION_PRESET_IDS)("preset %s writes no field the settings PUT's locks guard", (id) => {
    expect(presetTouchesLockedFields(REGULATION_PRESETS[id].settings)).toEqual([]);
  });
});
