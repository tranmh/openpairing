import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { PlayerBuilder, generatePlayers } from "../../../data/player-builder";
import { getAuditEvents, getUserIdByEmail } from "../../../helpers/db-admin";
import type { PlayerData } from "../../../drivers/tournament-driver";

/**
 * Arbiter feedback items 2 & 3 (docs/plans/arbiter-feedback-round.md):
 *
 *   2. Random starting-rank shuffle — a deliberate, non-FIDE-conform
 *      danger-zone action (src/app/api/tournaments/[id]/players/resort/
 *      route.ts, mode: "RANDOM"). It still trips the R1 preflight
 *      (src/lib/pairing/preflight-sort-check.ts) so generating round 1
 *      requires an explicit "continue anyway" (`?force=1`).
 *
 *   3. FIDE Rapid/Blitz seeding precedence — `INT_THEN_NAT_RATING`
 *      (src/lib/player-sorting.ts) is a PER-PLAYER coalesce (own Elo if
 *      present, else own DWZ), not a two-key sort that buckets every
 *      Elo-less player below every Elo holder. A strong DWZ-only player
 *      must still outrank a weak Elo holder.
 *
 * Complements e2e/tests/operations/mid-tournament-rating-edit.spec.ts,
 * which already covers the confirmSlug danger-zone gate for the default
 * RATING mode end-to-end — this file focuses on RANDOM mode and the FIDE
 * coalesce precedence, which that spec doesn't touch.
 */

/** True iff `ranks` is exactly the set {1..n}, each appearing once. */
function isPermutationOf(ranks: number[], n: number): boolean {
  if (ranks.length !== n) return false;
  const sorted = [...ranks].sort((a, b) => a - b);
  return sorted.every((r, i) => r === i + 1);
}

test.describe("Random starting-rank shuffle (arbiter feedback item 2)", () => {
  test("RANDOM mode reorders the same 12 players into a valid permutation, no confirmSlug needed pre-R1", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    // generatePlayers() gives strictly descending ratingNational, so the
    // bulk-insert order (which addPlayersBulk preserves 1:1 into
    // startingRank) already happens to be rating-sorted before any resort.
    await driver.addPlayersBulk(tournament.id, generatePlayers(12));
    const before = await driver.getPlayers(tournament.id);
    const beforeIds = before.map((p) => p.id).sort();

    // Tournament is still SETUP (no rounds) — isMidTournament is false in
    // the route, so the confirmSlug danger-zone gate does not apply yet.
    // A 12-element Fisher–Yates shuffle can (vanishingly rarely, 1/12! ≈
    // 2e-9) land back on the identity permutation; retry once instead of
    // asserting on a single draw.
    let after: PlayerData[] = [];
    let orderChanged = false;
    for (let attempt = 0; attempt < 2 && !orderChanged; attempt++) {
      const res = await driver.rawRequest(
        "POST",
        `/api/tournaments/${tournament.id}/players/resort`,
        { mode: "RANDOM" },
      );
      expect(res.status).toBe(200);
      after = res.body as PlayerData[];
      orderChanged =
        after.map((p) => p.id).join(",") !== before.map((p) => p.id).join(",");
    }

    // Same 12 players, ranks are exactly a permutation of 1..12.
    expect(after.map((p) => p.id).sort()).toEqual(beforeIds);
    expect(isPermutationOf(after.map((p) => p.startingRank), 12)).toBe(true);
    expect(orderChanged).toBe(true);
  });

  test("an unrecognized mode value fails closed to the deterministic RATING sort", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(6));

    // Route: `mode = body.mode === "RANDOM" ? "RANDOM" : "RATING"` — any
    // value other than the exact literal "RANDOM" (typo, wrong case,
    // garbage, missing) silently falls back to the safe deterministic
    // RATING sort. It must NOT 400 and must NOT shuffle.
    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/players/resort`,
      { mode: "RaNdOm-ish" },
    );
    expect(res.status).toBe(200);
    const sorted = (res.body as PlayerData[]).slice().sort(
      (a, b) => a.startingRank - b.startingRank,
    );

    // Default sortingDisplay is NATIONAL_RATING; generatePlayers() ratings
    // are strictly descending, so a genuine RATING sort must reproduce
    // that exact descending order by startingRank.
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i - 1].ratingNational as number).toBeGreaterThanOrEqual(
        sorted[i].ratingNational as number,
      );
    }
  });

  test("a random shuffle trips the R1 preflight (409 PARTICIPANTS_NOT_SORTED); force=1 overrides it", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(12));

    // Reshuffle until the result is provably NOT rating-sorted, so the
    // preflight check is guaranteed to fire (guards against the
    // astronomically unlikely case the shuffle lands on a sorted order).
    let isUnsorted = false;
    for (let attempt = 0; attempt < 5 && !isUnsorted; attempt++) {
      const res = await driver.rawRequest(
        "POST",
        `/api/tournaments/${tournament.id}/players/resort`,
        { mode: "RANDOM" },
      );
      expect(res.status).toBe(200);
      const byRank = (res.body as PlayerData[])
        .slice()
        .sort((a, b) => a.startingRank - b.startingRank);
      isUnsorted = byRank.some(
        (p, i) =>
          i > 0 &&
          (byRank[i - 1].ratingNational as number) < (p.ratingNational as number),
      );
    }
    expect(isUnsorted).toBe(true);

    const blocked = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`,
    );
    expect(blocked.status).toBe(409);
    expect((blocked.body as { code?: string }).code).toBe(
      "PARTICIPANTS_NOT_SORTED",
    );

    // Explicit "continue anyway" — force=1 skips the preflight and pairs
    // round 1 against the deliberately shuffled starting order.
    const forced = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds?force=1`,
    );
    expect(forced.status).toBe(201);
    expect((forced.body as { roundNumber: number }).roundNumber).toBe(1);
  });

  test("mid-tournament RANDOM resort (with confirmSlug) logs a STARTING_RANK_REGENERATED audit event", async ({
    driver,
    arbiter,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));
    await driver.resortPlayers(tournament.id); // pre-R1 RATING sort, no confirmSlug needed
    await driver.generateRound(tournament.id); // round 1 now exists -> isMidTournament

    const tournamentRecord = await driver.getTournament(tournament.id);
    const slug = tournamentRecord.publicSlug as string;
    expect(slug).toBeTruthy();

    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/players/resort`,
      { mode: "RANDOM", confirmSlug: slug },
    );
    expect(res.status).toBe(200);

    // getAuditEvents() (e2e/helpers/db-admin.ts) intentionally doesn't
    // project the `payload` column — matching the pattern already used by
    // e2e/tests/arbiter/audit/audit-trail.spec.ts, which only spot-checks
    // `type` (and actor). The route's `reason: "random"` detail lives in
    // that payload; asserting on it here would require extending the
    // shared helper, which is out of scope for this spec. We instead
    // assert the event fired at all, with the correct actor, which is the
    // audit guarantee every other spec in this suite relies on.
    const events = await getAuditEvents(
      tournament.id,
      "STARTING_RANK_REGENERATED",
    );
    expect(events.length).toBeGreaterThan(0);
    const ownerUserId = await getUserIdByEmail(arbiter.email);
    expect(events[events.length - 1].actorUserId).toBe(ownerUserId);
  });
});

