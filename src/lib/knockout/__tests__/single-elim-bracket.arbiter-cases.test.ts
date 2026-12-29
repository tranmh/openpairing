/**
 * Single-elimination bracket, as the arbiter runs it from round 1 to the
 * final, for every field size 2..33 and a few large ones. The bracket is
 * driven with the library functions exactly as the generator
 * (round-generation/knockout-individual.ts) chains them: seeding →
 * generateBracketFromPlayerIds → resolveByes → generateKoRoundPairings for
 * round 1, then advancePlayers + (bye advancers ∪ winnersBySlot) in slot order
 * for every later round.
 *
 * Expected values come from the standard seeded-bracket rule (seed i meets
 * seed M+1-i in a round of M favourites, byes = nextPow2(N) - N to seeds 1..b,
 * N-1 games to find a champion, ceil(log2 N) rounds), not from the code.
 */
import { describe, expect, it } from "vitest";
import {
  advancePlayers,
  calculateKoRanking,
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  getKoRoundLabel,
  resolveByes,
  resolveKoTotalRounds,
} from "@/lib/knockout";
import type { KoBracketSlot, KoMatch } from "@/lib/knockout";

// ─── Driver ─────────────────────────────────────────────

interface PlayedRound {
  matches: { slot: number; a: string; b: string; winner: string; loser: string }[];
  byes: { slot: number; player: string }[];
}

