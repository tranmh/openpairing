import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { loadOverwriteCurrent } from "../overwrite";
import {
  birthCompatible,
  carriesAttachedData,
  OWNED_PLAYER_FIELDS,
  planSwtOverwrite,
  similarNames,
  type OverwriteCurrent,
  type OverwriteIncoming,
  type OverwritePlan,
} from "../overwrite-plan";
import {
  buildIndividual,
  buildTeam,
  createdState,
  fakeOverwriteClient,
  parseIncoming,
  sp,
  type IndividualSpec,
  type PlayerDbExtra,
  type SpecPlayer,
  type TeamSpecFile,
} from "./swt-spec";

// ─── helpers

const A = sp("Anders", { fideId: "1001", birth: "1980" });
const B = sp("Berger", { fideId: "1002" });
const C = sp("Conrad", { dsbId: "D-3" });
const D = sp("Decker", { birth: "12.03.1990" });
const E = sp("Engel");
const F = sp("Fischer", { zps: "C0101", member: "17" });

const four = [A, B, C, D];

function file(spec: IndividualSpec): OverwriteIncoming {
  return parseIncoming(buildIndividual(spec));
}

function ok(plan: OverwritePlan) {
  if (!plan.ok) throw new Error(`refused: ${JSON.stringify(plan.refusals)}`);
  return plan;
}

function refusal(plan: OverwritePlan) {
  if (plan.ok) throw new Error("not refused");
  return plan.refusals[0];
}

/** The state a fresh import of `incoming` would store, ids `p<pairing number>`. */
const created = (incoming: OverwriteIncoming) => createdState(incoming);

/**
 * The state after applying `plan` (the sink's semantics): a fresh import
 * of the file whose matched players keep their ids; new ids for the added.
 */
function applied(incoming: OverwriteIncoming, plan: Extract<OverwritePlan, { ok: true }>): OverwriteCurrent {
  return createdState(
    incoming,
    (pn) => plan.write.playerMap.get(pn) ?? `new-${pn}`,
    (rank) => plan.write.teamMap.get(rank) ?? `new-team-${rank}`,
  );
}

/** The oracle: the applied state is the file again, and every matched player kept its id. */
function expectMirror(before: OverwriteCurrent, incoming: OverwriteIncoming) {
  const plan = ok(planSwtOverwrite(before, incoming));
  const after = applied(incoming, plan);
  const again = ok(planSwtOverwrite(after, incoming));
  expect(again.report.unchanged).toBe(true);
  expect(again.report.players.kept.every((k) => k.id === plan.write.playerMap.get(k.pairingNumber) || k.id === `new-${k.pairingNumber}`)).toBe(true);
  return { plan, after };
}

const names = (list: { name: string }[]) => list.map((x) => x.name);

/** `state` as `loadOverwriteCurrent` reads it back from the DB, with `extra` DB values per player id. */
async function loadedState(state: OverwriteCurrent, extra: Record<string, PlayerDbExtra> = {}): Promise<OverwriteCurrent> {
  const { client } = fakeOverwriteClient(state, extra);
  const loaded = await loadOverwriteCurrent(client as unknown as Parameters<typeof loadOverwriteCurrent>[0], "t1");
  return loaded!.current;
}

// ─── applied corner cases