/**
 * Pre-R1 sort transparency (docs/plans/pre-r1-sort-transparency.md):
 * the 409 names the criterion it checked and whether FIDE conformity is at
 * stake; a forced unsorted Swiss start is put on record in the audit log; FIDE
 * mode refuses it; "sort by" another criterion persists it; KO seeding by
 * koSeedingMethod is no longer second-guessed by the order check.
 */
test.describe("Pre-R1 sort transparency", () => {
  /** generatePlayers() is rating-descending — reversed it is guaranteed unsorted. */
  const unsortedPlayers = (n: number) => generatePlayers(n).reverse();

  test("409 PARTICIPANTS_NOT_SORTED names the checked criterion and flags FIDE relevance (Swiss)", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, unsortedPlayers(6));
    const record = await driver.getTournament(tournament.id);

    const blocked = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/rounds`);
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({
      code: "PARTICIPANTS_NOT_SORTED",
      violations: { players: true },
      criterion: record.sortingDisplay,
      fideRelevant: true,
      fideModeActive: false,
    });
  });

  test("forced unsorted Swiss round 1 succeeds and records the override on the round-1 audit entry", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, unsortedPlayers(6));

    const forced = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/rounds?force=1`);
    expect(forced.status).toBe(201);

    const audit = await driver.rawRequest(
      "GET",
      `/api/tournaments/${tournament.id}/audit?entityType=round&entityId=1`,
    );
    expect(audit.status).toBe(200);
    const items = (audit.body as {
      items: { type: string; payload: { meta?: Record<string, unknown> } }[];
    }).items;
    // One round-1 ROUND_GENERATED row, carrying the override.
    const round1 = items.filter((i) => i.type === "ROUND_GENERATED");
    expect(round1).toHaveLength(1);
    expect(round1[0].payload.meta).toMatchObject({
      roundNumber: 1,
      startingOrderOverride: { fideRelevant: true, violations: { players: true } },
    });

    // The public feed keeps the row but not the override.
    const record = await driver.getTournament(tournament.id);
    const pub = await driver.rawRequest(
      "GET",
      `/api/public/tournaments/${record.publicSlug}/audit`,
    );
    expect(pub.status).toBe(200);
    expect(JSON.stringify(pub.body)).not.toContain("startingOrderOverride");
  });

  test("FIDE mode refuses a forced unsorted start; sorting by another criterion persists it and unblocks", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, unsortedPlayers(6));
    await driver.updateTournament(tournament.id, { fideMode: "ACTIVE" });
    expect((await driver.getTournament(tournament.id)).fideMode).toBe("ACTIVE");

    const forced = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/rounds?force=1`);
    expect(forced.status).toBe(409);
    expect((forced.body as { code?: string }).code).toBe("FIDE_MODE_LOCKED");

    // "Sort now" with a different criterion: persisted on the tournament.
    const resort = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/players/resort`,
      { sortingDisplay: "RATING_MAX" },
    );
    expect(resort.status).toBe(200);
    expect((await driver.getTournament(tournament.id)).sortingDisplay).toBe("RATING_MAX");

    const generated = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/rounds`);
    expect(generated.status).toBe(201);

    // After round 1 the criterion can no longer be switched via the resort route.
    const late = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/players/resort`,
      { sortingDisplay: "NATIONAL_RATING", confirmSlug: (await driver.getTournament(tournament.id)).publicSlug },
    );
    expect(late.status).toBe(409);
    expect((late.body as { code?: string }).code).toBe("SORT_CRITERION_PRE_R1_ONLY");
  });

  test("KNOCKOUT with MANUAL seeding is not flagged and keeps the hand-set seeds", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().knockout({ seedingMethod: "MANUAL" }).build(),
    );
    await driver.addPlayersBulk(tournament.id, unsortedPlayers(4));
    const before = await driver.getPlayers(tournament.id);

    const res = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/rounds`);
    expect(res.status).not.toBe(409);
    expect(res.status).toBeLessThan(300);

    const after = await driver.getPlayers(tournament.id);
    const rank = (ps: PlayerData[]) =>
      Object.fromEntries(ps.map((p) => [p.id, p.startingRank]));
    expect(rank(after)).toEqual(rank(before));
  });

  test("ROUND_ROBIN with rrSortOrder=rating is not flagged (the generator re-sorts)", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().roundRobin().withRrSortOrder("rating").build(),
    );
    await driver.addPlayersBulk(tournament.id, unsortedPlayers(4));
    const res = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/rounds`);
    expect(res.status).toBe(201);
  });
});

