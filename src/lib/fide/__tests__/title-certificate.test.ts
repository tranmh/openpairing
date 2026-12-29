// src/lib/fide/__tests__/title-certificate.test.ts
import { describe, it, expect } from "vitest";
import {
  buildTitleCertificates,
  type CertificatePlayer,
  type CertificateRound,
} from "../title-certificate";

const FEDS = ["GER", "USA", "FRA", "ESP", "ITA", "NOR", "POL"];

/** Hero + 7 IM opponents (rated 2400, distinct federations). */
function makePlayers(): CertificatePlayer[] {
  const hero: CertificatePlayer = {
    id: "hero",
    name: "Hero, Test",
    fideId: "1234567",
    federation: "GER",
    title: null,
    ratingInternational: 2300,
    birthDate: new Date("2000-01-01"),
    sex: null, // male → eligible for GM/IM
  };
  const opponents: CertificatePlayer[] = FEDS.map((fed, i) => ({
    id: `opp${i + 1}`,
    name: `Opponent ${i + 1}`,
    fideId: `200000${i + 1}`,
    federation: fed,
    title: "IM",
    ratingInternational: 2400,
    birthDate: null,
    sex: null,
  }));
  return [hero, ...opponents];
}

/** Hero is White every round; wins r1-5, loses r6-7 → 5/7. */
function makeRounds(): CertificateRound[] {
  return FEDS.map((_, i) => ({
    roundNumber: i + 1,
    pairings: [
      {
        whitePlayerId: "hero",
        blackPlayerId: `opp${i + 1}`,
        result: i < 5 ? "WHITE_WIN" : "BLACK_WIN",
      },
    ],
  }));
}

describe("buildTitleCertificates", () => {
  it("produces a certificate for an IM-norm achiever", () => {
    const certs = buildTitleCertificates(makePlayers(), makeRounds());
    expect(certs).toHaveLength(1);

    const cert = certs[0];
    expect(cert.playerId).toBe("hero");
    expect(cert.gameCount).toBe(7);
    expect(cert.games).toHaveLength(7);
    expect(cert.score).toBe(5);
    expect(cert.averageOpponentRating).toBe(2400);

    const norms = cert.achievedNorms.map((n) => n.normType);
    expect(norms).toContain("IM");
    // 7 games < 9 → no GM norm
    expect(norms).not.toContain("GM");

    const im = cert.achievedNorms.find((n) => n.normType === "IM")!;
    expect(im.requiredPerformance).toBe(2450);
    expect(im.performanceRating).toBeGreaterThanOrEqual(2450);
  });

  it("records per-game opponent details in round order", () => {
    const cert = buildTitleCertificates(makePlayers(), makeRounds())[0];
    const first = cert.games[0];
    expect(first.round).toBe(1);
    expect(first.color).toBe("white");
    expect(first.opponentName).toBe("Opponent 1");
    expect(first.opponentTitle).toBe("IM");
    expect(first.opponentRating).toBe(2400);
    expect(first.score).toBe(1);
    expect(cert.games[5].score).toBe(0); // round 6 loss
    expect(cert.games.map((g) => g.round)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("excludes players who did not achieve a norm", () => {
    // Opponents play a single game each → fail the minimum-games requirement.
    const certs = buildTitleCertificates(makePlayers(), makeRounds());
    expect(certs.every((c) => c.playerId === "hero")).toBe(true);
  });

  it("ignores forfeits and byes when counting rated games", () => {
    const players: CertificatePlayer[] = [
      {
        id: "hero",
        name: "Hero",
        fideId: null,
        federation: "GER",
        title: null,
        ratingInternational: 2300,
        birthDate: null,
        sex: null,
      },
      {
        id: "opp1",
        name: "Opp",
        fideId: null,
        federation: "USA",
        title: "GM",
        ratingInternational: 2600,
        birthDate: null,
        sex: null,
      },
    ];
    const rounds: CertificateRound[] = [
      { roundNumber: 1, pairings: [{ whitePlayerId: "hero", blackPlayerId: null, result: "BYE" }] },
      { roundNumber: 2, pairings: [{ whitePlayerId: "hero", blackPlayerId: "opp1", result: "WHITE_WIN_FORFEIT" }] },
    ];
    // No rated games at all → nobody achieves a norm.
    expect(buildTitleCertificates(players, rounds)).toHaveLength(0);
  });

  it("counts games against a withdrawn (inactive) opponent", () => {
    // opp7 withdrew after round 7; the game was played and is norm-relevant.
    const players = makePlayers().map((p) =>
      p.id === "opp7" ? { ...p, active: false } : { ...p, active: true },
    );
    const certs = buildTitleCertificates(players, makeRounds());
    expect(certs).toHaveLength(1);
    expect(certs[0]!.gameCount).toBe(7);
    expect(certs[0]!.games.map((g) => g.opponentName)).toContain("Opponent 7");
  });

  it("still certifies a player who withdrew after achieving the norm", () => {
    const players = makePlayers().map((p) =>
      p.id === "hero" ? { ...p, active: false } : p,
    );
    const certs = buildTitleCertificates(players, makeRounds());
    expect(certs.map((c) => c.playerId)).toEqual(["hero"]);
  });

  it("returns an empty list when no rounds have been played", () => {
    expect(buildTitleCertificates(makePlayers(), [])).toEqual([]);
  });
});
