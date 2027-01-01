import { describe, expect, it } from "vitest";
import { drawGroups, detectClubConflicts, groupIndexByRating, type WamPlayer } from "../group-assignment";
import { separateClubs, type ClubPlayer } from "../separate-clubs";

const player = (id: string, rating: number, club = "", boost = 0): WamPlayer => ({ id, name: id, rating, club, boost });

/** Deterministic pseudo-random numbers (mulberry32). */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clashes = (groups: string[][], club: Map<string, string>) =>
  groups.reduce((sum, ids) => sum + ids.reduce((s, x, i) => s + ids.slice(i + 1).filter((y) => club.get(x) && club.get(x) === club.get(y)).length, 0), 0);

describe("separateClubs", () => {
  it("swaps the pair with the smallest rating difference", () => {
    // a1 and a2 (club A) share group 1; the closest swap is a2 (1980) with x (1950).
    const { groups, moves } = drawGroups(
      [player("t", 2100), player("a1", 2000, "A"), player("a2", 1980, "A"), player("x", 1950), player("y", 1900), player("z", 1800)],
      3,
      "SEQUENTIAL",
    );
    expect(groups.map((g) => g.playerIds)).toEqual([["t", "a1", "x"], ["a2", "y", "z"]]);
    expect(moves).toEqual([{ playerId: "x", from: 1, to: 0 }, { playerId: "a2", from: 0, to: 1 }]);
  });

  it("the boost decides the group and the rating difference", () => {
    const list = [player("a", 2000), player("b", 1900), player("c", 1800), player("d", 1700), player("e", 1600), player("f", 1500, "", 450)];
    expect(drawGroups(list, 3, "SEQUENTIAL").groups[0].playerIds).toEqual(["a", "f", "b"]);
  });

  it("a clash no allowed swap solves stays and is reported", () => {
    const list = Array.from({ length: 8 }, (_, i) => player(`p${i}`, 2000 - i * 10, i < 4 ? "A" : "B"));
    const { groups } = drawGroups(list, 4, "SEQUENTIAL");
    expect(detectClubConflicts(groups, list).length).toBeGreaterThan(0);
  });

  it("SERPENTINE and RANDOM leave the clubs alone", () => {
    const list = Array.from({ length: 8 }, (_, i) => player(`p${i}`, 2000 - i * 10, "A"));
    expect(drawGroups(list, 4, "SERPENTINE").moves).toEqual([]);
    expect(drawGroups(list, 4, "RANDOM").moves).toEqual([]);
  });

  it("300 random fields: everybody seated once, sizes kept, nobody more than one group off, never more clashes than before", () => {
    const rnd = random(1);
    for (let run = 0; run < 300; run++) {
      const n = 6 + Math.floor(rnd() * 60);
      const size = 3 + Math.floor(rnd() * 5);
      const clubs = 2 + Math.floor(rnd() * 12);
      const list = Array.from({ length: n }, (_, i) => player(`p${i}`, 1000 + Math.floor(rnd() * 1200), rnd() < 0.2 ? "" : `C${Math.floor(rnd() * clubs)}`, rnd() < 0.1 ? 150 : 0));
      const home = groupIndexByRating(list, size);
      const byRating: string[][] = [];
      for (const [id, g] of home) (byRating[g] ??= []).push(id);
      const groups = drawGroups(list, size, "SEQUENTIAL").groups.map((g) => g.playerIds);
      expect(groups.map((g) => g.length)).toEqual(byRating.map((g) => g.length));
      expect(new Set(groups.flat()).size).toBe(n);
      groups.forEach((ids, g) => ids.forEach((id) => expect(Math.abs(g - home.get(id)!)).toBeLessThanOrEqual(1)));
      const club = new Map(list.map((p) => [p.id, p.club]));
      expect(clashes(groups, club)).toBeLessThanOrEqual(clashes(byRating, club));
    }
  }, 30_000);

  it("against every possible arrangement of 9 players: as few clashes as possible", () => {
    const rnd = random(7);
    const ids = Array.from({ length: 9 }, (_, i) => `p${i}`);
    const start = [ids.slice(0, 3), ids.slice(3, 6), ids.slice(6)];
    // Every arrangement in groups of 3 with nobody more than one group off.
    const all: number[][] = [];
    const seat = (i: number, at: number[], left: number[]) => {
      if (i === 9) return void all.push(at);
      const home = Math.floor(i / 3);
      for (let g = Math.max(0, home - 1); g <= Math.min(2, home + 1); g++) {
        if (left[g] > 0) seat(i + 1, [...at, g], left.map((x, j) => (j === g ? x - 1 : x)));
      }
    };
    seat(0, [], [3, 3, 3]);
    for (let run = 0; run < 200; run++) {
      const players: ClubPlayer[] = ids.map((id, i) => ({ id, rating: 2000 - i * 37, club: `C${Math.floor(rnd() * 5)}` }));
      const club = new Map(players.map((p) => [p.id, p.club]));
      const best = Math.min(...all.map((at) => clashes([0, 1, 2].map((g) => ids.filter((_, i) => at[i] === g)), club)));
      expect(clashes(separateClubs(start, players), club), players.map((p) => p.club).join(" ")).toBe(best);
    }
  });
});
