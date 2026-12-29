import { describe, expect, it, vi } from "vitest";
import {
  checkDivisionParentInTx,
  checkDivisionParentUpdate,
  checkSeasonPlayoffs,
  divisionParentRefusal,
  lockDivisionSeasons,
  seasonPlayoffProblem,
  type SeasonDivisionRow,
} from "../division-settings";

const season = [
  { id: "ol", type: "RR_TEAM", parentDivisionId: null },
  { id: "ll", type: "RR_TEAM", parentDivisionId: "ol" },
  { id: "bl", type: "RR_TEAM", parentDivisionId: "ll" },
  { id: "open", type: "SWISS", parentDivisionId: null },
];
const client = () => ({ tournament: { findMany: vi.fn(async () => season) } }) as never;

describe("divisionParentRefusal", () => {
  it("accepts a division of the same season above", async () => {
    expect(await divisionParentRefusal(client(), { tournamentId: "bl", eventId: "s", parentDivisionId: "ol" })).toBeNull();
    expect(await divisionParentRefusal(client(), { tournamentId: "bl", eventId: "s", parentDivisionId: null })).toBeNull();
  });

  it("refuses itself, another season, an individual tournament, a division below", async () => {
    expect(await divisionParentRefusal(client(), { tournamentId: "ll", eventId: "s", parentDivisionId: "ll" })).toBe("divisionParentSelf");
    expect(await divisionParentRefusal(client(), { tournamentId: "ll", eventId: null, parentDivisionId: "ol" })).toBe(
      "divisionParentNotInSeason",
    );
    expect(await divisionParentRefusal(client(), { tournamentId: "ll", eventId: "s", parentDivisionId: "elsewhere" })).toBe(
      "divisionParentNotInSeason",
    );
    expect(await divisionParentRefusal(client(), { tournamentId: "ll", eventId: "s", parentDivisionId: "open" })).toBe(
      "divisionParentNotInSeason",
    );
    expect(await divisionParentRefusal(client(), { tournamentId: "ol", eventId: "s", parentDivisionId: "bl" })).toBe("divisionParentCycle");
  });
});

describe("checkDivisionParentUpdate", () => {
  it("clears the stored parent of a tournament moved to another event when the body names none", async () => {
    const data: { eventId?: string | null; parentDivisionId?: string | null } = { eventId: "other" };
    expect(await checkDivisionParentUpdate(client(), { id: "ll", eventId: "s", parentDivisionId: "ol" }, data)).toBeNull();
    expect(data.parentDivisionId).toBeNull();
  });

  it("leaves an unnamed parent alone in the same event; checks a named one in the event after the update", async () => {
    const same: { eventId?: string | null; parentDivisionId?: string | null } = {};
    expect(await checkDivisionParentUpdate(client(), { id: "ll", eventId: "s", parentDivisionId: "ol" }, same)).toBeNull();
    expect(same).toEqual({});
    expect(
      await checkDivisionParentUpdate(client(), { id: "ll", eventId: "s", parentDivisionId: null }, { eventId: null, parentDivisionId: "ol" }),
    ).toBe("divisionParentNotInSeason");
  });
});

describe("checkDivisionParentInTx (review finding 12) and lockDivisionSeasons (Phase 2b review finding 16)", () => {
  const tx = () => {
    const calls: string[] = [];
    const t = {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        calls.push(`${strings.join("?").includes("Tournament") ? "lock tournaments" : "lock event"} ${JSON.stringify(values[0])}`);
        return [];
      }),
      tournament: {
        findMany: vi.fn(async (args: { select?: Record<string, unknown> }) =>
          args.select && "playoffDivisionId" in args.select ? season.map((d) => ({ ...row(d.id), ...d })) : season,
        ),
        updateMany: vi.fn(async (args: unknown) => {
          calls.push(`clear ${JSON.stringify(args)}`);
          return { count: 1 };
        }),
      },
    };
    return { t, calls };
  };

  it("lockDivisionSeasons: the seasons' Tournament rows in ascending id (this one included), then the Event rows — before the update", async () => {
    const { t, calls } = tx();
    t.tournament.findMany.mockResolvedValueOnce([{ id: "ll" }, { id: "ol" }, { id: "bl" }] as never);
    await lockDivisionSeasons(t as never, { id: "ll", eventId: "s" }, { eventId: "a-other" });
    expect(calls).toEqual([`lock tournaments ${JSON.stringify(["bl", "ll", "ol"])}`, 'lock event "a-other"', 'lock event "s"']);
  });

  it("lockDivisionSeasons: nothing about the division changes: no lock, no read", async () => {
    const { t, calls } = tx();
    await lockDivisionSeasons(t as never, { id: "ll", eventId: "s" }, {});
    expect(calls).toEqual([]);
    expect(t.tournament.findMany).not.toHaveBeenCalled();
  });

  it("checks the parent against the committed tree (no lock of its own: taken before the update)", async () => {
    const { t, calls } = tx();
    expect(await checkDivisionParentInTx(t as never, { id: "ol", eventId: "s", parentDivisionId: null }, { parentDivisionId: "bl" })).toBe(
      "divisionParentCycle",
    );
    expect(calls).toEqual([]);
  });

  it("a division moved out of its season: the divisions below (and those it was the play-off division of) lose their link", async () => {
    const { t, calls } = tx();
    expect(await checkDivisionParentInTx(t as never, { id: "ll", eventId: "s", parentDivisionId: "ol" }, { eventId: "a-other" })).toBeNull();
    expect(calls).toEqual([
      `clear ${JSON.stringify({ where: { parentDivisionId: "ll" }, data: { parentDivisionId: null } })}`,
      `clear ${JSON.stringify({ where: { playoffDivisionId: "ll" }, data: { playoffDivisionId: null } })}`,
    ]);
  });

  it("nothing about the division changes: no read", async () => {
    const { t, calls } = tx();
    expect(await checkDivisionParentInTx(t as never, { id: "ll", eventId: "s", parentDivisionId: "ol" }, {})).toBeNull();
    expect(calls).toEqual([]);
    expect(t.tournament.findMany).not.toHaveBeenCalled();
  });
});