describe("planSwtOverwrite — applied corner cases", () => {
  it("same file uploaded twice: no change, nothing to confirm", () => {
    const f = file({ players: four, rounds: [{ games: [{ w: "Anders", b: "Berger", r: "1-0" }, { w: "Conrad", b: "Decker", r: "½" }] }] });
    const plan = ok(planSwtOverwrite(created(f), f));
    expect(plan.report.unchanged).toBe(true);
    expect(plan.confirmations).toEqual([]);
    expect(plan.write.updates).toEqual([]);
  });

  it("late entry appended at the end: added, the others kept by id", () => {
    const before = file({ players: four, rounds: [{ games: [{ w: "Anders", b: "Berger", r: "1-0" }, { w: "Conrad", b: "Decker", r: "½" }] }] });
    const now = file({
      players: [...four, E],
      planned: 3,
      rounds: [
        { games: [{ w: "Anders", b: "Berger", r: "1-0" }, { w: "Conrad", b: "Decker", r: "½" }] },
        { games: [{ w: "Decker", b: "Anders", r: "open" }, { w: "Berger", b: "Engel", r: "open" }], byes: [{ p: "Conrad", kind: "full" }] },
      ],
    });
    const { plan } = expectMirror(created(before), now);
    expect(names(plan.report.players.added)).toEqual(["Engel,Crafted"]);
    expect(plan.report.players.kept.map((k) => k.id)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(plan.report.rounds.added).toEqual([2]);
    expect(plan.report.rounds.changed).toEqual([]);
  });

  it("late entry that renumbers everyone: ids keep the players, starting ranks follow the file", () => {
    const before = file({ players: four, rounds: [{ games: [{ w: "Anders", b: "Berger", r: "1-0" }, { w: "Conrad", b: "Decker", r: "0-1" }] }] });
    const now = file({
      players: [E, D, C, B, A],
      planned: 2,
      rounds: [{ games: [{ w: "Anders", b: "Berger", r: "1-0" }, { w: "Conrad", b: "Decker", r: "0-1" }] }],
    });
    const { plan } = expectMirror(created(before), now);
    const byId = new Map(plan.report.players.kept.map((k) => [k.id, k]));
    expect(byId.get("p1")!.name).toBe("Anders,Crafted");
    expect(byId.get("p1")!.changes).toEqual([{ field: "startingRank", from: 1, to: 5 }]);
    expect(byId.get("p4")!.changes).toEqual([{ field: "startingRank", from: 4, to: 2 }]);
    expect(names(plan.report.players.added)).toEqual(["Engel,Crafted"]);
    // Games are the same people: the round is unchanged although the pairing numbers moved.
    expect(plan.report.rounds.changed).toEqual([]);
  });

  it("player deleted in SwissChess before round 1: removed here", () => {
    const before = file({ players: [...four, E], rounds: [] });
    const now = file({ players: four, rounds: [] });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.players.removed.map((r) => r.id)).toEqual(["p5"]);
    expect(plan.write.removedPlayerIds).toEqual(["p5"]);
  });

  it("player withdrawn (keeps games): active false, row and id kept", () => {
    const r1 = { games: [{ w: "Anders", b: "Berger", r: "1-0" as const }, { w: "Conrad", b: "Decker", r: "½" as const }] };
    const before = file({ players: four, planned: 2, rounds: [r1] });
    const now = file({
      players: [A, B, C, { ...D, withdrawn: true }],
      planned: 2,
      rounds: [r1, { games: [{ w: "Berger", b: "Conrad", r: "open" }], byes: [{ p: "Anders", kind: "full" }] }],
    });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.players.withdrawn).toEqual([{ id: "p4", name: "Decker,Crafted" }]);
    expect(plan.report.players.removed).toEqual([]);
    expect(plan.write.updates).toContainEqual({ id: "p4", data: { active: false } });
  });

  it("withdrawn then reinstated: active true again, same id", () => {
    const before = file({ players: [A, B, C, { ...D, withdrawn: true }], rounds: [] });
    const now = file({ players: four, rounds: [] });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.players.reinstated).toEqual([{ id: "p4", name: "Decker,Crafted" }]);
  });

  it("name typo fixed: with an id kept and renamed; without one flagged as a possible rename (remove + add)", () => {
    const before = file({ players: [{ ...A, name: "Andres,Crafted" }, B, C, { ...E, name: "Engle,Crafted" }], rounds: [] });
    const now = file({ players: [A, B, C, E], rounds: [] });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.players.kept.find((k) => k.id === "p1")!.changes).toEqual([
      { field: "name", from: "Andres,Crafted", to: "Anders,Crafted" },
    ]);
    expect(plan.report.players.possibleRenames).toEqual([
      { removed: { id: "p4", name: "Engle,Crafted" }, added: { pairingNumber: 4, name: "Engel,Crafted" } },
    ]);
    expect(plan.write.removedPlayerIds).toEqual(["p4"]);
  });

  it("an entry renamed in SwissChess (another name, same games): kept, renamed in place", () => {
    // Seen in the real tandem / tridem backups: the pair's name changes between rounds.
    const pair = sp("Duo Nord");
    const g = { games: [{ w: "Duo Nord", b: "Berger", r: "1-0" as const }, { w: "Anders", b: "Conrad", r: "½" as const }] };
    const before = file({ players: [A, B, C, pair], rounds: [g], planned: 3 });
    const renamed = sp("Team Sued");
    const now = file({
      players: [A, B, C, renamed],
      rounds: [{ games: [{ w: "Team Sued", b: "Berger", r: "1-0" }, { w: "Anders", b: "Conrad", r: "½" }] }],
      planned: 3,
    });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.players.kept.find((k) => k.id === "p4")).toMatchObject({
      matchedBy: "games",
      changes: [{ field: "name", from: "Duo Nord,Crafted", to: "Team Sued,Crafted" }],
    });
    expect(plan.report.players.possibleRenames).toEqual([]);
    expect(plan.write.removedPlayerIds).toEqual([]);

    // Other games: not flagged.
    const other = file({
      players: [A, B, C, renamed],
      rounds: [{ games: [{ w: "Berger", b: "Team Sued", r: "1-0" }, { w: "Anders", b: "Conrad", r: "½" }] }],
      planned: 3,
    });
    expect(ok(planSwtOverwrite(created(before), other)).report.players.possibleRenames).toEqual([]);
  });

  it("a name typo fixed after round 2: the same games keep the id, the report shows the name change", () => {
    const typo = { ...E, name: "Engle,Crafted" };
    const rounds = [
      { games: [{ w: "Engel", b: "Anders", r: "1-0" as const }, { w: "Berger", b: "Conrad", r: "½" as const }] },
      { games: [{ w: "Conrad", b: "Engel", r: "0-1" as const }, { w: "Anders", b: "Berger", r: "1-0" as const }] },
    ];
    const here = created(file({ players: [A, B, C, typo], planned: 3, rounds }));
    here.players[3].linked = { user: true, registration: false, checkIn: false };
    const { plan } = expectMirror(here, file({ players: [A, B, C, E], planned: 3, rounds }));
    expect(plan.report.players.kept.find((k) => k.pairingNumber === 4)).toEqual({
      id: "p4",
      pairingNumber: 4,
      name: "Engel,Crafted",
      matchedBy: "games",
      changes: [{ field: "name", from: "Engle,Crafted", to: "Engel,Crafted" }],
    });
    expect(plan.report.players.removed).toEqual([]);
    expect(plan.report.players.possibleRenames).toEqual([]);
    expect(plan.write.updates).toContainEqual({ id: "p4", data: { name: "Engel,Crafted" } });
    // The account link stays with the row: nothing to confirm.
    expect(plan.confirmations.map((c) => c.code)).not.toContain("SWT_OVERWRITE_REMOVES_LINKED");
  });

  it("a rename before any game: still removed and added, flagged as a possible rename", () => {
    const before = file({ players: [A, B, C, { ...E, name: "Engle,Crafted" }], planned: 3, rounds: [] });
    const plan = ok(planSwtOverwrite(created(before), file({ players: [A, B, C, E], planned: 3, rounds: [] })));
    expect(plan.report.players.possibleRenames).toEqual([
      { removed: { id: "p4", name: "Engle,Crafted" }, added: { pairingNumber: 4, name: "Engel,Crafted" } },
    ]);
    expect(plan.write.removedPlayerIds).toEqual(["p4"]);
  });

  it("a rename with an id conflict: two people, not applied", () => {
    const rounds = [{ games: [{ w: "Engel", b: "Anders", r: "1-0" as const }, { w: "Berger", b: "Conrad", r: "½" as const }] }];
    const before = file({ players: [A, B, C, { ...E, name: "Engle,Crafted", fideId: "5001" }], planned: 3, rounds });
    const now = file({ players: [A, B, C, { ...E, fideId: "5002" }], planned: 3, rounds });
    const plan = ok(planSwtOverwrite(created(before), now));
    expect(plan.write.removedPlayerIds).toEqual(["p4"]);
    expect(plan.write.creates).toEqual([4]);
  });

  it("two removed rows with the same games as one added row (impossible in practice): not applied", () => {
    const rounds = [{ games: [{ w: "Engel", b: "Anders", r: "1-0" as const }, { w: "Berger", b: "Conrad", r: "½" as const }] }];
    const here = created(file({ players: [A, B, C, { ...E, name: "Engle,Crafted" }], planned: 3, rounds }));
    // A second row here with the very same games (the opponent seated twice).
    here.players.push({ ...here.players[3], id: "ghost", name: "Ghost,Crafted", startingRank: 5 });
    here.rounds[0].pairings.push({ ...here.rounds[0].pairings[0], board: 9, white: "ghost" });
    const plan = ok(planSwtOverwrite(here, file({ players: [A, B, C, { ...E, name: "Neumann,Crafted" }], planned: 3, rounds })));
    expect(plan.write.removedPlayerIds.sort()).toEqual(["ghost", "p4"]);
    expect(plan.write.creates).toEqual([4]);
  });

  it("rating and club changed: kept, the changes listed", () => {
    const before = file({ players: [{ ...A, dwz: 1500, club: "SC Alt" }, B], rounds: [] });
    const now = file({ players: [{ ...A, dwz: 1530, elo: 1600, club: "SC Neu" }, B], rounds: [] });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.players.kept[0].changes.map((c) => c.field).sort()).toEqual(["club", "ratingInternational", "ratingNational"]);
  });

  it("an id added later: matched by name + birth date, the id is stored", () => {
    const before = file({ players: [{ ...D }, B], rounds: [] });
    const now = file({ players: [{ ...D, fideId: "4711" }, B], rounds: [] });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.players.kept[0]).toMatchObject({ id: "p1", matchedBy: "nameBirth", changes: [{ field: "fideId", from: null, to: "4711" }] });
  });

  it("a year of birth completed to the full date: still the same person", () => {
    const before = file({ players: [sp("Gast", { birth: "2012" }), B], rounds: [] });
    const now = file({ players: [sp("Gast", { birth: "05.07.2012" }), B], rounds: [] });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.players.kept[0]).toMatchObject({ id: "p1", matchedBy: "name" });
  });

  it("father and son with the same name: told apart by birth date, and by id", () => {
    const father = { key: "senior", name: "Huber,Hans", birth: "1970" };
    const son = { key: "junior", name: "Huber,Hans", birth: "2010" };
    const before = file({ players: [father, son, B], rounds: [] });
    const now = file({ players: [son, B, father], rounds: [] });
    const { plan } = expectMirror(created(before), now);
    expect(plan.write.playerMap.get(1)).toBe("p2"); // son, first in the new file
    expect(plan.write.playerMap.get(3)).toBe("p1"); // father

    const fa = { key: "senior", name: "Huber,Hans", fideId: "7001" };
    const so = { key: "junior", name: "Huber,Hans", fideId: "7002" };
    const before2 = file({ players: [fa, so], rounds: [] });
    const now2 = file({ players: [so, fa], rounds: [] });
    const plan2 = ok(planSwtOverwrite(created(before2), now2));
    expect(plan2.write.playerMap.get(1)).toBe("p2");
    expect(plan2.write.playerMap.get(2)).toBe("p1");
  });

  it("same name, different FIDE ids: two people, never matched by name", () => {
    const before = file({ players: [{ key: "x", name: "Huber,Hans", fideId: "7001" }, B], rounds: [] });
    const now = file({ players: [{ key: "y", name: "Huber,Hans", fideId: "7002" }, B], rounds: [] });
    const plan = ok(planSwtOverwrite(created(before), now));
    expect(plan.report.players.removed.map((r) => r.id)).toEqual(["p1"]);
    expect(names(plan.report.players.added)).toEqual(["Huber,Hans"]);
  });

  it("an earlier round's result corrected: that round's results changed", () => {
    const r2 = { games: [{ w: "Berger", b: "Conrad", r: "1-0" as const }, { w: "Decker", b: "Anders", r: "0-1" as const }] };
    const before = file({ players: four, rounds: [{ games: [{ w: "Anders", b: "Berger", r: "1-0" }, { w: "Conrad", b: "Decker", r: "½" }] }, r2] });
    const now = file({ players: four, rounds: [{ games: [{ w: "Anders", b: "Berger", r: "0-1" }, { w: "Conrad", b: "Decker", r: "½" }] }, r2] });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.rounds.changed).toEqual([{ roundNumber: 1, pairingsChanged: false, resultsChanged: 1 }]);
  });

  it("an open round without results is added as paired", () => {
    const r1 = { games: [{ w: "Anders", b: "Berger", r: "1-0" as const }, { w: "Conrad", b: "Decker", r: "½" as const }] };
    const before = file({ players: four, planned: 3, rounds: [r1] });
    const now = file({ players: four, planned: 3, rounds: [r1, { games: [{ w: "Decker", b: "Anders", r: "open" }, { w: "Berger", b: "Conrad", r: "open" }] }] });
    const { plan, after } = expectMirror(created(before), now);
    expect(plan.report.rounds.added).toEqual([2]);
    expect(after.rounds[1].status).toBe("PAIRED");
  });

  it("all bye kinds: full, half and zero point byes", () => {
    const players = [A, B, C, D, E];
    const before = file({ players, planned: 3, rounds: [] });
    const now = file({
      players,
      planned: 3,
      rounds: [
        { games: [{ w: "Anders", b: "Berger", r: "1-0" }, { w: "Conrad", b: "Decker", r: "½" }], byes: [{ p: "Engel", kind: "full" }] },
        { games: [{ w: "Engel", b: "Anders", r: "1-0" }, { w: "Berger", b: "Conrad", r: "½" }], byes: [{ p: "Decker", kind: "half" }] },
        { games: [{ w: "Anders", b: "Decker", r: "0-1" }, { w: "Conrad", b: "Engel", r: "1-0" }], byes: [{ p: "Berger", kind: "zero" }] },
      ],
    });
    const { after } = expectMirror(created(before), now);
    const byes = after.rounds.map((r) => r.pairings.filter((p) => p.black === null).map((p) => p.result));
    expect(byes).toEqual([["BYE"], ["HALF_POINT_BYE"], ["ZERO_POINT_BYE"]]);
  });

  it("forfeits: won, lost and double forfeits are mirrored", () => {
    const players = [A, B, C, D, E, F];
    const before = file({ players, rounds: [{ games: [{ w: "Anders", b: "Berger", r: "1-0" }, { w: "Conrad", b: "Decker", r: "1-0" }, { w: "Engel", b: "Fischer", r: "1-0" }] }] });
    const now = file({ players, rounds: [{ games: [{ w: "Anders", b: "Berger", r: "+-" }, { w: "Conrad", b: "Decker", r: "-+" }, { w: "Engel", b: "Fischer", r: "--" }] }] });
    const { plan, after } = expectMirror(created(before), now);
    expect(plan.report.rounds.changed).toEqual([{ roundNumber: 1, pairingsChanged: false, resultsChanged: 3 }]);
    expect(after.rounds[0].pairings.map((p) => p.result)).toEqual(["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT"]);
  });

  it("the same pairing with colours swapped: pairings changed", () => {
    const before = file({ players: four, rounds: [{ games: [{ w: "Anders", b: "Berger", r: "open" }, { w: "Conrad", b: "Decker", r: "open" }] }] });
    const now = file({ players: four, rounds: [{ games: [{ w: "Berger", b: "Anders", r: "open" }, { w: "Conrad", b: "Decker", r: "open" }] }] });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.rounds.changed).toEqual([{ roundNumber: 1, pairingsChanged: true, resultsChanged: 0 }]);
  });

  it("a file with no paired round (player list only): players mirrored, no rounds", () => {
    const before = file({ players: [A, B], rounds: [] });
    const now = file({ players: [A, B, C, F], planned: 5, rounds: [] });
    const { plan, after } = expectMirror(created(before), now);
    expect(plan.report.rounds.inFile).toBe(0);
    expect(after.rounds).toEqual([]);
    expect(names(plan.report.players.added)).toEqual(["Conrad,Crafted", "Fischer,Crafted"]);
  });

  it("the number of planned rounds raised and lowered", () => {
    const before = file({ players: four, planned: 5, rounds: [] });
    const raised = file({ players: four, planned: 7, rounds: [] });
    expect(ok(planSwtOverwrite(created(before), raised)).report.plannedRounds).toEqual({ from: 5, to: 7 });
    const lowered = file({ players: four, planned: 4, rounds: [] });
    const plan = ok(planSwtOverwrite(created(before), lowered));
    expect(plan.report.plannedRounds).toEqual({ from: 5, to: 4 });
    expect(plan.report.unchanged).toBe(false);
    expect(plan.write.rounds).toBe(4);
  });

  it("players added by hand here that the file does not have: listed as removed", () => {
    const f = file({ players: four, rounds: [] });
    const here = created(f);
    here.players.push({ ...here.players[0], id: "hand", name: "Handmade,Player", fideId: null, birthDate: null, startingRank: 5 });
    const plan = ok(planSwtOverwrite(here, f));
    expect(plan.report.players.removed).toMatchObject([{ id: "hand", name: "Handmade,Player" }]);
    expect(plan.report.unchanged).toBe(false);
  });

  it("matches by DSB person id and by national id (ZPS-member) when there is no FIDE id", () => {
    const before = file({ players: [C, F], rounds: [] });
    const now = file({ players: [{ ...F, name: "Fisher,Crafted" }, { ...C, name: "Konrad,Crafted" }], rounds: [] });
    const plan = ok(planSwtOverwrite(created(before), now));
    expect(plan.report.players.kept.map((k) => [k.id, k.matchedBy])).toEqual([
      ["p2", "nationalId"],
      ["p1", "pkz"],
    ]);
  });
});

