/**
 * Arbiter view of the player and team forms: entering players (single, bulk,
 * late entry), quick edits, moves, seeding, teams and their rosters.
 */
import { describe, expect, it } from "vitest";
import {
  bulkPlayersSchema,
  isValidBirthDateInput,
  movePlayersSchema,
  normalizeBirthDate,
  playerCreateSchema,
  playerDefaults,
  playerFormSchema,
  playerPatchSchema,
  remarkData,
  resortBodySchema,
  seedingSchema,
  PLAYER_REMARK_MAX_LENGTH,
} from "../player";
import {
  memberAssignmentSchema,
  teamCreateSchema,
  teamDefaults,
  teamFormSchema,
  teamPatchSchema,
  teamSortSchema,
} from "../team";
import { missedRoundsBodySchema, missedRoundsSchema } from "@/lib/late-entry/missed-rounds";

const thisYear = new Date().getFullYear();

function player(patch: Record<string, unknown>) {
  return playerFormSchema.safeParse({ name: "Müller, Hans", ...patch });
}
function playerOk(patch: Record<string, unknown>): boolean {
  return player(patch).success;
}

describe("player name", () => {
  it.each([[""], [" "], ["   "], ["\t"]])("refuses the blank name %j", (name) => {
    expect(playerFormSchema.safeParse({ name }).success).toBe(false);
  });

  it("trims the name the arbiter typed with stray blanks", () => {
    const r = playerFormSchema.safeParse({ name: "  Carlsen, Magnus " });
    expect(r.success && r.data.name).toBe("Carlsen, Magnus");
  });

  it.each([
    ["Größer, Jürgen"],
    ["Ørsted, Søren"],
    ["Иванов, Иван"],
    ["محمد، علي"],
    ["李, 明"],
    ["O'Neill-Smith, Mary-Ann"],
  ])("keeps %s unchanged", (name) => {
    const r = playerFormSchema.safeParse({ name });
    expect(r.success && r.data.name).toBe(name);
  });

  it("the defaults alone are not a player (name is required)", () => {
    expect(playerFormSchema.safeParse(playerDefaults).success).toBe(false);
    expect(playerFormSchema.safeParse({ ...playerDefaults, name: "A" }).success).toBe(true);
  });
});

describe("ratings", () => {
  it.each([
    [0, true], // unrated
    [800, true],
    [2882, true],
    [-1, false],
    [1500.5, false],
    [Number.NaN, false],
  ])("ratingNational = %s → valid %s", (ratingNational, valid) => {
    expect(playerOk({ ratingNational })).toBe(valid);
  });

  it.each([
    [0, true],
    [2850, true],
    [-100, false],
    [2000.1, false],
  ])("ratingInternational = %s → valid %s", (ratingInternational, valid) => {
    expect(playerOk({ ratingInternational })).toBe(valid);
  });

  it("an omitted rating becomes 0 (unrated)", () => {
    const r = player({});
    expect(r.success && [r.data.ratingNational, r.data.ratingInternational]).toEqual([0, 0]);
  });

  it.each([["1850"], [null]])("refuses the non-number rating %j", (ratingNational) => {
    expect(playerOk({ ratingNational })).toBe(false);
  });

  it.each([
    [25000, false],
    [4001, false],
    [4000, true],
    [2882, true],
  ])("rating %s → valid %s (upper bound 4000, decision D5/3)", (rating, valid) => {
    expect(playerOk({ ratingNational: rating })).toBe(valid);
    expect(playerOk({ ratingInternational: rating })).toBe(valid);
  });
});

describe("birth date (year or full date)", () => {
  it.each([
    ["1900", true],
    ["1899", false],
    [String(thisYear), true],
    [String(thisYear + 1), false],
    ["2012-02-29", true], // leap day
    ["2013-02-29", false],
    ["2000-02-29", true], // divisible by 400
    ["1900-02-29", false], // divisible by 100, not 400
    ["1990-04-30", true],
    ["1990-04-31", false],
    ["1990-00-10", false],
    ["1990-01-00", false],
    ["1990-1-5", false],
    ["05.03.1990", false],
    ["90", false],
    [" 1990", false],
    ["1990 ", false],
    ["1990-03-05T00:00:00Z", false],
  ])("isValidBirthDateInput(%j) = %s", (value, valid) => {
    expect(isValidBirthDateInput(value)).toBe(valid);
  });

  it("normalizes a year to 1 January of that year (UTC)", () => {
    expect(normalizeBirthDate("1966")?.toISOString()).toBe("1966-01-01T00:00:00.000Z");
  });

  it("normalizes a full date to that day (UTC midnight, no time-zone shift)", () => {
    expect(normalizeBirthDate("2008-12-31")?.toISOString()).toBe("2008-12-31T00:00:00.000Z");
  });

  it.each([[""], [undefined], [null]])("normalizes %j to null (no birth date)", (value) => {
    expect(normalizeBirthDate(value)).toBeNull();
  });

  it("the form accepts an empty birth date (cleared field)", () => {
    expect(playerOk({ birthDate: "" })).toBe(true);
  });
});

