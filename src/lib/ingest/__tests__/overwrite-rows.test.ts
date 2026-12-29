/**
 * The rows an SWT overwrite writes for the file's rounds and rosters
 * (`overwrite-rows.ts`), without a database: every player and team the file
 * references must resolve to a row, or the build throws
 * `SwtOverwriteMappingError` naming round, board and pairing number — the
 * transaction then writes nothing (all or nothing; a game is never dropped
 * or turned into a bye).
 */
import { describe, expect, it } from "vitest";
import { individualRoundRows, SwtOverwriteMappingError, teamRosterRows, teamRoundRows } from "../overwrite-rows";
import { buildIndividual, buildTeam, parseIncoming, sp } from "./swt-spec";

const players = [sp("Anders"), sp("Berger"), sp("Conrad"), sp("Decker"), sp("Engel")];
const individual = parseIncoming(
  buildIndividual({
    players,
    planned: 2,
    rounds: [
      { games: [{ w: "Anders", b: "Berger", r: "1-0" }, { w: "Conrad", b: "Decker", r: "½" }], byes: [{ p: "Engel", kind: "full" }] },
      { games: [{ w: "Berger", b: "Engel", r: "0-1" }, { w: "Decker", b: "Anders", r: "open" }], byes: [{ p: "Conrad", kind: "half" }] },
    ],
  }),
);
if (individual.kind !== "individual") throw new Error("individual file expected");
const ids = (pns: number[]) => new Map(pns.map((pn) => [pn, `p${pn}`]));
const all = ids([1, 2, 3, 4, 5]);
const without = (pn: number) => ids([1, 2, 3, 4, 5].filter((x) => x !== pn));

function thrown(fn: () => unknown): SwtOverwriteMappingError {
  try {
    fn();
  } catch (e) {
    if (e instanceof SwtOverwriteMappingError) return e;
    throw e;
  }
  throw new Error("did not throw");
}

describe("individualRoundRows", () => {
  it("every game with both players, and a real bye as a row without black", () => {
    const rows = individualRoundRows(individual.input.rounds, all);
    expect(rows.map((r) => r.roundNumber)).toEqual([1, 2]);
    expect(rows[0].pairings).toEqual([
      { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN", isManual: false },
      { boardNumber: 2, whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW", isManual: false },
      { boardNumber: 3, whitePlayerId: "p5", blackPlayerId: null, result: "BYE", isManual: false },
    ]);
    expect(rows[1].pairings.find((p) => p.whitePlayerId === "p3")).toMatchObject({ blackPlayerId: null, result: "HALF_POINT_BYE" });
  });

  it("an unmapped white player throws, naming round, board and pairing number", () => {
    const e = thrown(() => individualRoundRows(individual.input.rounds, without(4)));
    // Decker (no. 4) is black in round 1 and white in round 2: round 1 throws first.
    expect(e.message).toMatch(/round 1, board 2/);
    expect(e.message).toMatch(/pairing number 4/);
    const w = thrown(() => individualRoundRows([individual.input.rounds[1]], without(4)));
    expect(w.message).toMatch(/round 2, board 2/);
    expect(w.message).toMatch(/white/);
    expect(w.where).toMatchObject({ round: 2, board: 2, pairingNumber: 4 });
  });

  it("an unmapped black player throws (never a bye instead of the game)", () => {
    const e = thrown(() => individualRoundRows(individual.input.rounds, without(2)));
    expect(e.message).toMatch(/round 1, board 1/);
    expect(e.message).toMatch(/black/);
    expect(e.where).toMatchObject({ round: 1, board: 1, pairingNumber: 2 });
  });

  it("an unmapped bye player throws too", () => {
    expect(thrown(() => individualRoundRows(individual.input.rounds, without(5))).where).toMatchObject({ round: 1, board: 3, pairingNumber: 5 });
  });
});

const T = (name: string, keys: string[]) => ({ key: name, name, members: keys.map((k) => sp(k, { fideId: `9${k.length}${k.charCodeAt(0)}` })) });
const team = parseIncoming(
  buildTeam({
    teams: [T("Rot", ["Ra", "Rbb"]), T("Blau", ["Ba", "Bbb"]), T("Gelb", ["Ga", "Gbb"])],
    boards: 2,
    planned: 2,
    rounds: [{ matches: [{ home: "Rot", away: "Blau", boards: [{ h: "Ra", a: "Ba", r: "1-0" }, { h: "Rbb", a: "Bbb", r: "½" }] }, { home: "Gelb", away: null }] }],
  }),
);
if (team.kind !== "team") throw new Error("team file expected");
const teamPlayers = ids(team.input.players.map((p) => p.pairingNumber));
const teamIds = new Map(team.input.teams.map((t) => [t.startingRank, `t${t.startingRank}`]));
const settings = { boardCount: 2, pointsForBye: 1 };

describe("teamRosterRows / teamRoundRows", () => {
  it("rosters, matches, boards and the team bye resolve", () => {
    const rosters = teamRosterRows(team.input.teams, teamPlayers, teamIds);
    expect(rosters.map((r) => [r.teamId, r.playerIds.length])).toEqual([
      ["t1", 2],
      ["t2", 2],
      ["t3", 2],
    ]);
    const memberIds = new Map(team.input.teams.map((t, i) => [t.startingRank, new Set(rosters[i].playerIds)]));
    const rows = teamRoundRows(team.input.rounds, teamPlayers, teamIds, memberIds, settings);
    expect(rows[0].matches.map((m) => [m.homeTeamId, m.awayTeamId, m.boards.length])).toEqual([
      ["t1", "t2", 2],
      ["t3", null, expect.any(Number)],
    ]);
    expect(rows[0].matches[1]).toMatchObject({ homeScore: 2, awayScore: 0 });
  });

  it("an unmapped team member on a board throws, naming round, match, board and pairing number", () => {
    const pn = team.input.rounds[0].matches[0].boards[1].blackPairingNumber!;
    const players = new Map([...teamPlayers].filter(([k]) => k !== pn));
    const memberIds = new Map(team.input.teams.map((t) => [t.startingRank, new Set<string>()]));
    const e = thrown(() => teamRoundRows(team.input.rounds, players, teamIds, memberIds, settings));
    expect(e.message).toMatch(new RegExp(`round 1, match 1, board 2: pairing number ${pn}`));
    expect(e.where).toMatchObject({ round: 1, match: 1, board: 2, pairingNumber: pn });
  });

  it("an unmapped roster member throws, naming the team and pairing number", () => {
    const pn = team.input.teams[1].members[0];
    const players = new Map([...teamPlayers].filter(([k]) => k !== pn));
    const e = thrown(() => teamRosterRows(team.input.teams, players, teamIds));
    expect(e.message).toMatch(new RegExp(`pairing number ${pn}`));
    expect(e.where).toMatchObject({ teamRank: 2, pairingNumber: pn });
  });

  it("an unmapped team throws, naming round and match", () => {
    const memberIds = new Map(team.input.teams.map((t) => [t.startingRank, new Set<string>()]));
    const noBlau = new Map([...teamIds].filter(([rank]) => rank !== 2));
    const e = thrown(() => teamRoundRows(team.input.rounds, teamPlayers, noBlau, memberIds, settings));
    expect(e.message).toMatch(/round 1, match 1/);
    expect(e.where).toMatchObject({ round: 1, match: 1, teamRank: 2 });
    expect(thrown(() => teamRosterRows(team.input.teams, teamPlayers, noBlau)).where).toMatchObject({ teamRank: 2 });
  });
});
