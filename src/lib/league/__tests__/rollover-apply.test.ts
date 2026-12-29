import { describe, expect, it, vi } from "vitest";
import { applySeasonRollover, RolloverStateChangedError } from "../rollover-apply";
import { planSeasonRollover, type RolloverDivisionInput } from "../rollover";

vi.mock("@/lib/slug", () => ({ deriveSlug: (slug: string, label: string) => `${slug}-${label}` }));
const logAudit = vi.fn();
vi.mock("@/lib/audit", () => ({ logAudit: (...a: unknown[]) => logAudit(...a), userActor: (id: string) => ({ kind: "USER", userId: id }) }));

function division(id: string, level: number, parent: string | null, teams: string[], up = 0, down = 0): RolloverDivisionInput {
  return {
    id,
    name: id.toUpperCase(),
    type: "RR_TEAM",
    status: "COMPLETED",
    leagueLevel: level,
    promotionSlots: up,
    relegationSlots: down,
    parentDivisionId: parent,
    teams: teams.map((t) => ({ id: t, name: `Team ${t}`, shortName: null, leagueClubId: `club-${t}`, clubTeamNumber: 1 })),
    standings: teams.map((t, i) => ({ teamId: t, rank: i + 1 })),
  };
}

const sourceRow = (id: string, teamCount: number) => ({
  id,
  status: "COMPLETED",
  publicSlug: `slug-${id}`,
  type: "RR_TEAM",
  rounds: 3,
  boardCount: 4,
  leagueLevel: 1,
  promotionSlots: 1,
  relegationSlots: 1,
  dateFrom: new Date("2026-09-01"),
  createdById: `owner-${id}`,
  collaborators: id === "ll" ? [{ userId: "helper", permission: "EDIT" }] : [],
  teams: Array.from({ length: teamCount }, (_, i) => ({ id: `${id}${i}` })),
  tiebreakConfigs: [{ tiebreakType: "TEAM_GAME_POINTS", priority: 1, parameters: null }],
  categoryConfigs: [],
  reportLayouts: [],
  roundSchedules: [{ roundNumber: 1, dateTime: new Date("2026-09-14") }],
  forbiddenPairs: [],
  prizeConfigs: [],
});

function fakeTx(rows: ReturnType<typeof sourceRow>[], nextSeason: { id: string } | null = null) {
  let n = 0;
  const tx = {
    $queryRaw: vi.fn(async () => [{ id: "s1" }]),
    event: {
      findUnique: vi.fn(async () => ({ description: "d", location: "Stuttgart", latitude: null, longitude: null, organizer: "SVW", website: null, email: null, createdById: "season-owner", kind: "LEAGUE_SEASON", nextSeason })),
      create: vi.fn(async () => ({ id: "s2" })),
    },
    tournament: {
      findMany: vi.fn(async () => rows),
      create: vi.fn(async () => ({ id: `new${++n}`, name: `New ${n}` })),
      update: vi.fn(async () => ({})),
    },
    team: { createMany: vi.fn(async () => ({ count: 0 })) },
    tournamentCollaborator: { createMany: vi.fn(async () => ({ count: 0 })) },
    tiebreakConfig: { createMany: vi.fn() },
    categoryConfig: { createMany: vi.fn() },
    reportLayout: { createMany: vi.fn() },
    roundSchedule: { createMany: vi.fn() },
    forbiddenPair: { createMany: vi.fn() },
    prizeConfig: { createMany: vi.fn() },
  };
  return tx;
}

const season = { id: "s1", kind: "LEAGUE_SEASON", hasNextSeason: false };