// ─── the same name twice: secondary evidence

describe("planSwtOverwrite — the same name twice, told apart by secondary evidence", () => {
  /** Same-named players without an id or birth date (fictional). */
  const maier = (key: string, extra: Partial<SpecPlayer> = {}): SpecPlayer => ({ key, name: "Maier,Max", ...extra });
  const matchOf = (plan: Extract<OverwritePlan, { ok: true }>, pn: number) => {
    const k = plan.report.players.kept.find((x) => x.pairingNumber === pn);
    return k ? [k.id, k.matchedBy] : null;
  };

  it("two same-named players told apart by club", () => {
    const before = file({ players: [maier("m1", { club: "SC Nord" }), maier("m2", { club: "SC Sued" }), B], rounds: [] });
    const now = file({ players: [maier("m2", { club: "SC Sued" }), B, maier("m1", { club: "SC Nord" })], rounds: [] });
    const { plan } = expectMirror(created(before), now);
    expect(matchOf(plan, 1)).toEqual(["p2", "nameFields"]);
    expect(matchOf(plan, 3)).toEqual(["p1", "nameFields"]);
  });

  it("clubs equal: told apart by their game history after round 1", () => {
    const players = [maier("m1", { club: "SC Nord" }), maier("m2", { club: "SC Nord" }), A, C];
    const r1 = { games: [{ w: "m1", b: "Anders", r: "1-0" as const }, { w: "Conrad", b: "m2", r: "½" as const }] };
    const before = file({ players, planned: 3, rounds: [r1] });
    const now = file({
      players: [players[1], players[0], A, C],
      planned: 3,
      rounds: [r1, { games: [{ w: "Anders", b: "m2", r: "open" }, { w: "m1", b: "Conrad", r: "open" }] }],
    });
    const { plan } = expectMirror(created(before), now);
    expect(matchOf(plan, 2)).toEqual(["p1", "nameGames"]);
    expect(matchOf(plan, 1)).toEqual(["p2", "nameGames"]);
  });

  it("a result entered since the last upload still counts as the same game", () => {
    const players = [maier("m1"), maier("m2"), A, C];
    const open = { games: [{ w: "m1", b: "Anders", r: "open" as const }, { w: "Conrad", b: "m2", r: "open" as const }] };
    const before = file({ players, planned: 3, rounds: [open] });
    const now = file({
      players: [players[1], players[0], A, C],
      planned: 3,
      rounds: [{ games: [{ w: "m1", b: "Anders", r: "0-1" }, { w: "Conrad", b: "m2", r: "1-0" }] }],
    });
    const { plan } = expectMirror(created(before), now);
    expect(matchOf(plan, 2)).toEqual(["p1", "nameGames"]);
    expect(matchOf(plan, 1)).toEqual(["p2", "nameGames"]);
  });

  it("the opponent renamed in the same upload: the games still rule the other row of the name out", () => {
    // Seen in a real tandem series: one entry typed twice (one got a bye and
    // withdrew), and the opponent of the other renamed in the next upload.
    const players = [A, C, sp("Duo Nord"), maier("m1"), maier("m2", { withdrawn: true })];
    const r1 = { games: [{ w: "m1", b: "Duo Nord", r: "1-0" as const }, { w: "Anders", b: "Conrad", r: "½" as const }], byes: [{ p: "m2", kind: "full" as const }] };
    const before = file({ players, planned: 3, rounds: [r1] });
    const now = file({
      players: [A, C, { ...sp("Duo Nord"), name: "Team Sued,Crafted" }, maier("m1"), maier("m2", { withdrawn: true })],
      planned: 3,
      rounds: [{ ...r1, games: [{ w: "m1", b: "Duo Nord", r: "1-0" }, r1.games[1]] }],
    });
    const { plan } = expectMirror(created(before), now);
    expect(matchOf(plan, 4)).toEqual(["p4", "nameGames"]);
    expect(matchOf(plan, 5)).toEqual(["p5", "nameGames"]);
  });

  it("evidence a ambiguous (two of three share the club), the games resolve the rest", () => {
    const players = [maier("m1", { club: "SC Nord" }), maier("m2", { club: "SC Nord" }), maier("m3", { club: "SC Sued" }), A, B, C];
    const r1 = { games: [{ w: "m1", b: "Anders", r: "1-0" as const }, { w: "Berger", b: "m2", r: "0-1" as const }, { w: "m3", b: "Conrad", r: "½" as const }] };
    const before = file({ players, planned: 3, rounds: [r1] });
    const now = file({ players: [players[2], players[1], players[0], A, B, C], planned: 3, rounds: [r1] });
    const { plan } = expectMirror(created(before), now);
    expect(matchOf(plan, 1)).toEqual(["p3", "nameFields"]);
    expect(matchOf(plan, 2)).toEqual(["p2", "nameGames"]);
    expect(matchOf(plan, 3)).toEqual(["p1", "nameGames"]);
  });

  it("an identical entry typed twice before round 1: matched in starting-rank order, ids kept", () => {
    const before = file({ players: [maier("a"), maier("b"), B, C], planned: 3, rounds: [] });
    const now = file({
      players: [maier("a"), maier("b"), B, C],
      planned: 3,
      rounds: [{ games: [{ w: "a", b: "Berger", r: "open" }, { w: "Conrad", b: "b", r: "open" }] }],
    });
    const { plan } = expectMirror(created(before), now);
    expect(matchOf(plan, 1)).toEqual(["p1", "nameOrder"]);
    expect(matchOf(plan, 2)).toEqual(["p2", "nameOrder"]);
  });

  it("the same, but one row here has a user link: refused (the link would be a guess)", () => {
    const before = file({ players: [maier("a"), maier("b"), B], rounds: [] });
    const here = created(before);
    here.players[1].linked = { user: true, registration: false, checkIn: false };
    const r = refusal(planSwtOverwrite(here, before));
    expect(r).toMatchObject({ code: "SWT_OVERWRITE_AMBIGUOUS", variant: "oneFileRowManyHere", params: { name: "Maier,Max" } });
  });

  // A row holding data the file does not own (remarks, e-mail, …) is not
  // interchangeable: pairing in order could hand that data to the other
  // person. Read through the loader, so the DB columns decide.
  it.each([
    ["a staff remark", { staffRemark: "Pays at the desk" }],
    ["a public remark", { publicRemark: "U18 girls" }],
    ["an e-mail", { email: "max.maier@example.org" }],
  ])("the same, but one row here has %s: refused (pairing by order could hand it to the other)", async (_label, columns) => {
    const before = file({ players: [maier("a"), maier("b"), B], rounds: [] });
    const here = await loadedState(created(before), { p2: columns });
    const r = refusal(planSwtOverwrite(here, before));
    expect(r).toMatchObject({ code: "SWT_OVERWRITE_AMBIGUOUS", params: { name: "Maier,Max" } });
  });

  it("the identical entry typed twice, read through the loader with no data of its own: still matched in order", async () => {
    const before = file({ players: [maier("a"), maier("b"), B, C], planned: 3, rounds: [] });
    const now = file({
      players: [maier("a"), maier("b"), B, C],
      planned: 3,
      rounds: [{ games: [{ w: "a", b: "Berger", r: "open" }, { w: "Conrad", b: "b", r: "open" }] }],
    });
    const here = await loadedState(created(before));
    const plan = ok(planSwtOverwrite(here, now));
    expect(matchOf(plan, 1)).toEqual(["p1", "nameOrder"]);
    expect(matchOf(plan, 2)).toEqual(["p2", "nameOrder"]);
  });

  it("two same-named rows here, one in the file (one deleted in SwissChess), identical, no games: refused", () => {
    const before = file({ players: [maier("a"), maier("b"), B], rounds: [] });
    const now = file({ players: [maier("a"), B], rounds: [] });
    const r = refusal(planSwtOverwrite(created(before), now));
    expect(r).toMatchObject({ code: "SWT_OVERWRITE_AMBIGUOUS", variant: "oneFileRowManyHere", params: { name: "Maier,Max", count: 2 } });
  });

  it("the club points one way, the games the other: refused, never guessed", () => {
    const players = [maier("m1", { club: "SC Nord" }), maier("m2", { club: "SC Sued" }), A, C];
    const r1 = { games: [{ w: "m1", b: "Anders", r: "1-0" as const }, { w: "Conrad", b: "m2", r: "½" as const }] };
    const before = file({ players, planned: 3, rounds: [r1] });
    // In the file the clubs are swapped, the games are not.
    const now = file({ players: [maier("m1", { club: "SC Sued" }), maier("m2", { club: "SC Nord" }), A, C], planned: 3, rounds: [r1] });
    expect(refusal(planSwtOverwrite(created(before), now))).toMatchObject({ code: "SWT_OVERWRITE_AMBIGUOUS" });
  });
});

