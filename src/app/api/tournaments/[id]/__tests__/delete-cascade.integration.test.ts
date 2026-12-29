/**
 * Integration regression for the tournament-delete 500.
 *
 * Deleting a tournament cascades to its Players; before the fix the
 * Pairing.whitePlayerId / BoardPairing.whitePlayerId foreign keys were
 * ON DELETE RESTRICT, so PostgreSQL rejected the player deletion and the
 * endpoint returned 500. Both white-player FKs are now ON DELETE CASCADE.
 *
 * Hits a real Postgres — runs only under `npm run test:integration` and is
 * skipped when DATABASE_URL is absent.
 */
import { describe, it, expect } from "vitest";
import { db } from "@/lib/db";

const RUN = !!process.env.DATABASE_URL;

describe.skipIf(!RUN)("DELETE tournament cascades to players + pairings", () => {
  it("removes a tournament that has rounds and pairings without an FK error", async () => {
    const user = await db.user.findFirst({ select: { id: true } });
    if (!user) {
      // No user to own the tournament — nothing to assert in this environment.
      return;
    }

    const slug = `zz-del-cascade-${Math.floor(performance.now())}`;
    const t = await db.tournament.create({
      data: {
        name: "ZZ delete-cascade regression",
        type: "SWISS",
        rounds: 1,
        publicSlug: slug,
        createdBy: { connect: { id: user.id } },
      },
    });
    const p1 = await db.player.create({
      data: { tournamentId: t.id, name: "Probe A", startingRank: 1 },
    });
    const p2 = await db.player.create({
      data: { tournamentId: t.id, name: "Probe B", startingRank: 2 },
    });
    const round = await db.round.create({
      data: { tournamentId: t.id, roundNumber: 1, status: "COMPLETED" },
    });
    await db.pairing.create({
      data: {
        roundId: round.id,
        boardNumber: 1,
        whitePlayerId: p1.id,
        blackPlayerId: p2.id,
        result: "WHITE_WIN",
      },
    });

    // The actual regression: this must not throw an FK constraint violation.
    await expect(
      db.tournament.delete({ where: { id: t.id } }),
    ).resolves.toBeTruthy();

    // Children are gone — no orphaned players or pairings.
    expect(await db.player.count({ where: { tournamentId: t.id } })).toBe(0);
    expect(await db.pairing.count({ where: { roundId: round.id } })).toBe(0);
  });
});