describe("applySeasonRollover", () => {
  const plan = planSeasonRollover({
    season,
    divisions: [division("ol", 1, null, ["a1", "a2", "a3"], 0, 1), division("ll", 2, "ol", ["b1", "b2", "b3"], 1, 0)],
  });

  it("creates the next season, its divisions under their parents, their settings and teams; no round schedule", async () => {
    const tx = fakeTx([sourceRow("ol", 3), sourceRow("ll", 3)]);
    const out = await applySeasonRollover(tx as never, {
      sourceEventId: "s1",
      plan,
      next: { name: "Liga 2027/28", seasonLabel: "2027/28", publicSlug: "liga-2027-28" },
      userId: "u1",
    });
    expect(out).toEqual({ eventId: "s2", divisions: { ol: "new1", ll: "new2" }, officialsCarried: 0, squadEntriesCarried: 0 });
    expect((tx.event.create.mock.calls[0] as unknown as [{ data: unknown }])[0].data).toMatchObject({
      name: "Liga 2027/28",
      kind: "LEAGUE_SEASON",
      seasonLabel: "2027/28",
      previousSeasonId: "s1",
      organizer: "SVW",
      // The season's and each division's owner, not the director who rolls over.
      createdById: "season-owner",
    });
    const created = tx.tournament.create.mock.calls.map((c) => (c as unknown as [{ data: Record<string, unknown> }])[0].data);
    expect(created[0]).toMatchObject({
      name: "OL",
      status: "SETUP",
      eventId: "s2",
      dateFrom: null,
      publicSlug: "slug-ol-2027/28",
      leagueLevel: 1,
      promotionSlots: 1,
      boardCount: 4,
      createdById: "owner-ol",
    });
    expect(created[1]).toMatchObject({ createdById: "owner-ll" });
    expect(tx.tournamentCollaborator.createMany).toHaveBeenCalledTimes(1);
    expect(tx.tournamentCollaborator.createMany).toHaveBeenCalledWith({
      data: [{ tournamentId: "new2", userId: "helper", permission: "EDIT" }],
    });
    // One audit entry on the source division and one on the new one, by the caller.
    expect(logAudit.mock.calls.map((c) => [(c[0] as { tournamentId: string }).tournamentId, (c[0] as { type: string }).type, (c[0] as { actor: unknown }).actor])).toEqual([
      ["ol", "TOURNAMENT_COPIED", { kind: "USER", userId: "u1" }],
      ["new1", "TOURNAMENT_CREATED", { kind: "USER", userId: "u1" }],
      ["ll", "TOURNAMENT_COPIED", { kind: "USER", userId: "u1" }],
      ["new2", "TOURNAMENT_CREATED", { kind: "USER", userId: "u1" }],
    ]);
    expect(tx.tournament.update).toHaveBeenCalledWith({ where: { id: "new2" }, data: { parentDivisionId: "new1" } });
    expect(tx.tiebreakConfig.createMany).toHaveBeenCalledTimes(2);
    expect(tx.roundSchedule.createMany).not.toHaveBeenCalled();
    const teamsOfOl = (tx.team.createMany.mock.calls[0] as unknown as [{ data: Record<string, unknown>[] }])[0].data;
    expect(teamsOfOl.map((t) => [t.name, t.leagueClubId, t.startingRank])).toEqual([
      ["Team a1", "club-a1", 1],
      ["Team a2", "club-a2", 2],
      ["Team b1", "club-b1", 3],
    ]);
  });

  it("carries the team officials to each team's copy in the next season (review m22); off: none", async () => {
    const officials = [
      { teamId: "a1", userId: "cap-a1", role: "CAPTAIN" },
      { teamId: "b1", userId: "cap-b1", role: "CAPTAIN" },
      { teamId: "b1", userId: "mail-b1", role: "MAIL_RECIPIENT" },
    ];
    const tx = {
      ...fakeTx([sourceRow("ol", 3), sourceRow("ll", 3)]),
      teamOfficial: { findMany: vi.fn(async () => officials), createMany: vi.fn(async (a: { data: unknown[] }) => ({ count: a.data.length })) },
    };
    const out = await applySeasonRollover(tx as never, {
      sourceEventId: "s1",
      plan,
      next: { name: "Liga 2027/28", seasonLabel: "2027/28", publicSlug: "liga-2027-28" },
      userId: "u1",
      carryOfficials: true,
    });
    expect(out.officialsCarried).toBe(3);
    const teams = tx.team.createMany.mock.calls.flatMap((c) => (c as unknown as [{ data: { id: string; name: string }[] }])[0].data);
    const copyOf = (name: string) => teams.find((t) => t.name === name)!.id;
    const granted = (tx.teamOfficial.createMany.mock.calls[0] as unknown as [{ data: { teamId: string; userId: string; role: string }[] }])[0].data;
    // b1 was promoted into OL: its officials follow it there.
    expect(granted).toEqual([
      { teamId: copyOf("Team a1"), userId: "cap-a1", role: "CAPTAIN", createdById: "u1" },
      { teamId: copyOf("Team b1"), userId: "cap-b1", role: "CAPTAIN", createdById: "u1" },
      { teamId: copyOf("Team b1"), userId: "mail-b1", role: "MAIL_RECIPIENT", createdById: "u1" },
    ]);
    expect(new Set(teams.map((t) => t.id)).size).toBe(teams.length);

    const off = { ...fakeTx([sourceRow("ol", 3), sourceRow("ll", 3)]), teamOfficial: { findMany: vi.fn(), createMany: vi.fn() } };
    const none = await applySeasonRollover(off as never, { sourceEventId: "s1", plan, next: { name: "x", seasonLabel: null, publicSlug: "x" }, userId: "u1", carryOfficials: false });
    expect(none.officialsCarried).toBe(0);
    expect(off.teamOfficial.findMany).not.toHaveBeenCalled();
  });

  it("refuses when the season was rolled over or a division changed meanwhile", async () => {
    const args = { sourceEventId: "s1", plan, next: { name: "x", seasonLabel: null, publicSlug: "x" }, userId: "u1" };
    await expect(applySeasonRollover(fakeTx([sourceRow("ol", 3), sourceRow("ll", 3)], { id: "s9" }) as never, args)).rejects.toBeInstanceOf(
      RolloverStateChangedError,
    );
    const reopened = { ...sourceRow("ll", 3), status: "IN_PROGRESS" };
    await expect(applySeasonRollover(fakeTx([sourceRow("ol", 3), reopened]) as never, args)).rejects.toBeInstanceOf(RolloverStateChangedError);
    await expect(applySeasonRollover(fakeTx([sourceRow("ol", 3), sourceRow("ll", 4)]) as never, args)).rejects.toBeInstanceOf(RolloverStateChangedError);
  });

  it("refuses when the play-off divisions changed under the Event lock (review finding 4)", async () => {
    const args = { sourceEventId: "s1", plan, next: { name: "x", seasonLabel: null, publicSlug: "x" }, userId: "u1" };
    // OL now names LL as its play-off division: the plan (none) would drop LL next season.
    const named = { ...sourceRow("ol", 3), parentDivisionId: null, playoffDivisionId: "ll" };
    const ll = { ...sourceRow("ll", 3), parentDivisionId: "ol" };
    const tx = fakeTx([named, ll]);
    await expect(applySeasonRollover(tx as never, args)).rejects.toBeInstanceOf(RolloverStateChangedError);
    expect(tx.event.create).not.toHaveBeenCalled();
  });

  it("never writes a plan with refusals", async () => {
    const refused = planSeasonRollover({ season: { ...season, kind: "STANDARD" }, divisions: [division("ol", 1, null, ["a"])] });
    const tx = fakeTx([sourceRow("ol", 1)]);
    await expect(
      applySeasonRollover(tx as never, { sourceEventId: "s1", plan: refused, next: { name: "x", seasonLabel: null, publicSlug: "x" }, userId: "u" }),
    ).rejects.toBeInstanceOf(RolloverStateChangedError);
    expect(tx.event.create).not.toHaveBeenCalled();
  });
});