// ─── team files

const T =(name: string, members: SpecPlayer[]) => ({ key: name, name, members });
const red = T("Rot", [sp("R1", { fideId: "11" }), sp("R2", { fideId: "12" }), sp("R3", { fideId: "13" })]);
const blue = T("Blau", [sp("B1", { fideId: "21" }), sp("B2", { fideId: "22" })]);
const green = T("Grün", [sp("G1", { fideId: "31" }), sp("G2", { fideId: "32" })]);
const white = T("Weiß", [sp("W1", { fideId: "41" }), sp("W2", { fideId: "42" })]);

function teamFile(spec: TeamSpecFile): OverwriteIncoming {
  return parseIncoming(buildTeam(spec));
}

const roundOne: TeamSpecFile["rounds"][number] = {
  matches: [
    { home: "Rot", away: "Blau", boards: [{ h: "R1", a: "B1", r: "1-0" }, { h: "R2", a: "B2", r: "½" }] },
    { home: "Grün", away: "Weiß", boards: [{ h: "G1", a: "W1", r: "0-1" }, { h: "G2", a: "W2", r: "1-0" }] },
  ],
};

describe("planSwtOverwrite — a team league division's own data (final review M4)", () => {
  const before = teamFile({ teams: [red, blue, green, white], boards: 2, planned: 3, rounds: [roundOne] });
  const roundTwo: TeamSpecFile["rounds"][number] = {
    matches: [
      { home: "Rot", away: "Grün", boards: [{ h: "R1", a: "G1", r: "1-0" }, { h: "R2", a: "G2", r: "1-0" }] },
      { home: "Blau", away: "Weiß", boards: [{ h: "B1", a: "W1", r: "1-0" }, { h: "B2", a: "W2", r: "1-0" }] },
    ],
  };
  const now = teamFile({ teams: [red, blue, green, white], boards: 2, planned: 3, rounds: [roundOne, roundTwo] });

  it("names what goes: lineups, reports, postponements, and the dropped linked teams; the facts kept are counted", () => {
    const current: OverwriteCurrent = { ...created(before), league: { matchFacts: 2, lineups: 4, reports: 1, postponements: 1, linkedTeamIds: ["t1", "t3"] } };
    const plan = ok(planSwtOverwrite(current, now));
    expect(plan.confirmations).toContainEqual({ code: "SWT_OVERWRITE_LEAGUE_DATA", params: { facts: 2, lineups: 4, reports: 1, postponements: 1, teams: 0 } });
    const dropsGreen = teamFile({ teams: [red, blue, white], boards: 2, planned: 3, rounds: [] });
    const dropped = ok(planSwtOverwrite(current, dropsGreen));
    expect(dropped.confirmations.find((c) => c.code === "SWT_OVERWRITE_LEAGUE_DATA")?.params.teams).toBe(1);
  });

  it("no league data: no confirmation", () => {
    expect(ok(planSwtOverwrite(created(before), now)).confirmations.map((c) => c.code)).not.toContain("SWT_OVERWRITE_LEAGUE_DATA");
  });
});