const seedOf = (id: string) => Number(id.slice(1));
const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i + 1}`);

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Decide = (a: string, b: string, roundIndex: number) => string;
const favourite: Decide = (a, b) => (seedOf(a) < seedOf(b) ? a : b);
const underdog: Decide = (a, b) => (seedOf(a) > seedOf(b) ? a : b);

/** Rows of a round: matches (both sides) and bye rows, in the generator's slot namespace. */
function rowsToRound(matches: KoMatch[], extraByes: { slot: number; player: string }[]) {
  const games = matches.filter((m) => m.blackPlayerId !== null);
  const byes = [
    ...matches.filter((m) => m.blackPlayerId === null).map((m) => ({ slot: m.slotNumber, player: m.whitePlayerId })),
    ...extraByes,
  ];
  return { games, byes };
}

function runBracket(
  playerIds: string[],
  decide: Decide,
  opts: { withdrawAfterRound?: Record<number, string[]> } = {},
): { rounds: PlayedRound[]; champion: string | null } {
  const rounds: PlayedRound[] = [];
  const withdrawn = new Set<string>();

  const r1Slots = generateBracketFromPlayerIds(playerIds);
  const { playableSlots, byeAdvancers } = resolveByes(r1Slots);
  let current = rowsToRound(
    generateKoRoundPairings(playableSlots, 1).matches,
    byeAdvancers.map((b) => ({ slot: b.slotNumber, player: b.playerId! })),
  );

  for (let roundIndex = 0; roundIndex < 20; roundIndex++) {
    const results = current.games.map((g) => {
      const w = decide(g.whitePlayerId, g.blackPlayerId!, roundIndex);
      return {
        slotNumber: g.slotNumber,
        playerAId: g.whitePlayerId,
        playerBId: g.blackPlayerId!,
        playerAScore: w === g.whitePlayerId ? 1 : 0,
        playerBScore: w === g.whitePlayerId ? 0 : 1,
      };
    });
    const adv = advancePlayers(results);
    expect(adv.tiedMatches).toEqual([]);
    rounds.push({
      matches: results.map((r) => {
        const winner = r.playerAScore > r.playerBScore ? r.playerAId : r.playerBId;
        return { slot: r.slotNumber, a: r.playerAId, b: r.playerBId, winner, loser: winner === r.playerAId ? r.playerBId : r.playerAId };
      }),
      byes: current.byes,
    });
    for (const id of opts.withdrawAfterRound?.[roundIndex + 1] ?? []) withdrawn.add(id);

    const advancers = [
      ...current.byes.map((b) => ({ id: b.player, slot: b.slot })),
      ...adv.winnersBySlot.map((w) => ({ id: w.winnerId, slot: w.slotNumber })),
    ].sort((x, y) => x.slot - y.slot);
    const nextSlots: KoBracketSlot[] = advancers.map((a, i) => ({
      slotNumber: i + 1,
      playerId: withdrawn.has(a.id) ? null : a.id,
      seed: 0,
    }));
    const live = nextSlots.filter((s) => s.playerId !== null);
    if (live.length <= 1) return { rounds, champion: live[0]?.playerId ?? null };
    current = rowsToRound(generateKoRoundPairings(nextSlots, 1).matches, []);
  }
  throw new Error("bracket did not finish");
}

const ceilLog2 = (n: number) => Math.ceil(Math.log2(n));
const pow2 = (n: number) => 2 ** ceilLog2(n);

const SIZES = [...Array.from({ length: 32 }, (_, i) => i + 2), 48, 63, 64, 65, 100, 128, 255, 500];

// ─── Favourites always win ──────────────────────────────

describe.each(SIZES)("N = %i entrants, the favourite wins every match", (n) => {
  const field = ids(n);
  const { rounds, champion } = runBracket(field, favourite);
  const byes = pow2(n) - n;

  it(`round 1: ${byes} byes go to seeds 1..${byes}, and seed i meets seed ${pow2(n)}+1-i`, () => {
    const r1 = rounds[0];
    expect(r1.byes.map((b) => seedOf(b.player)).sort((x, y) => x - y)).toEqual(
      Array.from({ length: byes }, (_, i) => i + 1),
    );
    expect(r1.matches).toHaveLength(n - pow2(n) / 2);
    for (const m of r1.matches) {
      expect(seedOf(m.a) + seedOf(m.b)).toBe(pow2(n) + 1);
      // The better seed is slot A (white in game 1).
      expect(seedOf(m.a)).toBeLessThan(seedOf(m.b));
    }
  });

  it(`takes ${ceilLog2(n)} rounds and ${n - 1} games; seed 1 is champion, seed 2 the finalist`, () => {
    expect(rounds).toHaveLength(ceilLog2(n));
    expect(rounds.reduce((s, r) => s + r.matches.length, 0)).toBe(n - 1);
    expect(champion).toBe("s1");
    const final = rounds[rounds.length - 1];
    expect(final.matches).toHaveLength(1);
    expect(final.byes).toHaveLength(0);
    expect(new Set([final.matches[0].a, final.matches[0].b])).toEqual(new Set(["s1", "s2"]));
  });

  it("from round 2 on: the M favourites left meet as i vs M+1-i (no re-seeding needed, bracket keeps it)", () => {
    for (let r = 1; r < rounds.length; r++) {
      const m = pow2(n) / 2 ** r;
      expect(rounds[r].byes).toHaveLength(0);
      expect(rounds[r].matches).toHaveLength(m / 2);
      for (const match of rounds[r].matches) {
        expect(seedOf(match.a) + seedOf(match.b)).toBe(m + 1);
      }
    }
  });

  it("the ranking bands: champion 1, finalist 2, semi-final losers 3, quarter-final losers 5, …", () => {
    const ranking = calculateKoRanking(
      rounds.map((r, i) => ({ roundIndex: i, losers: r.matches.map((m) => m.loser) })),
      champion,
    );
    expect(ranking).toHaveLength(n);
    const rankOf = new Map(ranking.map((e) => [e.playerId, e.rank]));
    // With favourites always winning, seed s is eliminated in the round with
    // pow2(s) - … : seed 2 → 2, seeds 3-4 → 3, seeds 5-8 → 5, seeds 9-16 → 9.
    for (const id of field) {
      const s = seedOf(id);
      const expected = s === 1 ? 1 : s === 2 ? 2 : pow2(s) / 2 + 1;
      expect(rankOf.get(id)).toBe(expected);
    }
  });

  it("the total-round count resolves the same from the round-1 slots and from the field size", () => {
    const r1 = rounds[0];
    expect(resolveKoTotalRounds({ roundOnePairingCount: r1.matches.length, roundOneByeCount: r1.byes.length })).toBe(
      ceilLog2(n),
    );
    expect(resolveKoTotalRounds({ activePlayerCount: n })).toBe(ceilLog2(n));
    // A persisted value wins over both.
    expect(resolveKoTotalRounds({ persisted: 7, roundOnePairingCount: 1, activePlayerCount: n })).toBe(7);
  });
});

// ─── Random results: the bracket is a fixed tree ────────

describe.each([2, 3, 5, 6, 7, 9, 11, 12, 13, 17, 23, 31, 33, 64, 97])(
  "N = %i entrants, seeded random results",
  (n) => {
    const rand = mulberry32(1000 + n);
    const { rounds, champion } = runBracket(ids(n), (a, b) => (rand() < 0.5 ? a : b));

    it("every entrant is seated once per round, loses at most once, and only the champion never loses", () => {
      const lost = new Map<string, number>();
      for (const r of rounds) {
        const seated = [...r.matches.flatMap((m) => [m.a, m.b]), ...r.byes.map((b) => b.player)];
        expect(new Set(seated).size).toBe(seated.length);
        for (const m of r.matches) lost.set(m.loser, (lost.get(m.loser) ?? 0) + 1);
      }
      expect(lost.size).toBe(n - 1);
      expect([...lost.values()].every((c) => c === 1)).toBe(true);
      expect(champion).not.toBeNull();
      expect(lost.has(champion!)).toBe(false);
    });

    it("round r+1 slot k is fed exactly by the survivors of round r slots 2k-1 and 2k", () => {
      for (let r = 1; r < rounds.length; r++) {
        const survivorBySlot = new Map<number, string>();
        for (const m of rounds[r - 1].matches) survivorBySlot.set(m.slot, m.winner);
        for (const b of rounds[r - 1].byes) survivorBySlot.set(b.slot, b.player);
        for (const m of rounds[r].matches) {
          expect([m.a, m.b].sort()).toEqual(
            [survivorBySlot.get(2 * m.slot - 1), survivorBySlot.get(2 * m.slot)].sort(),
          );
        }
      }
    });

    it(`still takes exactly ${ceilLog2(n)} rounds (the bracket shape does not depend on the results)`, () => {
      expect(rounds).toHaveLength(ceilLog2(n));
      // Only round 1 can carry byes when nobody withdraws.
      for (const r of rounds.slice(1)) expect(r.byes).toHaveLength(0);
    });
  },
);

// ─── Underdogs always win ───────────────────────────────

describe.each([2, 3, 4, 5, 6, 7, 8, 9, 15, 16, 17, 33])("N = %i, every upset happens", (n) => {
  it(`the lowest seed s${n} is champion (it is the underdog in every match it plays)`, () => {
    const { rounds, champion } = runBracket(ids(n), underdog);
    expect(champion).toBe(`s${n}`);
    expect(rounds).toHaveLength(ceilLog2(n));
  });
});

// ─── Top seeds stay apart ───────────────────────────────

describe.each([4, 5, 7, 8, 12, 16, 24, 32])("N = %i: seeds that must not meet early", (n) => {
  it("seeds 1 and 2 are in opposite halves; seeds 1-4 in four different quarters", () => {
    const slots = generateBracketFromPlayerIds(ids(n));
    const size = slots.length;
    const posOf = (seed: number) => slots.findIndex((s) => s.seed === seed);
    const half = (seed: number) => Math.floor(posOf(seed) / (size / 2));
    expect(half(1)).not.toBe(half(2));
    if (size >= 8) {
      const quarter = (seed: number) => Math.floor(posOf(seed) / (size / 4));
      expect(new Set([1, 2, 3, 4].map(quarter)).size).toBe(4);
    }
  });
});

// ─── Withdrawals between rounds (walkovers) ─────────────

describe("withdrawals inside a single-elimination bracket", () => {
  it("8 entrants: seed 1 withdraws after round 1 → seed 4 reaches the final by a walkover in round 2", () => {
    const { rounds, champion } = runBracket(ids(8), favourite, { withdrawAfterRound: { 1: ["s1"] } });
    expect(rounds[1].byes).toEqual([{ slot: 1, player: "s4" }]);
    expect(rounds[1].matches.map((m) => [m.a, m.b])).toEqual([["s2", "s3"]]);
    expect(rounds[2].matches.map((m) => [m.a, m.b])).toEqual([["s4", "s2"]]);
    expect(champion).toBe("s2");
    expect(rounds).toHaveLength(3);
  });

  it("4 entrants: a semi-final winner withdraws → no final is paired, the other finalist is champion", () => {
    const { rounds, champion } = runBracket(ids(4), favourite, { withdrawAfterRound: { 1: ["s1"] } });
    expect(rounds).toHaveLength(1);
    expect(champion).toBe("s2");
  });

  it("4 entrants: both semi-final winners withdraw → nobody is left to play, no champion", () => {
    const { rounds, champion } = runBracket(ids(4), favourite, { withdrawAfterRound: { 1: ["s1", "s2"] } });
    expect(rounds).toHaveLength(1);
    expect(champion).toBeNull();
  });

  it("8 entrants: both survivors of one half withdraw after round 1 → the other half's final is the decider", () => {
    // After R1: s1, s4 (top half), s2, s3 (bottom half). s2 and s3 withdraw.
    const { rounds, champion } = runBracket(ids(8), favourite, { withdrawAfterRound: { 1: ["s2", "s3"] } });
    expect(rounds[1].matches.map((m) => [m.a, m.b])).toEqual([["s1", "s4"]]);
    // Slot 2 of round 2 has nobody: no row at all, not a bye.
    expect(rounds[1].byes).toEqual([]);
    expect(champion).toBe("s1");
    expect(rounds).toHaveLength(2);
  });

  it("16 entrants: three of the four quarter-final winners withdraw → the fourth is champion without a semi-final game", () => {
    const { rounds, champion } = runBracket(ids(16), favourite, { withdrawAfterRound: { 2: ["s1", "s2", "s3"] } });
    // Round 1 = last 16, round 2 = quarter-finals; the semi-finals are never paired.
    expect(rounds).toHaveLength(2);
    expect(champion).toBe("s4");
  });

  it("6 entrants: a bye holder (seed 1) withdraws before round 2 → the round-1 winner it would meet walks over", () => {
    // R1: s1 bye, s4-s5, s2 bye, s3-s6 → s4, s3 win. s1 withdraws after R1.
    const { rounds, champion } = runBracket(ids(6), favourite, { withdrawAfterRound: { 1: ["s1"] } });
    expect(rounds[1].byes).toEqual([{ slot: 1, player: "s4" }]);
    expect(rounds[1].matches.map((m) => [m.a, m.b])).toEqual([["s2", "s3"]]);
    expect(rounds[2].matches.map((m) => [m.a, m.b])).toEqual([["s4", "s2"]]);
    expect(champion).toBe("s2");
  });
});

// ─── Round labels the arbiter reads ─────────────────────

describe("round labels across the bracket", () => {
  const t = (key: string, params?: Record<string, string | number | Date>) =>
    params ? `${key}:${JSON.stringify(params)}` : key;

  it.each([
    [2, ["roundLabel.final"]],
    [3, ["roundLabel.semiFinal", "roundLabel.final"]],
    [5, ["roundLabel.quarterFinal", "roundLabel.semiFinal", "roundLabel.final"]],
    [9, ['roundLabel.roundOf:{"n":16}', "roundLabel.quarterFinal", "roundLabel.semiFinal", "roundLabel.final"]],
    [33, ['roundLabel.roundOf:{"n":64}', 'roundLabel.roundOf:{"n":32}', 'roundLabel.roundOf:{"n":16}', "roundLabel.quarterFinal", "roundLabel.semiFinal", "roundLabel.final"]],
  ] as const)("%i entrants: rounds are labelled %j", (n, labels) => {
    const total = resolveKoTotalRounds({ activePlayerCount: n });
    expect(Array.from({ length: total }, (_, i) => getKoRoundLabel(i, total, t))).toEqual(labels);
  });
});