function row(id: string, over: Partial<SeasonDivisionRow> = {}): SeasonDivisionRow {
  return {
    id,
    type: "RR_TEAM",
    parentDivisionId: null,
    playoffDivisionId: null,
    leagueLevel: null,
    relegationSlots: null,
    targetSize: null,
    promotionPlayoff: false,
    relegationPlayoff: false,
    ...over,
  };
}

describe("seasonPlayoffProblem (Phase 2b review finding 4: a play-off division stands outside the division tree)", () => {
  const base = [
    row("ol", { leagueLevel: 1, relegationSlots: 2, relegationPlayoff: true, playoffDivisionId: "po" }),
    row("ll", { leagueLevel: 2, parentDivisionId: "ol" }),
    row("po", { promotionPlayoff: false }),
  ];

  it("a small play-off table (its promotion places name its winners) is fine", () => {
    expect(seasonPlayoffProblem(base.map((d) => (d.id === "po" ? { ...d, promotionSlots: 1 } : d)), "ol")).toBeNull();
    expect(seasonPlayoffProblem(base, "po")).toBeNull();
  });

  it("a regular division named as play-off division is refused: the parent, a child, one with a level, relegation places or its own play-off", () => {
    const named = (target: string, rows = base) => rows.map((d) => (d.id === "ol" ? { ...d, playoffDivisionId: target } : d));
    expect(seasonPlayoffProblem(named("ll"), "ol")).toBe("divisionPlayoffIsDivision");
    const parentNamed = [row("a", { parentDivisionId: "b", playoffDivisionId: "b" }), row("b")];
    expect(seasonPlayoffProblem(parentNamed, "a")).toBe("divisionPlayoffIsDivision");
    expect(seasonPlayoffProblem(named("po", [...base.filter((d) => d.id !== "po"), row("po", { relegationSlots: 1 })]), "ol")).toBe(
      "divisionPlayoffIsDivision",
    );
    // A ↔ B: each names the other — both refused.
    const loop = [row("a", { playoffDivisionId: "b" }), row("b", { playoffDivisionId: "a" })];
    expect(seasonPlayoffProblem(loop, "a")).toBe("divisionPlayoffIsDivision");
    expect(seasonPlayoffProblem(loop, "b")).toBe("divisionPlayoffIsDivision");
  });

  it("the play-off division itself cannot become a division, and no division can sit below it", () => {
    const poLevel = base.map((d) => (d.id === "po" ? { ...d, leagueLevel: 3 } : d));
    expect(seasonPlayoffProblem(poLevel, "po")).toBe("divisionIsPlayoff");
    const below = [...base, row("kl", { parentDivisionId: "po" })];
    expect(seasonPlayoffProblem(below, "kl")).toBe("divisionParentIsPlayoff");
  });

  it("itself, another season or an individual tournament", () => {
    expect(seasonPlayoffProblem([row("a", { playoffDivisionId: "a" })], "a")).toBe("divisionPlayoffSelf");
    expect(seasonPlayoffProblem([row("a", { playoffDivisionId: "x" })], "a")).toBe("divisionPlayoffNotInSeason");
    expect(seasonPlayoffProblem([row("a", { playoffDivisionId: "s" }), row("s", { type: "SWISS" })], "a")).toBe("divisionPlayoffNotInSeason");
  });
});

describe("checkSeasonPlayoffs (the POST and the PUT's pre-check: the season as the write leaves it)", () => {
  const rows = [row("ol", { leagueLevel: 1 }), row("ll", { leagueLevel: 2, parentDivisionId: "ol" }), row("po")];
  const client = () => ({ tournament: { findMany: vi.fn(async () => rows) } }) as never;

  it("a new tournament naming a regular division as its play-off division is refused; a plain one is fine", async () => {
    expect(await checkSeasonPlayoffs(client(), null, { eventId: "s", type: "RR_TEAM", playoffDivisionId: "ll" })).toBe(
      "divisionPlayoffIsDivision",
    );
    expect(await checkSeasonPlayoffs(client(), null, { eventId: "s", type: "RR_TEAM", playoffDivisionId: "po" })).toBeNull();
    expect(await checkSeasonPlayoffs(client(), null, { eventId: null, playoffDivisionId: "po" })).toBe("divisionPlayoffNotInSeason");
  });

  it("a PUT giving the named play-off division a level is refused", async () => {
    const named = [...rows.filter((d) => d.id !== "ol"), row("ol", { leagueLevel: 1, playoffDivisionId: "po" })];
    const c = { tournament: { findMany: vi.fn(async () => named) } } as never;
    expect(await checkSeasonPlayoffs(c, { ...row("po"), eventId: "s" }, { leagueLevel: 3 })).toBe("divisionIsPlayoff");
    expect(await checkSeasonPlayoffs(c, { ...row("po"), eventId: "s" }, {})).toBeNull();
  });
});