describe("other player fields", () => {
  it.each([
    [0, true],
    [0.5, true],
    [3, true],
    [-0.5, false],
  ])("pointsAdd = %s → valid %s", (pointsAdd, valid) => {
    expect(playerOk({ pointsAdd })).toBe(valid);
  });

  it.each([
    ["", true],
    ["spieler@verein.de", true],
    ["spieler(at)verein.de", false],
  ])("email %j → valid %s", (email, valid) => {
    expect(playerOk({ email })).toBe(valid);
  });

  it.each([[12345, true], [1.5, false]])("clubNumber %s → valid %s", (clubNumber, valid) => {
    expect(playerOk({ clubNumber })).toBe(valid);
  });

  it("remarks are trimmed and capped at the documented maximum", () => {
    const r = player({ publicRemark: "  spielt nur Runde 1-5  " });
    expect(r.success && r.data.publicRemark).toBe("spielt nur Runde 1-5");
    expect(playerOk({ staffRemark: "x".repeat(PLAYER_REMARK_MAX_LENGTH) })).toBe(true);
    expect(playerOk({ staffRemark: "x".repeat(PLAYER_REMARK_MAX_LENGTH + 1) })).toBe(false);
  });

  it("a remark of blanks that trims to the cap still fits (trim before max)", () => {
    expect(playerOk({ publicRemark: `  ${"x".repeat(PLAYER_REMARK_MAX_LENGTH)}  ` })).toBe(true);
  });

  it("remarkData stores an emptied remark as NULL and leaves an omitted one untouched", () => {
    expect(remarkData({ publicRemark: "", staffRemark: undefined })).toEqual({ publicRemark: null });
    expect(remarkData({ staffRemark: "VIP" })).toEqual({ staffRemark: "VIP" });
    expect(remarkData({})).toEqual({});
  });

  it("an emptied remark of blanks, after the schema's trim, is stored as NULL", () => {
    const r = player({ staffRemark: "    " });
    expect(r.success && remarkData(r.data)).toEqual({ staffRemark: null });
  });

  it("refreezeAtStart is a boolean directive only", () => {
    expect(playerOk({ refreezeAtStart: true })).toBe(true);
    expect(playerOk({ refreezeAtStart: "yes" })).toBe(false);
  });
});

describe("late entry: missed rounds", () => {
  it.each([
    [{ roundNumber: 1, result: "ZERO_POINT_BYE" }, true],
    [{ roundNumber: 3, result: "HALF_POINT_BYE" }, true],
    [{ roundNumber: 2, result: "BYE" }, true],
    [{ roundNumber: 0, result: "BYE" }, false],
    [{ roundNumber: 1.5, result: "BYE" }, false],
    [{ roundNumber: 1, result: "WHITE_WIN" }, false],
    [{ roundNumber: 1, result: "WHITE_WIN_FORFEIT" }, false],
    [{ roundNumber: 1, result: null }, false], // only an edit removes a bye
  ])("at creation %j → valid %s", (row, valid) => {
    expect(playerCreateSchema.safeParse({ name: "Spät, Kommer", missedRounds: [row] }).success).toBe(valid);
  });

  it("at most 200 missed rounds", () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ roundNumber: i + 1, result: "BYE" }));
    expect(missedRoundsSchema.safeParse(rows(200)).success).toBe(true);
    expect(missedRoundsSchema.safeParse(rows(201)).success).toBe(false);
  });

  it("an edit may remove a bye with result null, but needs at least one row", () => {
    expect(
      missedRoundsBodySchema.safeParse({ missedRounds: [{ roundNumber: 2, result: null }] }).success,
    ).toBe(true);
    expect(missedRoundsBodySchema.safeParse({ missedRounds: [] }).success).toBe(false);
  });

  it("the FIDE break-glass flag must be a real boolean", () => {
    expect(playerCreateSchema.safeParse({ name: "A", breakGlass: "true" }).success).toBe(false);
  });
});

describe("bulk player import", () => {
  it("refuses an empty list", () => {
    expect(bulkPlayersSchema.safeParse({ players: [] }).success).toBe(false);
  });

  it("refuses the whole batch when one row has a blank name, pointing at that row", () => {
    const r = bulkPlayersSchema.safeParse({ players: [{ name: "A" }, { name: "  " }, { name: "C" }] });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].path.slice(0, 3)).toEqual(["players", 1, "name"]);
  });

  it("accepts 500 players (the in-tournament bound)", () => {
    const players = Array.from({ length: 500 }, (_, i) => ({ name: `Spieler ${i + 1}` }));
    const r = bulkPlayersSchema.safeParse({ players });
    expect(r.success && r.data.players.length).toBe(500);
  });

  it("identical names are not refused (two players may share a name)", () => {
    expect(bulkPlayersSchema.safeParse({ players: [{ name: "Meier" }, { name: "Meier" }] }).success).toBe(true);
  });
});

