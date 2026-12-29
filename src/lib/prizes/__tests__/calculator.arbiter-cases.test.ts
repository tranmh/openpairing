import { describe, it, expect } from "vitest";
import { calculatePrizes, type PrizeInput, type StandingEntry, type SplitMethod } from "../calculator";

/**
 * The prize list as the arbiter pays it out. Prizes belong to PLACES: the
 * player who finished n-th can only receive the place-n prize; tied players
 * (sharing a rank; the score defaults to one per rank) pool the prizes of the
 * places they occupy (EQUAL_SPLIT; HORT: a full tie averages the place-halves
 * too, so the amounts are the same);
 * NO_SPLIT pays strictly in standings order. Amounts below are worked by hand.
 */

const row = (playerId: string, rank: number, score = 1000 - rank): StandingEntry => ({ playerId, rank, score });
const sum = (xs: { amount: number }[]) => Math.round(xs.reduce((s, x) => s + x.amount, 0) * 100) / 100;
const POOLING: SplitMethod[] = ["EQUAL_SPLIT", "HORT"];
const ALL: SplitMethod[] = ["EQUAL_SPLIT", "HORT", "NO_SPLIT"];

describe("place prizes with a gap (the arbiter deleted one prize row)", () => {
  // Places 1, 2, 4 configured: nobody wins anything for 3rd.
  const prizes: PrizeInput[] = [
    { place: 1, amount: 300 },
    { place: 2, amount: 200 },
    { place: 4, amount: 50 },
  ];
  const standings = [row("a", 1), row("b", 2), row("c", 3), row("d", 4), row("e", 5)];

  it.each(ALL)("%s: the 3rd-placed player does not receive the 4th prize", (method) => {
    const result = calculatePrizes(standings, prizes, method);
    expect(result.find((r) => r.playerId === "c")).toBeUndefined();
    expect(result.find((r) => r.playerId === "d")).toEqual({ playerId: "d", place: 4, amount: 50 });
  });

  it.each(ALL)("%s: the 5th player receives nothing", (method) => {
    expect(calculatePrizes(standings, prizes, method).find((r) => r.playerId === "e")).toBeUndefined();
  });

  it("only a 3rd prize configured: places 1 and 2 go away empty, 3rd is paid", () => {
    const result = calculatePrizes(standings, [{ place: 3, amount: 10 }], "NO_SPLIT");
    expect(result).toEqual([{ playerId: "c", place: 3, amount: 10 }]);
  });

  it("EQUAL_SPLIT: a tie over places 3–4 shares only the 4th prize (3rd has none)", () => {
    const tied = [row("a", 1), row("b", 2), row("c", 3), row("d", 3), row("e", 5)];
    const result = calculatePrizes(tied, prizes, "EQUAL_SPLIT");
    expect(result.filter((r) => r.place === 3)).toEqual([
      { playerId: "c", place: 3, amount: 25 },
      { playerId: "d", place: 3, amount: 25 },
    ]);
  });

  it("EQUAL_SPLIT: a tie entirely on prize-less places pays nobody (no zero rows)", () => {
    const result = calculatePrizes([row("a", 1), row("b", 2), row("c", 2)], [{ place: 1, amount: 100 }, { place: 5, amount: 5 }], "EQUAL_SPLIT");
    expect(result).toEqual([{ playerId: "a", place: 1, amount: 100 }]);
  });

  it("a prize for a place beyond the field is never paid", () => {
    const result = calculatePrizes([row("a", 1), row("b", 2)], [{ place: 1, amount: 100 }, { place: 10, amount: 1 }], "NO_SPLIT");
    expect(result).toEqual([{ playerId: "a", place: 1, amount: 100 }]);
  });
});