describe("planSwtOverwrite — team files", () => {
  it("same team file twice: no change", () => {
    const f = teamFile({ teams: [red, blue, green, white], boards: 2, rounds: [roundOne] });
    expect(ok(planSwtOverwrite(created(f), f)).report.unchanged).toBe(true);
  });

  it("team added and team removed", () => {
    const before = teamFile({ teams: [red, blue, green], boards: 2, planned: 3, rounds: [] });
    const now = teamFile({ teams: [red, blue, white], boards: 2, planned: 3, rounds: [] });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.teams.added).toEqual([{ startingRank: 3, name: "Weiß" }]);
    expect(plan.report.teams.removed).toEqual([{ id: "t3", name: "Grün" }]);
  });

  it("team renamed: recognised by its members", () => {
    const before = teamFile({ teams: [red, blue, green, white], boards: 2, rounds: [roundOne] });
    const renamed = { ...green, name: "Grün-Weiß Nord" };
    const now = teamFile({
      teams: [red, blue, renamed, white],
      boards: 2,
      rounds: [{ matches: [roundOne.matches[0], { ...roundOne.matches[1], home: "Grün" }] }],
    });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.teams.kept.find((t) => t.id === "t3")).toMatchObject({ renamedFrom: "Grün", name: "Grün-Weiß Nord", matchedBy: "members" });
    expect(plan.report.teams.added).toEqual([]);
  });

  it("player moved to another team and line-up changed between rounds", () => {
    const before = teamFile({ teams: [red, blue, green, white], boards: 2, planned: 2, rounds: [roundOne] });
    const r3 = red.members[2];
    const now = teamFile({
      teams: [T("Rot", red.members.slice(0, 2)), T("Blau", [...blue.members, r3]), green, white],
      boards: 2,
      planned: 2,
      rounds: [
        roundOne,
        {
          matches: [
            { home: "Blau", away: "Grün", boards: [{ h: "R3", a: "G1", r: "open" }, { h: "B2", a: "G2", r: "open" }] },
            { home: "Weiß", away: "Rot", boards: [{ h: "W2", a: "R2", r: "open" }, { h: "W1", a: "R1", r: "open" }] },
          ],
        },
      ],
    });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.players.kept.find((k) => k.name === "R3,Crafted")?.id).toBe("p3");
    expect(plan.report.teams.kept.filter((t) => t.membersChanged).map((t) => t.id).sort()).toEqual(["t1", "t2"]);
    expect(plan.report.rounds.added).toEqual([2]);
  });

  it("a board lost by forfeit and a board the team cannot staff", () => {
    const before = teamFile({ teams: [red, blue, green, white], boards: 2, rounds: [roundOne] });
    const now = teamFile({
      teams: [red, blue, green, white],
      boards: 2,
      rounds: [
        {
          matches: [
            { home: "Rot", away: "Blau", boards: [{ h: "R1", a: "B1", r: "+-" }, { h: "R2", a: "B2", r: "½" }] },
            { home: "Grün", away: "Weiß", boards: [{ h: "G1", a: "W1", r: "0-1" }, { h: null, a: "W2", r: "0-1" }] },
          ],
        },
      ],
    });
    const { plan } = expectMirror(created(before), now);
    expect(plan.report.rounds.changed).toEqual([{ roundNumber: 1, pairingsChanged: true, resultsChanged: 1 }]);
  });
});

