import { matchMembers, type MemberIdentity } from "../match-members";

const person = (id: string, name: string, patch: Partial<MemberIdentity> = {}): MemberIdentity => ({ id, name, userId: null, fideId: null, nationalId: null, ...patch });
const match = (players: MemberIdentity[], members: MemberIdentity[], assigned: [string, string | null][] = []) =>
  Object.fromEntries(matchMembers(players, members, new Map(assigned)));

test("by account, FIDE id, national id, then name in either order", () => {
  const members = [person("m1", "Anna Alt", { userId: "u1" }), person("m2", "B", { fideId: "123" }), person("m3", "C", { nationalId: "Z-1" }), person("m4", "Hans Müller")];
  const players = [person("p1", "A. Neu", { userId: "u1" }), person("p2", "x", { fideId: "123" }), person("p3", "y", { nationalId: "Z-1" }), person("p4", "MÜLLER, Hans")];
  expect(match(players, members)).toEqual({ p1: "m1", p2: "m2", p3: "m3", p4: "m4" });
});

test("a namesake is never guessed", () => {
  expect(match([person("p1", "Max Muster")], [person("m1", "Max Muster"), person("m2", "Muster, Max")])).toEqual({});
  expect(match([person("p1", "Max Muster"), person("p2", "Max Muster")], [person("m1", "Max Muster")])).toEqual({});
});

test("the admin's assignment wins, null means no member", () => {
  const members = [person("m1", "Max Muster"), person("m2", "Other")];
  const players = [person("p1", "Max Muster"), person("p2", "Max Muster")];
  expect(match(players, members, [["p1", "m2"]])).toEqual({ p1: "m2", p2: "m1" });
  expect(match(players, members, [["p1", null]])).toEqual({ p2: "m1" });
  expect(match(players, members, [["p1", "m1"]])).toEqual({ p1: "m1" });
});