describe("ties for the money places (EQUAL_SPLIT / HORT pool by shared rank)", () => {
  const prizes: PrizeInput[] = [
    { place: 1, amount: 1000 },
    { place: 2, amount: 600 },
    { place: 3, amount: 400 },
    { place: 4, amount: 200 },
  ];

  it.each(POOLING)("%s: two tied for 1st share (1000+600)/2", (m) => {
    const result = calculatePrizes([row("a", 1), row("b", 1), row("c", 3)], prizes, m);
    expect(result).toEqual([
      { playerId: "a", place: 1, amount: 800 },
      { playerId: "b", place: 1, amount: 800 },
      { playerId: "c", place: 3, amount: 400 },
    ]);
  });

  it.each(POOLING)("%s: a tie across the last paid place shares that prize with the unpaid places", (m) => {
    // d, e, f share places 4–6: only the place-4 prize (200) is in the pool.
    const result = calculatePrizes([row("a", 1), row("b", 2), row("c", 3), row("d", 4), row("e", 4), row("f", 4)], prizes, m);
    expect(result.slice(3).map((r) => r.amount)).toEqual([66.67, 66.67, 66.66]);
  });

  it.each(POOLING)("%s: the whole field tied shares every prize equally", (m) => {
    const result = calculatePrizes(["a", "b", "c", "d"].map((id) => row(id, 1)), prizes, m);
    expect(result.map((r) => r.amount)).toEqual([550, 550, 550, 550]);
    expect(sum(result)).toBe(2200);
  });

  it.each(POOLING)("%s: no player is paid twice", (m) => {
    const result = calculatePrizes([row("a", 1), row("b", 1), row("c", 3), row("d", 3), row("e", 5)], prizes, m);
    const ids = result.map((r) => r.playerId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(POOLING)("%s: without ties the total paid equals the configured total", (m) => {
    const result = calculatePrizes([row("a", 1), row("b", 2), row("c", 3), row("d", 4), row("e", 5)], prizes, m);
    expect(sum(result)).toBe(2200);
  });

  it("NO_SPLIT: tied players are paid in standings (tiebreak) order, places 1..n", () => {
    const result = calculatePrizes([row("a", 1), row("b", 1), row("c", 1)], prizes, "NO_SPLIT");
    expect(result).toEqual([
      { playerId: "a", place: 1, amount: 1000 },
      { playerId: "b", place: 2, amount: 600 },
      { playerId: "c", place: 3, amount: 400 },
    ]);
  });

  it("a single player takes only the first prize", () => {
    for (const m of ALL) {
      expect(calculatePrizes([row("solo", 1)], prizes, m)).toEqual([{ playerId: "solo", place: 1, amount: 1000 }]);
    }
  });

  it("zero-amount prize rows (trophy only) are listed with 0", () => {
    const result = calculatePrizes([row("a", 1), row("b", 2)], [{ place: 1, amount: 0 }, { place: 2, amount: 0 }], "NO_SPLIT");
    expect(result).toEqual([
      { playerId: "a", place: 1, amount: 0 },
      { playerId: "b", place: 2, amount: 0 },
    ]);
  });

  it("cents survive: 99.99 split two ways gives 50.00 and 49.99 (the odd cent to the first)", () => {
    const result = calculatePrizes([row("a", 1), row("b", 1)], [{ place: 1, amount: 99.99 }], "EQUAL_SPLIT");
    expect(result.map((r) => r.amount)).toEqual([50, 49.99]);
  });

  it("does not mutate the arbiter's prize list", () => {
    const list: PrizeInput[] = [{ place: 2, amount: 5 }, { place: 1, amount: 9 }];
    calculatePrizes([row("a", 1), row("b", 2)], list, "EQUAL_SPLIT");
    expect(list).toEqual([{ place: 2, amount: 5 }, { place: 1, amount: 9 }]);
  });

  it("a 500-player open with 10 prizes pays exactly 10 players when nobody is tied", () => {
    const standings = Array.from({ length: 500 }, (_, i) => row(`p${i}`, i + 1));
    const tenPrizes = Array.from({ length: 10 }, (_, i) => ({ place: i + 1, amount: 100 - i * 10 }));
    for (const m of ALL) {
      const result = calculatePrizes(standings, tenPrizes, m);
      expect(result.map((r) => r.playerId)).toEqual(standings.slice(0, 10).map((s) => s.playerId));
      expect(sum(result)).toBe(550);
    }
  });
});

describe("Hort system and equal split by points (worked by hand)", () => {
  const e = (playerId: string, rank: number, score: number | null, tieGroup?: string): StandingEntry => ({
    playerId,
    rank,
    score,
    ...(tieGroup ? { tieGroup } : {}),
  });

  it("the example of de.wikipedia.org/wiki/Hort-System", () => {
    // 1000/500/350/200/150/100; A,B 8 points, C 7.5, D,E,F 7 points.
    const prizes = [1000, 500, 350, 200, 150, 100].map((amount, i) => ({ place: i + 1, amount }));
    const standings = [e("A", 1, 8), e("B", 2, 8), e("C", 3, 7.5), e("D", 4, 7), e("E", 5, 7), e("F", 6, 7), e("G", 7, 6)];
    expect(calculatePrizes(standings, prizes, "HORT")).toEqual([
      { playerId: "A", place: 1, amount: 875 },
      { playerId: "B", place: 2, amount: 625 },
      { playerId: "C", place: 3, amount: 350 },
      { playerId: "D", place: 4, amount: 175 },
      { playerId: "E", place: 5, amount: 150 },
      { playerId: "F", place: 6, amount: 125 },
    ]);
  });

  it("the same field with EQUAL_SPLIT: 750 / 750, 350, 150 / 150 / 150", () => {
    const prizes = [1000, 500, 350, 200, 150, 100].map((amount, i) => ({ place: i + 1, amount }));
    const standings = [e("A", 1, 8), e("B", 2, 8), e("C", 3, 7.5), e("D", 4, 7), e("E", 5, 7), e("F", 6, 7)];
    expect(calculatePrizes(standings, prizes, "EQUAL_SPLIT").map((r) => r.amount)).toEqual([750, 750, 350, 150, 150, 150]);
  });

  it("HORT: a point group reaching past the last prize shares its pot with every member", () => {
    // Prizes 100/60/40; b, c, d on 4 points (places 2–4, place 4 unpaid).
    // Pot = (60 + 40) / 2 = 50 → 16.66 2/3 each; halves 30 / 20 / 0.
    // b 46.67, c 36.67, d 16.66 (the two odd cents to b and c): 100 paid.
    const prizes = [{ place: 1, amount: 100 }, { place: 2, amount: 60 }, { place: 3, amount: 40 }];
    const result = calculatePrizes([e("a", 1, 5), e("b", 2, 4), e("c", 3, 4), e("d", 4, 4), e("x", 5, 3)], prizes, "HORT");
    expect(result).toEqual([
      { playerId: "a", place: 1, amount: 100 },
      { playerId: "b", place: 2, amount: 46.67 },
      { playerId: "c", place: 3, amount: 36.67 },
      { playerId: "d", place: 4, amount: 16.66 },
    ]);
  });

  it("EQUAL_SPLIT: the same group shares 100 as 33.34 / 33.33 / 33.33", () => {
    const prizes = [{ place: 1, amount: 100 }, { place: 2, amount: 60 }, { place: 3, amount: 40 }];
    const result = calculatePrizes([e("a", 1, 5), e("b", 2, 4), e("c", 3, 4), e("d", 4, 4)], prizes, "EQUAL_SPLIT");
    expect(result.slice(1).map((r) => r.amount)).toEqual([33.34, 33.33, 33.33]);
  });

  it("HORT with a prize gap: the prize-less place adds nothing, its player still gets the pot share", () => {
    // Places 1, 2, 4 paid; b and c on 4 points share places 2–3: pot 200/2 = 100.
    const prizes = [{ place: 1, amount: 300 }, { place: 2, amount: 200 }, { place: 4, amount: 50 }];
    const standings = [e("a", 1, 5), e("b", 2, 4), e("c", 3, 4), e("d", 4, 3), e("x", 5, 2)];
    expect(calculatePrizes(standings, prizes, "HORT")).toEqual([
      { playerId: "a", place: 1, amount: 300 },
      { playerId: "b", place: 2, amount: 150 },
      { playerId: "c", place: 3, amount: 50 },
      { playerId: "d", place: 4, amount: 50 },
    ]);
    expect(calculatePrizes(standings, prizes, "EQUAL_SPLIT").map((r) => r.amount)).toEqual([300, 100, 100, 50]);
  });

  it("HORT: inside a point group, a full tie (shared rank) averages the place-halves", () => {
    // 4 points: b (rank 2), c and d (rank 3, tied on every tiebreak).
    // Prizes 2–4: 300 / 200 / 100 → pot 300 → 100 each.
    // b: 150 + 100 = 250; c, d: (100 + 50) / 2 + 100 = 175.
    const prizes = [{ place: 1, amount: 500 }, { place: 2, amount: 300 }, { place: 3, amount: 200 }, { place: 4, amount: 100 }];
    const result = calculatePrizes([e("a", 1, 6), e("b", 2, 4), e("c", 3, 4), e("d", 3, 4)], prizes, "HORT");
    expect(result.map((r) => [r.playerId, r.place, r.amount])).toEqual([
      ["a", 1, 500],
      ["b", 2, 250],
      ["c", 3, 175],
      ["d", 3, 175],
    ]);
  });

  it("a bracket ranking (no score): only players sharing a rank share (the two semi-final losers)", () => {
    const prizes = [{ place: 1, amount: 400 }, { place: 2, amount: 200 }, { place: 3, amount: 100 }, { place: 4, amount: 50 }];
    const standings = [e("w", 1, null), e("f", 2, null), e("s1", 3, null), e("s2", 3, null)];
    for (const m of ["HORT", "EQUAL_SPLIT"] as const) {
      expect(calculatePrizes(standings, prizes, m).map((r) => r.amount)).toEqual([400, 200, 75, 75]);
    }
  });

  it("a row without a score never pools with a row that has one", () => {
    const prizes = [{ place: 1, amount: 400 }, { place: 2, amount: 200 }];
    expect(calculatePrizes([e("a", 1, null), e("b", 1, 0)], prizes, "EQUAL_SPLIT").map((r) => r.amount)).toEqual([400, 200]);
  });

  it("equal points in two different stages (tieGroup) are not pooled", () => {
    const prizes = [{ place: 1, amount: 400 }, { place: 2, amount: 200 }, { place: 3, amount: 100 }];
    const standings = [e("a", 1, null, "ko"), e("b", 2, 4, "rr"), e("c", 3, 4, "swiss")];
    expect(calculatePrizes(standings, prizes, "HORT").map((r) => r.amount)).toEqual([400, 200, 100]);
    const same = [e("a", 1, null, "ko"), e("b", 2, 4, "swiss"), e("c", 3, 4, "swiss")];
    expect(calculatePrizes(same, prizes, "HORT").map((r) => r.amount)).toEqual([400, 175, 125]);
  });

  it("HORT and EQUAL_SPLIT agree for a player equal on points with nobody", () => {
    const prizes = [{ place: 1, amount: 123.45 }, { place: 2, amount: 67.89 }];
    for (const m of ["HORT", "EQUAL_SPLIT"] as const) {
      expect(calculatePrizes([e("a", 1, 3), e("b", 2, 2)], prizes, m).map((r) => r.amount)).toEqual([123.45, 67.89]);
    }
  });

  it("odd cents in a Hort group go to the higher-placed first", () => {
    // 3 players on equal points share places 1–3 of 10.01 / 0 / 0 (cents 1001).
    // halves 500.5 / 0 / 0 + pot 500.5 / 3 = 166.83 → floors 667, 166, 166 = 999; +1 +1.
    const result = calculatePrizes([e("a", 1, 2), e("b", 2, 2), e("c", 3, 2)], [{ place: 1, amount: 10.01 }], "HORT");
    expect(result.map((r) => r.amount)).toEqual([6.68, 1.67, 1.66]);
    expect(sum(result)).toBe(10.01);
  });

  it("property: for every field the sum paid equals the prizes of the places the field reaches; Hort shares never rise down a group", () => {
    let seed = 7;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let t = 0; t < 300; t++) {
      const n = 1 + Math.floor(rnd() * 12);
      const scores = Array.from({ length: n }, () => Math.floor(rnd() * 4) / 2).sort((a, b) => b - a);
      const standings = scores.map((s, i) => e(`p${i}`, i + 1, s));
      const prizes = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, i) => ({ place: i + 1, amount: Math.round(rnd() * 100000) / 100 }))
        .filter(() => rnd() > 0.2);
      if (prizes.length === 0) continue;
      const cents = (xs: { amount: number }[]) => xs.reduce((acc, x) => acc + Math.round(x.amount * 100), 0);
      const expected = cents(prizes.filter((p) => p.place <= n));
      for (const m of ALL) {
        const result = calculatePrizes(standings, prizes, m);
        expect(cents(result)).toBe(expected);
        expect(new Set(result.map((r) => r.playerId)).size).toBe(result.length);
        for (const r of result) expect(Math.round(r.amount * 100) / 100).toBe(r.amount);
      }
      const hort = calculatePrizes(standings, prizes, "HORT");
      for (let k = 1; k < hort.length; k++) {
        const prev = standings.find((s) => s.playerId === hort[k - 1].playerId)!;
        const cur = standings.find((s) => s.playerId === hort[k].playerId)!;
        if (prev.score === cur.score) {
          // within a point group a higher place never earns less, unless its own prize is smaller
          const pa = prizes.find((p) => p.place === prev.rank)?.amount ?? 0;
          const pb = prizes.find((p) => p.place === cur.rank)?.amount ?? 0;
          if (pa >= pb) expect(hort[k - 1].amount).toBeGreaterThanOrEqual(hort[k].amount);
        }
      }
    }
  });
});
