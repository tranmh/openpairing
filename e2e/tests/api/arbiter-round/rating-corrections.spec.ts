import { Client } from "pg";
import { readFileSync } from "fs";
import { resolve } from "path";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { PlayerBuilder, generatePlayers } from "../../../data/player-builder";
import { uniqueId } from "../../../helpers/unique-id";
import {
  insertRatingList,
  deleteRatingList,
} from "../../../helpers/rating-list-fixture";
import { resetRateLimitsByPrefix } from "../../../helpers/player-journey";
import { getAuditEvents } from "../../../helpers/db-admin";

/**
 * Arbiter feedback items 6 + 8 (docs/plans/arbiter-feedback-round.md):
 *
 *  6. A national (DWZ) rating list carries one row PER CLUB MEMBERSHIP, so a
 *     person with a passive old-club row and an active new-club row shares
 *     the same `pkz`. Both the arbiter-side `update-ratings` refresh
 *     (src/app/api/tournaments/[id]/players/update-ratings/route.ts) and the
 *     public self-registration DWZ search
 *     (src/app/api/public/dwz/search/route.ts →
 *     src/lib/rating-lists/dwz-search.ts) must resolve to the ACTIVE
 *     membership's club, never the passive one.
 *
 *  8. A manual rating edit normally never touches the frozen Tournament-DWZ
 *     snapshot (`ratingNationalAtStart` / `ratingInternationalAtStart`) once
 *     R1 has fired — that invariant is pinned by
 *     e2e/tests/operations/mid-tournament-rating-edit.spec.ts and we do not
 *     duplicate it here. `refreezeAtStart: true` is the arbiter's explicit
 *     escape hatch for a Start rating that was stamped wrong (typically a
 *     late entry whose snapshot came from a stale rating-list value) — it
 *     overwrites atStart with the corrected live rating and is audited via
 *     RATING_UPDATED_MANUALLY (src/app/api/tournaments/[id]/players/[playerId]/route.ts).
 */

/** Local DB helper: `getAuditEvents` (e2e/helpers/db-admin.ts) intentionally
 *  doesn't select the `payload` JSON column, so it can't distinguish which
 *  of several RATING_UPDATED_MANUALLY rows belongs to which player, nor
 *  assert on the `refreezeAtStart` / `atStart` marker inside it. We read the
 *  payload directly here, mirroring the readDatabaseUrl() pattern already
 *  used in e2e/helpers/rating-list-fixture.ts and e2e/helpers/player-journey.ts. */
function readDatabaseUrl(): string | null {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const envText = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    for (const line of envText.split("\n")) {
      const m = line.match(/^DATABASE_URL=(.*)$/);
      if (m) return m[1].replace(/^"|"$/g, "");
    }
  } catch {
    // ignore
  }
  return null;
}

async function getAuditPayloads(
  tournamentId: string,
  type: string,
): Promise<Array<Record<string, unknown>>> {
  const url = readDatabaseUrl();
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const res = await client.query(
      `SELECT payload FROM "TournamentAuditEvent"
       WHERE "tournamentId" = $1 AND type::text = $2
       ORDER BY "createdAt" ASC`,
      [tournamentId, type],
    );
    return res.rows.map((r) => r.payload as Record<string, unknown>);
  } finally {
    await client.end();
  }
}