// ─── refusals

describe("planSwtOverwrite — refusals (nothing written)", () => {
  it("SWT_OVERWRITE_AMBIGUOUS: a FIDE id twice in the file names both rows", () => {
    const before = file({ players: [A, B], rounds: [] });
    const now = file({ players: [A, { ...B, fideId: "1001" }], rounds: [] });
    const r = refusal(planSwtOverwrite(created(before), now));
    expect(r).toMatchObject({ code: "SWT_OVERWRITE_AMBIGUOUS", variant: "duplicateIdInFile", params: { field: "fideId", value: "1001" } });
    expect(r.rows?.map((x) => x.name)).toEqual(["Anders,Crafted", "Berger,Crafted"]);
  });

  it("SWT_OVERWRITE_AMBIGUOUS: two same-named players without id or birth date that nothing tells apart", () => {
    // Interchangeable rows are paired in order (see "the same name twice"); a
    // check-in here makes the two rows here different, the file cannot say which is which.
    const twin = (key: string) => ({ key, name: "Maier,Max" });
    const before = file({ players: [twin("a"), twin("b"), B], rounds: [] });
    const here = created(before);
    here.players[0].linked = { user: false, registration: false, checkIn: true };
    const r = refusal(planSwtOverwrite(here, before));
    expect(r).toMatchObject({ code: "SWT_OVERWRITE_AMBIGUOUS", variant: "oneFileRowManyHere", params: { name: "Maier,Max", field: "birthDate" } });
    expect(r.rows).toHaveLength(3);
  });

  it("SWT_OVERWRITE_AMBIGUOUS: a team name twice in the file", () => {
    const f = teamFile({ teams: [red, blue], boards: 2, rounds: [] });
    const twice = teamFile({ teams: [red, T("Rot", blue.members)], boards: 2, rounds: [] });
    expect(refusal(planSwtOverwrite(created(f), twice))).toMatchObject({ code: "SWT_OVERWRITE_AMBIGUOUS", variant: "duplicateTeamInFile" });
  });

  it("SWT_OVERWRITE_KIND_MISMATCH: individual file into a team tournament and the reverse", () => {
    const ind = file({ players: four, rounds: [] });
    const team = teamFile({ teams: [red, blue], boards: 2, rounds: [] });
    expect(refusal(planSwtOverwrite(created(team), ind))).toMatchObject({ code: "SWT_OVERWRITE_KIND_MISMATCH", variant: "individualIntoTeam" });
    expect(refusal(planSwtOverwrite(created(ind), team))).toMatchObject({ code: "SWT_OVERWRITE_KIND_MISMATCH", variant: "teamIntoIndividual" });
  });

  it("SWT_OVERWRITE_KIND_MISMATCH: Swiss file into a round robin and the reverse (not yet a mirror)", () => {
    const swiss = file({ players: four, rounds: [] });
    const rr = file({ players: four, roundRobin: true, planned: 3, rounds: [] });
    const rrHere = { ...created(rr), tournament: { ...created(rr).tournament, externalSource: null } };
    const swissHere = { ...created(swiss), tournament: { ...created(swiss).tournament, externalSource: null } };
    expect(refusal(planSwtOverwrite(rrHere, swiss))).toMatchObject({ variant: "swissIntoRoundRobin" });
    expect(refusal(planSwtOverwrite(swissHere, rr))).toMatchObject({ variant: "roundRobinIntoSwiss" });
    // A mirror keeps the type it was created with (typeOverride at creation).
    expect(planSwtOverwrite(created(swiss), rr).ok).toBe(true);
  });

  it("SWT_OVERWRITE_KIND_MISMATCH: a team file with another board count", () => {
    const two = teamFile({ teams: [red, blue], boards: 2, rounds: [] });
    const three = teamFile({ teams: [red, blue], boards: 3, rounds: [] });
    expect(refusal(planSwtOverwrite(created(two), three))).toMatchObject({ variant: "boardCount", params: { here: 2, file: 3 } });
  });

  it("SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT: WAM, knockout types, several stages, a converted tournament", () => {
    const f = file({ players: four, rounds: [] });
    const here = created(f);
    for (const type of ["WAM", "KNOCKOUT", "KNOCKOUT_TEAM"] as const) {
      expect(refusal(planSwtOverwrite({ ...here, tournament: { ...here.tournament, type } }, f))).toMatchObject({
        code: "SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT",
        variant: "type",
      });
    }
    const multi = { ...here, tournament: { ...here.tournament, stages: { count: 2, playoff: false, systemMatchesType: true } } };
    expect(refusal(planSwtOverwrite(multi, f))).toMatchObject({ variant: "multiStage" });
    const converted = { ...here, tournament: { ...here.tournament, stages: { count: 1, playoff: false, systemMatchesType: false } } };
    expect(refusal(planSwtOverwrite(converted, f))).toMatchObject({ variant: "converted" });
  });

  it("SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT: a tournament a feed keeps in sync; a plain one is fine", () => {
    const f = file({ players: four, rounds: [] });
    const here = created(f);
    const feed = { ...here, tournament: { ...here.tournament, externalSource: "TRF_URL" } };
    expect(refusal(planSwtOverwrite(feed, f))).toMatchObject({ variant: "feed", params: { source: "TRF_URL" } });
    const plain = { ...here, tournament: { ...here.tournament, externalSource: null } };
    expect(planSwtOverwrite(plain, f).ok).toBe(true);
  });

  it("SWT_OVERWRITE_EMPTY: a file without players while the tournament has players", () => {
    const f = file({ players: four, rounds: [] });
    const empty = { ...f, input: { ...f.input, players: [] } } as OverwriteIncoming;
    expect(refusal(planSwtOverwrite(created(f), empty))).toMatchObject({ code: "SWT_OVERWRITE_EMPTY" });
  });
});