test.describe("FIDE Rapid/Blitz seeding precedence (arbiter feedback item 3)", () => {
  test("INT_THEN_NAT_RATING coalesces per player (own Elo, else own DWZ) rather than bucketing Elo-less players last", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament({
      ...new TournamentBuilder().swiss().withFideRating("FIDE_BLITZ").build(),
      // Explicit override — TournamentBuilder has no dedicated setter for
      // sortingDisplay, so we merge it directly onto the built payload.
      sortingDisplay: "INT_THEN_NAT_RATING",
    });

    // Deliberate matrix: B has no international rating at all but the
    // strongest national (DWZ) rating of the field. Under a naive two-key
    // sort ("all Elo holders first, sorted by Elo desc, THEN all Elo-less
    // players, sorted by DWZ desc") B would land LAST despite outranking
    // everyone on the coalesced metric. Under the correct per-player
    // coalesce (Elo if >0 else DWZ) B must come out FIRST.
    //   A: intl 2000 / nat 1500  -> coalesced 2000
    //   B: intl    0 / nat 2200  -> coalesced 2200 (no Elo at all)
    //   C: intl 1800 / nat 1000  -> coalesced 1800
    //   D: intl    0 / nat  900  -> coalesced  900 (no Elo at all)
    // Expected coalesced order: B(2200) > A(2000) > C(1800) > D(900).
    await driver.addPlayersBulk(tournament.id, [
      PlayerBuilder.create(1).withName("A").withRating(1500, 2000).build(),
      PlayerBuilder.create(2).withName("B").withRating(2200, 0).build(),
      PlayerBuilder.create(3).withName("C").withRating(1000, 1800).build(),
      PlayerBuilder.create(4).withName("D").withRating(900, 0).build(),
    ]);

    // Default resort mode is RATING (pre-R1, no confirmSlug needed) — it
    // re-derives startingRank from the tournament's sortingDisplay.
    const result = await driver.resortPlayers(tournament.id);
    expect(result.ok).toBe(true);

    const players = await driver.getPlayers(tournament.id);
    const byRank = [...players].sort((a, b) => a.startingRank - b.startingRank);
    expect(byRank.map((p) => p.name)).toEqual(["B", "A", "C", "D"]);
  });
});
