import { allowedActions, initialStatus, type GameFacts } from "../game-rules";

const facts = (patch: Partial<GameFacts>): GameFacts => ({
  status: "PENDING", confirmation: "OPPONENT", whiteMemberId: "w", blackMemberId: "b", createdByMemberId: "w", decidedByAdmin: false, opponentHasAccount: true, ...patch,
});
const creator = { memberId: "w", isAdmin: false };
const opponent = { memberId: "b", isAdmin: false };
const other = { memberId: "z", isAdmin: false };
const admin = { memberId: null, isAdmin: true };
const may = (f: GameFacts, v: typeof creator | typeof admin) => [...allowedActions(f, v)].sort();

test("only IMMEDIATE counts on entry", () => {
  expect((["OPPONENT", "IMMEDIATE", "ADMIN"] as const).map(initialStatus)).toEqual(["PENDING", "CONFIRMED", "PENDING"]);
});

test("OPPONENT: the opponent confirms, an admin only when they have no account", () => {
  expect(may(facts({}), opponent)).toEqual(["confirm", "dispute"]);
  expect(may(facts({}), creator)).toEqual(["delete", "edit"]);
  expect(may(facts({}), other)).toEqual([]);
  expect(may(facts({}), admin)).toEqual(["delete", "edit"]);
  expect(may(facts({ opponentHasAccount: false }), admin)).toEqual(["confirm", "delete", "edit", "reject"]);
});

test("IMMEDIATE: the opponent may object until an admin decided", () => {
  const f = facts({ confirmation: "IMMEDIATE", status: "CONFIRMED" });
  expect(may(f, opponent)).toEqual(["dispute"]);
  expect(may({ ...f, decidedByAdmin: true }, opponent)).toEqual([]);
  expect(may({ ...f, decidedByAdmin: true }, creator)).toEqual([]);
});

test("ADMIN: an admin confirms, the opponent cannot", () => {
  const f = facts({ confirmation: "ADMIN" });
  expect(may(f, opponent)).toEqual(["dispute"]);
  expect(may(f, admin)).toEqual(["confirm", "delete", "edit", "reject"]);
});

test("a disputed game is an admin's alone, a confirmed one is closed for the players", () => {
  const f = facts({ status: "DISPUTED" });
  expect(may(f, creator)).toEqual([]);
  expect(may(f, opponent)).toEqual([]);
  expect(may(f, admin)).toEqual(["confirm", "delete", "edit", "reject"]);
  expect(may(facts({ status: "CONFIRMED" }), creator)).toEqual([]);
  expect(may(facts({ status: "CONFIRMED" }), opponent)).toEqual([]);
});