// ─── confirmations

describe("planSwtOverwrite — confirmations (class i)", () => {
  const r1 = { games: [{ w: "Anders", b: "Berger", r: "1-0" as const }, { w: "Conrad", b: "Decker", r: "½" as const }] };

  it("SWT_OVERWRITE: the first overwrite of a tournament that is not yet a mirror", () => {
    const f = file({ players: [...four, E], planned: 3, rounds: [r1] });
    const here = created(file({ players: four, planned: 3, rounds: [r1] }));
    here.tournament.externalSource = null;
    const plan = ok(planSwtOverwrite(here, f));
    expect(plan.confirmations.map((c) => c.code)).toEqual(["SWT_OVERWRITE"]);
    expect(plan.confirmations[0].params).toMatchObject({ players: 4, rounds: 1, filePlayers: 5, fileRounds: 1 });
    here.tournament.externalSource = "MANUAL_UPLOAD";
    expect(ok(planSwtOverwrite(here, f)).confirmations).toEqual([]);
  });

  it("SWT_OVERWRITE_OTHER_TOURNAMENT: fewer than half of the players here are in the file", () => {
    const here = created(file({ players: four, rounds: [r1] }));
    const other = file({ players: [A, E, F, sp("Gross"), sp("Hahn")], rounds: [] });
    const plan = ok(planSwtOverwrite(here, other));
    expect(plan.confirmations.find((c) => c.code === "SWT_OVERWRITE_OTHER_TOURNAMENT")?.params).toEqual({ found: 1, here: 4, file: 5 });
  });

  it("SWT_OVERWRITE_FILE_BEHIND: fewer paired rounds, or fewer results in a round", () => {
    const r2 = { games: [{ w: "Decker", b: "Anders", r: "1-0" as const }, { w: "Berger", b: "Conrad", r: "0-1" as const }] };
    const here = created(file({ players: four, rounds: [r1, r2] }));
    const older = file({ players: four, rounds: [r1] });
    expect(ok(planSwtOverwrite(here, older)).confirmations.find((c) => c.code === "SWT_OVERWRITE_FILE_BEHIND")?.params).toMatchObject({
      variant: "rounds",
      fileRounds: 1,
      hereRounds: 2,
    });
    const fewerResults = file({ players: four, rounds: [r1, { games: [{ ...r2.games[0], r: "open" }, r2.games[1]] }] });
    expect(ok(planSwtOverwrite(here, fewerResults)).confirmations.find((c) => c.code === "SWT_OVERWRITE_FILE_BEHIND")?.params).toMatchObject({
      variant: "results",
      round: 2,
      fileResults: 1,
      hereResults: 2,
    });
  });

  it("SWT_OVERWRITE_REMOVES_LINKED: a removed player has an account, a registration or a check-in", () => {
    const here = created(file({ players: [...four, E], rounds: [] }));
    here.players[4].linked = { user: true, registration: false, checkIn: false };
    const plan = ok(planSwtOverwrite(here, file({ players: four, rounds: [] })));
    expect(plan.confirmations).toEqual([{ code: "SWT_OVERWRITE_REMOVES_LINKED", params: { count: 1, names: "Engel,Crafted" } }]);
  });

  it("SWT_OVERWRITE_COMPLETED: the tournament is completed here", () => {
    const done = file({ players: four, planned: 1, rounds: [r1] });
    const here = created(done);
    expect(here.tournament.status).toBe("COMPLETED");
    const corrected = file({ players: four, planned: 1, rounds: [{ games: [{ ...r1.games[0], r: "0-1" }, r1.games[1]] }] });
    expect(ok(planSwtOverwrite(here, corrected)).confirmations.map((c) => c.code)).toEqual(["SWT_OVERWRITE_COMPLETED"]);
  });
});