describe("quick edit (PATCH)", () => {
  it.each([
    [{ active: false }, true],
    [{ group: null }, true], // unassign the WAM group
    [{ subgroupId: null }, true],
    [{ group: "A" }, true],
    [{ active: "false" }, false],
    [{ active: 0 }, false],
  ])("%j → valid %s", (body, valid) => {
    expect(playerPatchSchema.safeParse(body).success).toBe(valid);
  });
});

describe("moving players to another tournament of the event", () => {
  it.each([
    [{ destinationTournamentId: "t2", playerIds: ["p1"] }, true],
    [{ destinationTournamentId: "", playerIds: ["p1"] }, false],
    [{ destinationTournamentId: "t2", playerIds: [] }, false],
    [{ destinationTournamentId: "t2", playerIds: [""] }, false],
    [{ destinationTournamentId: "t2", playerIds: ["p1"], group: "   " }, false],
    [{ destinationTournamentId: "t2", playerIds: ["p1"], group: "x".repeat(101) }, false],
    [{ destinationTournamentId: "t2", playerIds: ["p1"], group: "x".repeat(100) }, true],
  ])("%j → valid %s", (body, valid) => {
    expect(movePlayersSchema.safeParse(body).success).toBe(valid);
  });

  it("trims the WAM group name", () => {
    const r = movePlayersSchema.safeParse({ destinationTournamentId: "t", playerIds: ["p"], group: " B " });
    expect(r.success && r.data.group).toBe("B");
  });
});

describe("seeding and re-sorting", () => {
  it("a knockout seeding needs at least two players", () => {
    expect(seedingSchema.safeParse({ playerIds: ["p1"] }).success).toBe(false);
    expect(seedingSchema.safeParse({ playerIds: ["p1", "p2"] }).success).toBe(true);
  });

  it("an unknown re-sort mode falls back to RATING (lenient by contract)", () => {
    const r = resortBodySchema.safeParse({ mode: "ALPHABETICAL" });
    expect(r.success && r.data.mode).toBeUndefined();
  });

  it("an unknown rating criterion is refused (strict: never sort by the wrong rating)", () => {
    expect(resortBodySchema.safeParse({ sortingDisplay: "DWZ" }).success).toBe(false);
  });

  it("an empty body re-sorts by rating", () => {
    expect(resortBodySchema.safeParse({}).success).toBe(true);
  });
});

describe("teams", () => {
  it.each([
    ["", false],
    ["   ", false],
    ["SK Ödenwaldstetten 1", true],
    ["x".repeat(200), true],
    ["x".repeat(201), false],
  ])("team name %j → valid %s", (name, valid) => {
    expect(teamFormSchema.safeParse({ name }).success).toBe(valid);
  });

  it("trims the team name", () => {
    const r = teamFormSchema.safeParse({ name: " SC Ulm " });
    expect(r.success && r.data.name).toBe("SC Ulm");
  });

  it("short name up to 50 characters", () => {
    expect(teamFormSchema.safeParse({ name: "T", shortName: "x".repeat(50) }).success).toBe(true);
    expect(teamFormSchema.safeParse({ name: "T", shortName: "x".repeat(51) }).success).toBe(false);
  });

  it("the defaults alone are not a team", () => {
    expect(teamFormSchema.safeParse(teamDefaults).success).toBe(false);
  });

  it("a late Swiss team may carry missed rounds", () => {
    expect(
      teamCreateSchema.safeParse({ name: "T", missedRounds: [{ roundNumber: 1, result: "BYE" }] }).success,
    ).toBe(true);
  });

  it.each([
    [{ active: false }, true],
    [{}, true],
    [{ name: "" }, false],
    [{ name: "  " }, false],
    [{ active: "no" }, false],
  ])("team PATCH %j → valid %s", (body, valid) => {
    expect(teamPatchSchema.safeParse(body).success).toBe(valid);
  });

  it.each([
    [[{ playerId: "p", boardNumber: 1 }], true],
    [[{ playerId: "p", boardNumber: 0 }], false],
    [[{ playerId: "p", boardNumber: 1.5 }], false],
    [[{ playerId: "", boardNumber: 1 }], false],
    [[], true], // an emptied roster
  ])("roster %j → valid %s", (members, valid) => {
    expect(memberAssignmentSchema.safeParse({ members }).success).toBe(valid);
  });

  it.each([
    ["alphabetical", true],
    ["rating_avg", true],
    ["manual", true],
    ["random", true],
    ["rating", false],
  ])("team sort mode %s → valid %s", (mode, valid) => {
    expect(teamSortSchema.safeParse({ mode }).success).toBe(valid);
  });
});
