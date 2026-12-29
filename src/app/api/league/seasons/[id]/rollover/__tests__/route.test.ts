/**
 * POST /api/league/seasons/[id]/rollover (team leagues, Phase 2): the plan
 * (preview), the refusals (409 with the plan), the write (201).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({ requireEventAccess: vi.fn() }));
vi.mock("@/lib/league/rollover-load", () => ({ loadRolloverInput: vi.fn() }));
vi.mock("@/lib/league/rollover-apply", async () => {
  class RolloverStateChangedError extends Error {}
  return { applySeasonRollover: vi.fn(), RolloverStateChangedError };
});
vi.mock("@/lib/db", () => {
  const db = { event: { findUnique: vi.fn() }, $transaction: vi.fn() };
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn({}));
  return { db };
});

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireEventAccess } from "@/lib/auth-helpers";
import { loadRolloverInput } from "@/lib/league/rollover-load";
import { applySeasonRollover, RolloverStateChangedError } from "@/lib/league/rollover-apply";
import type { RolloverDivisionInput } from "@/lib/league/rollover";
import { POST } from "../route";

const params = { params: Promise.resolve({ id: "s1" }) };
const post = (body: unknown) =>
  POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), params);

function division(id: string, level: number, parent: string | null, status = "COMPLETED"): RolloverDivisionInput {
  const teams = [1, 2, 3].map((n) => ({ id: `${id}${n}`, name: `${id.toUpperCase()} ${n}`, shortName: null, leagueClubId: null, clubTeamNumber: null }));
  return {
    id,
    name: id.toUpperCase(),
    type: "RR_TEAM",
    status,
    leagueLevel: level,
    promotionSlots: 1,
    relegationSlots: 1,
    parentDivisionId: parent,
    teams,
    standings: teams.map((t, i) => ({ teamId: t.id, rank: i + 1 })),
  };
}

function loaded(divisions: RolloverDivisionInput[]) {
  return {
    season: { id: "s1", name: "Liga 2026/27", kind: "LEAGUE_SEASON", seasonLabel: "2026/27", nextSeasonId: null },
    input: { season: { id: "s1", kind: "LEAGUE_SEASON", hasNextSeason: false }, divisions },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireEventAccess).mockResolvedValue({ session: { user: { id: "u1" } }, event: { id: "s1", createdById: "u1" }, permission: "OWNER" } as never);
  vi.mocked(db.event.findUnique).mockResolvedValue(null as never);
  vi.mocked(db.$transaction).mockImplementation((async (fn: (tx: unknown) => unknown) => fn({})) as never);
});

describe("POST /api/league/seasons/[id]/rollover", () => {
  it("answers the guard's refusal", async () => {
    vi.mocked(requireEventAccess).mockResolvedValue({ error: NextResponse.json({ error: "forbidden" }, { status: 403 }) } as never);
    expect((await post({ name: "x", preview: true })).status).toBe(403);
  });

  it("preview: the plan, nothing written", async () => {
    vi.mocked(loadRolloverInput).mockResolvedValue(loaded([division("ol", 1, null), division("ll", 2, "ol")]) as never);
    const res = await post({ name: "Liga 2027/28", preview: true });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.plan.refusals).toEqual([]);
    // OL: its winner leaves upwards, its last goes down, LL's winner comes up.
    expect(body.plan.divisions.map((d: { sourceId: string; sizeAfter: number }) => [d.sourceId, d.sizeAfter])).toEqual([
      ["ol", 2],
      ["ll", 2],
    ]);
    expect(applySeasonRollover).not.toHaveBeenCalled();
  });

  it("a plan with refusals is not written (409 with the plan)", async () => {
    vi.mocked(loadRolloverInput).mockResolvedValue(loaded([division("ol", 1, null, "IN_PROGRESS")]) as never);
    const res = await post({ name: "Liga 2027/28" });
    expect(res.status).toBe(409);
    expect((await res.json()).plan.refusals[0].code).toBe("DIVISION_NOT_FINISHED");
    expect(applySeasonRollover).not.toHaveBeenCalled();
  });

  it("writes the next season (201); a taken slug: 409; a season changed meanwhile: 409", async () => {
    vi.mocked(loadRolloverInput).mockResolvedValue(loaded([division("ol", 1, null), division("ll", 2, "ol")]) as never);
    vi.mocked(applySeasonRollover).mockResolvedValue({ eventId: "s2", divisions: { ol: "n1", ll: "n2" } } as never);
    const res = await post({ name: "Liga 2027/28", seasonLabel: "2027/28", publicSlug: "liga-2027-28" });
    expect(res.status).toBe(201);
    expect((await res.json()).eventId).toBe("s2");
    expect(vi.mocked(applySeasonRollover).mock.calls[0][1]).toMatchObject({
      sourceEventId: "s1",
      next: { name: "Liga 2027/28", seasonLabel: "2027/28", publicSlug: "liga-2027-28" },
      userId: "u1",
    });

    vi.mocked(db.event.findUnique).mockResolvedValueOnce({ id: "other" } as never);
    expect((await post({ name: "Liga 2027/28", publicSlug: "liga-2027-28" })).status).toBe(409);

    vi.mocked(applySeasonRollover).mockRejectedValueOnce(new RolloverStateChangedError("changed"));
    const changed = await post({ name: "Liga 2027/28" });
    expect(changed.status).toBe(409);
    expect((await changed.json()).error).toBe("leagueApi.rolloverStateChanged");
  });

  it("passes the relegation targets and the waived promotions to the loader", async () => {
    vi.mocked(loadRolloverInput).mockResolvedValue(loaded([division("ol", 1, null)]) as never);
    await post({ name: "x", preview: true, relegationTargets: { a: "b" }, declinedPromotions: ["ol1"] });
    expect(loadRolloverInput).toHaveBeenCalledWith("s1", { relegationTargets: { a: "b" }, declinedPromotions: ["ol1"] });
  });

  it("a double submit: the second request finds the next season and gets 409", async () => {
    vi.mocked(applySeasonRollover).mockResolvedValue({ eventId: "s2", divisions: {} } as never);
    vi.mocked(loadRolloverInput)
      .mockResolvedValueOnce(loaded([division("ol", 1, null)]) as never)
      .mockResolvedValueOnce({
        ...loaded([division("ol", 1, null)]),
        input: { season: { id: "s1", kind: "LEAGUE_SEASON", hasNextSeason: true }, divisions: [division("ol", 1, null)] },
      } as never);
    const [first, second] = await Promise.all([post({ name: "Liga 2027/28" }), post({ name: "Liga 2027/28" })]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    expect((await second.json()).plan.refusals.map((r: { code: string }) => r.code)).toEqual(["ALREADY_ROLLED_OVER"]);
    expect(applySeasonRollover).toHaveBeenCalledTimes(1);
  });

  it("both requests past the plan: the loser's unique violation on previousSeasonId is a 409, not a slug error", async () => {
    vi.mocked(loadRolloverInput).mockResolvedValue(loaded([division("ol", 1, null)]) as never);
    const unique = (modelName: string, fields: string[]) =>
      Object.assign(new Error("unique"), { code: "P2002", meta: { modelName, driverAdapterError: { cause: { constraint: { fields } } } } });
    vi.mocked(applySeasonRollover).mockRejectedValueOnce(unique("Event", ["previousSeasonId"]));
    const lost = await post({ name: "Liga 2027/28" });
    expect(lost.status).toBe(409);
    expect((await lost.json()).error).toBe("leagueApi.rolloverStateChanged");

    vi.mocked(applySeasonRollover).mockRejectedValueOnce(unique("Tournament", ["publicSlug"]));
    expect((await (await post({ name: "Liga 2027/28" })).json()).error).toBe("leagueApi.divisionSlugTaken");

    vi.mocked(applySeasonRollover).mockRejectedValueOnce(unique("Event", ["publicSlug"]));
    const slug = await post({ name: "Liga 2027/28" });
    expect(slug.status).toBe(409);
    expect((await slug.json()).details).toEqual({ field: "publicSlug" });
  });

  it("an unknown season: 404", async () => {
    vi.mocked(loadRolloverInput).mockResolvedValue(null as never);
    expect((await post({ name: "x", preview: true })).status).toBe(404);
  });
});