test.describe("Item 6 — active club membership wins", () => {
  test.describe.configure({ mode: "serial" });

  // One person (pkz), two club memberships. The DSB membership number
  // (nationalId, "ZPS-MglNr") is PER CLUB — the two rows must carry distinct
  // nationalIds (a unique constraint on (ratingListId, nationalId) enforces
  // this); only the pkz ties them to the same human.
  const pkz = `77${uniqueId()}`;
  const passiveNationalId = `${pkz}P`;
  const activeNationalId = `${pkz}A`;
  const personName = `ZZ E2E Membership ${uniqueId()}`;
  const passiveClub = "ZZ E2E Passiv-Verein";
  const activeClub = "ZZ E2E Aktiv-Verein";
  // Equal rating on both rows so which physical row `update-ratings`
  // resolves for the RATING value is irrelevant to the assertions below —
  // only the club resolution (which always cross-checks by pkz,
  // independent of row order) is item 6's actual subject.
  const listedRating = 1800;
  let ratingListId: string;

  test.beforeAll(async () => {
    ratingListId = await insertRatingList({
      type: "DWZ",
      // The public DWZ search serves the newest complete list
      // (src/lib/rating-lists/dwz-search.ts): dated ahead, this fixture is
      // the served one for the describe's lifetime, whatever the database
      // holds (a real list from the startup sync, other specs' fixtures).
      importedAt: new Date(Date.now() + 24 * 3600 * 1000),
      entries: [
        {
          name: personName,
          rating: listedRating,
          nationalId: passiveNationalId,
          pkz,
          club: passiveClub,
          membershipActive: false,
        },
        {
          name: personName,
          rating: listedRating,
          nationalId: activeNationalId,
          pkz,
          club: activeClub,
          membershipActive: true,
        },
      ],
    });
  });

  test.afterAll(async () => {
    await deleteRatingList(ratingListId);
  });

  test("update-ratings stamps the ACTIVE membership's club, not the passive one", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    // Player carries the DSB membership number (nationalId) the DWZ list
    // entries match on. Club starts empty — the update should fill it in.
    // Deliberately match the PASSIVE membership row — the whole point of
    // item 6 is that the club must still come from the pkz-sibling with
    // membershipActive=true, not from the row the nationalId matched.
    const player = await driver.addPlayer(tournament.id, {
      ...PlayerBuilder.create(1).withName(personName).withRating(1500).build(),
      nationalId: passiveNationalId,
    });

    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/players/update-ratings`,
      { ratingListId },
    );
    expect(res.status).toBe(200);
    const body = res.body as { updated: number; total: number };
    expect(body.updated).toBe(1);
    expect(body.total).toBe(1);

    const players = await driver.getPlayers(tournament.id);
    const updated = players.find((p) => p.id === player.id);
    expect(updated?.club).toBe(activeClub);
    expect(updated?.ratingNational).toBe(listedRating);
  });

  test("public DWZ search never returns two rows for the same person (pkz dedupe)", async ({
    request,
  }) => {
    // The search serves the newest complete DWZ list — this describe's
    // fixture (dated ahead, see beforeAll). It once served whichever list
    // `findFirst` met first and the spec searched "*mann" in it: on a database
    // without the real DSB list (the dev server's startup sync not finished)
    // or with another spec's fixture first, that found nothing (flaky). The
    // fixture person has two club memberships under one pkz: one row comes
    // back, with the ACTIVE club (the pre-fix behavior showed one row per
    // club membership).
    await resetRateLimitsByPrefix("dwz-search:");

    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const res = await request.get(
      `${baseUrl}/api/public/dwz/search?q=${encodeURIComponent(`*${personName.slice("ZZ E2E ".length)}`)}`,
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.available).toBe(true);

    const rows = body.players as Array<{ pkz: string | null; club: string }>;
    expect(rows.length).toBeGreaterThan(0);
    const pkzs = rows.map((p) => p.pkz).filter((k): k is string => !!k);
    expect(new Set(pkzs).size).toBe(pkzs.length);
    expect(rows).toEqual([expect.objectContaining({ pkz, club: activeClub })]);
  });
});

test.describe("Item 8 — manual rating correction re-freeze", () => {
  test("refreezeAtStart overwrites ratingNationalAtStart; default edit leaves it untouched", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));
    // R1 fires the tournament-start snapshot freeze.
    await driver.generateRound(tournament.id);

    const before = await driver.getPlayers(tournament.id);
    expect(before).toHaveLength(8);
    for (const p of before) {
      expect(p.ratingNationalAtStart).toBe(p.ratingNational);
    }

    // --- Target A: a late-entry correction — the frozen Start rating was
    // wrong, the arbiter fixes it with the explicit re-freeze flag. ---
    const targetA = before[0];
    const correctedRating = (targetA.ratingNational as number) + 60;
    await driver.updatePlayer(tournament.id, targetA.id, {
      name: targetA.name,
      ratingNational: correctedRating,
      ratingInternational: targetA.ratingInternational,
      refreezeAtStart: true,
    });

    const afterA = await driver.getPlayers(tournament.id);
    const updatedA = afterA.find((p) => p.id === targetA.id);
    expect(updatedA?.ratingNational).toBe(correctedRating);
    expect(updatedA?.ratingNationalAtStart).toBe(correctedRating);

    // --- Target B: an ordinary live-rating bump, no flag — atStart must
    // stay put. Complements (does not duplicate) the pinned assertion in
    // e2e/tests/operations/mid-tournament-rating-edit.spec.ts. ---
    const targetB = before[1];
    const bumpedRating = (targetB.ratingNational as number) + 60;
    await driver.updatePlayer(tournament.id, targetB.id, {
      name: targetB.name,
      ratingNational: bumpedRating,
      ratingInternational: targetB.ratingInternational,
    });

    const afterB = await driver.getPlayers(tournament.id);
    const updatedB = afterB.find((p) => p.id === targetB.id);
    expect(updatedB?.ratingNational).toBe(bumpedRating);
    expect(updatedB?.ratingNationalAtStart).toBe(targetB.ratingNationalAtStart);

    // --- Audit: RATING_UPDATED_MANUALLY fired for both edits (roundCount>0
    // gates it), and only target A's payload carries the refreezeAtStart
    // marker + atStart diff. ---
    const events = await getAuditEvents(tournament.id, "RATING_UPDATED_MANUALLY");
    expect(events.length).toBeGreaterThanOrEqual(2);
    for (const event of events) {
      expect(event.actorUserId).toBeTruthy();
    }

    const payloads = await getAuditPayloads(tournament.id, "RATING_UPDATED_MANUALLY");
    const payloadA = payloads.find((p) => p.playerId === targetA.id) as
      | {
          playerId: string;
          refreezeAtStart?: boolean;
          atStart?: { ratingNationalAtStart?: { old: number | null; new: number } };
        }
      | undefined;
    const payloadB = payloads.find((p) => p.playerId === targetB.id) as
      | { playerId: string; refreezeAtStart?: boolean }
      | undefined;

    expect(payloadA).toBeDefined();
    expect(payloadA?.refreezeAtStart).toBe(true);
    expect(payloadA?.atStart?.ratingNationalAtStart?.new).toBe(correctedRating);

    expect(payloadB).toBeDefined();
    expect(payloadB?.refreezeAtStart).toBeUndefined();
  });
});