describe("helpers", () => {
  it("birthCompatible: a year only fits any date of that year", () => {
    expect(birthCompatible("2012-01-01", "2012-07-05")).toBe(true);
    expect(birthCompatible("2012-03-01", "2012-07-05")).toBe(false);
    expect(birthCompatible("2011-01-01", "2012-01-01")).toBe(false);
    expect(birthCompatible(null, "2012-07-05")).toBe(true);
  });

  it("similarNames: small edits and swapped words", () => {
    expect(similarNames("Engle,Crafted", "Engel,Crafted")).toBe(true);
    expect(similarNames("Hans Müller", "Müller,Hans")).toBe(true);
    expect(similarNames("Anders,Crafted", "Berger,Crafted")).toBe(false);
  });
});

// ─── data of a row's own: the loader reads it, the planner sees one boolean

describe("loadOverwriteCurrent — data the file does not own", () => {
  const players = [sp("Anders"), sp("Berger"), sp("Conrad")];
  const state = () => created(file({ players, rounds: [] }));

  it.each<[string, PlayerDbExtra]>([
    ["staffRemark", { staffRemark: "Pays at the desk" }],
    ["publicRemark", { publicRemark: "U18 girls" }],
    ["email", { email: "b@example.org" }],
    ["claimCode", { claimCode: "WALK-1234" }],
    ["title", { title: "FM" }],
    ["entryFeeStatus", { entryFeeStatus: "PAID" }],
    ["profileConsent", { profileConsent: "OPT_IN" }],
    ["withdrawnReason", { withdrawnReason: "ill" }],
    ["klassenstufe", { klassenstufe: "5a" }],
    ["subgroupId", { subgroupId: "sg1" }],
    ["group", { group: "A" }],
    ["a forbidden pair (first)", { _count: { forbiddenAs1: 1 } }],
    ["a forbidden pair (second)", { _count: { forbiddenAs2: 1 } }],
    ["a highlight", { _count: { highlights: 2 } }],
    ["an excluded round", { _count: { excludedRounds: 1 } }],
  ])("%s on a row: that row carries attached data, the others do not", async (_label, columns) => {
    const current = await loadedState(state(), { p2: columns });
    expect(current.players.map(carriesAttachedData)).toEqual([false, true, false]);
  });

  it("every column at its default: no row carries attached data", async () => {
    const current = await loadedState(state());
    expect(current.players.map(carriesAttachedData)).toEqual([false, false, false]);
  });

  it("one player query, selecting the remark and e-mail columns", async () => {
    const { client, calls } = fakeOverwriteClient(state());
    await loadOverwriteCurrent(client as unknown as Parameters<typeof loadOverwriteCurrent>[0], "t1");
    expect(calls.playerFindMany).toHaveLength(1);
    expect((calls.playerFindMany[0] as { select: Record<string, unknown> }).select).toMatchObject({
      staffRemark: true,
      publicRemark: true,
      email: true,
    });
  });

  it("the staff remark never travels: neither the planner's view nor the plan holds its text", async () => {
    const secret = "STAFF-ONLY-7f3a";
    const current = await loadedState(state(), { p2: { staffRemark: secret, publicRemark: `public ${secret}` } });
    expect(JSON.stringify(current)).not.toContain(secret);
    const plan = ok(planSwtOverwrite(current, file({ players, rounds: [] })));
    expect(JSON.stringify({ report: plan.report, confirmations: plan.confirmations })).not.toContain(secret);
  });

  it("an SWT update leaves the remark columns alone: the file owns neither", () => {
    expect(OWNED_PLAYER_FIELDS).not.toContain("publicRemark");
    expect(OWNED_PLAYER_FIELDS).not.toContain("staffRemark");
  });
});
