/**
 * Anonymous web push follows (docs/plans/web-push-notifications.md §4):
 * PUT /api/public/tournaments/[slugOrId]/push/follows and POST …/follows/query.
 *
 * The dev server needs push configured: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
 * VAPID_SUBJECT (throwaway keys from `npx web-push generate-vapid-keys`) and
 * PUSH_EXTRA_ENDPOINT_HOSTS=push.e2e.invalid. The subscriptions point at that
 * unresolvable RFC 2606 host, so the confirmation push fails at DNS lookup —
 * no real push service is contacted and the failure must not fail the
 * request. Without VAPID keys the routes answer 404 and the suite is skipped.
 */
import { createECDH, randomBytes } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueSlug } from "../../../helpers/unique-id";

const PUSH_HOST = process.env.E2E_PUSH_ENDPOINT_HOST || "push.e2e.invalid";

function fakeSubscription() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    endpoint: `https://${PUSH_HOST}/sub/${randomBytes(12).toString("hex")}`,
    keys: {
      p256dh: ecdh.getPublicKey().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    },
  };
}

const followsUrl = (slug: string) => `/api/public/tournaments/${slug}/push/follows`;
const queryUrl = (slug: string) => `/api/public/tournaments/${slug}/push/follows/query`;

async function skipUnlessPushEnabled(request: APIRequestContext, slug: string) {
  const probe = await request.post(queryUrl(slug), { data: { endpoint: "https://probe.invalid/x" } });
  test.skip(probe.status() === 404, "push is not configured on the server (VAPID_* env vars)");
}

test.describe("public push follows", () => {
  test("PUT then query round-trip, then unfollow with an empty set", async ({ driver, request }) => {
    const slug = uniqueSlug("push-follow");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await skipUnlessPushEnabled(request, slug);
    const players = await driver.getPlayers(tournament.id);
    const [a, b] = players;
    const subscription = fakeSubscription();

    const put = await request.put(followsUrl(slug), {
      data: { subscription, locale: "en-US", targets: [{ playerId: a.id }, { playerId: b.id }, { tournament: true }] },
    });
    expect(put.status()).toBe(200);
    const saved = await put.json();
    expect(saved.targets).toEqual(
      expect.arrayContaining([
        { tournament: true },
        { playerId: a.id, name: a.name },
        { playerId: b.id, name: b.name },
      ]),
    );
    expect(saved.targets[0]).toEqual({ tournament: true });
    expect(saved.targets).toHaveLength(3);

    const queried = await request.post(queryUrl(slug), { data: { endpoint: subscription.endpoint } });
    expect(queried.status()).toBe(200);
    expect((await queried.json()).targets).toEqual(saved.targets);

    // Replacing the set (not adding to it).
    const replaced = await request.put(followsUrl(slug), {
      data: { subscription, locale: "en", targets: [{ playerId: b.id }] },
    });
    expect(replaced.status()).toBe(200);
    expect((await replaced.json()).targets).toEqual([{ playerId: b.id, name: b.name }]);

    const unfollow = await request.put(followsUrl(slug), { data: { subscription, locale: "en", targets: [] } });
    expect(unfollow.status()).toBe(200);
    expect(await unfollow.json()).toEqual({ targets: [] });
    const after = await request.post(queryUrl(slug), { data: { endpoint: subscription.endpoint } });
    expect((await after.json()).targets).toEqual([]);
  });

  test("query of an unknown endpoint answers an empty list", async ({ driver, request }) => {
    const slug = uniqueSlug("push-unknown");
    await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build());
    await skipUnlessPushEnabled(request, slug);
    const res = await request.post(queryUrl(slug), { data: { endpoint: fakeSubscription().endpoint } });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ targets: [] });
  });

  test("404 on a DRAFT tournament", async ({ driver, request }) => {
    const published = uniqueSlug("push-pub");
    await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).withPublicSlug(published).build());
    await skipUnlessPushEnabled(request, published);

    const slug = uniqueSlug("push-draft");
    const tournament = await driver.createTournament({
      ...new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
      visibility: "DRAFT",
    });
    await driver.addPlayersBulk(tournament.id, generatePlayers(2));
    const [player] = await driver.getPlayers(tournament.id);

    const put = await request.put(followsUrl(slug), {
      data: { subscription: fakeSubscription(), locale: "de", targets: [{ playerId: player.id }] },
    });
    expect(put.status()).toBe(404);
    const query = await request.post(queryUrl(tournament.id), { data: { endpoint: fakeSubscription().endpoint } });
    expect(query.status()).toBe(404);
  });

  test("400 for a player of another tournament", async ({ driver, request }) => {
    const slug = uniqueSlug("push-foreign");
    await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build());
    await skipUnlessPushEnabled(request, slug);
    const other = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).published().build());
    await driver.addPlayersBulk(other.id, generatePlayers(2));
    const [foreign] = await driver.getPlayers(other.id);

    const res = await request.put(followsUrl(slug), {
      data: { subscription: fakeSubscription(), locale: "en", targets: [{ playerId: foreign.id }] },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("follow.unknownPlayer");
    expect(typeof body.error).toBe("string");
  });

  test("400 without details for a malformed JSON body", async ({ driver, request }) => {
    const slug = uniqueSlug("push-malformed");
    await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build());
    await skipUnlessPushEnabled(request, slug);
    // A Buffer is sent verbatim (see route-contract/malformed-json.spec.ts).
    const headers = { "Content-Type": "application/json" };
    for (const res of [
      await request.put(followsUrl(slug), { data: Buffer.from("{"), headers }),
      await request.post(queryUrl(slug), { data: Buffer.from("{"), headers }),
    ]) {
      expect(res.status()).toBe(400);
      const body = await res.json();
      expect(typeof body.error).toBe("string");
      expect(body.details).toBeUndefined();
    }
  });

  test("400 for a disallowed endpoint host", async ({ driver, request }) => {
    const slug = uniqueSlug("push-host");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(2));
    await skipUnlessPushEnabled(request, slug);
    const [player] = await driver.getPlayers(tournament.id);

    for (const endpoint of [
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/push",
      "https://fcm.googleapis.com@evil.example/x",
      `http://${PUSH_HOST}/sub/1`,
      `https://${PUSH_HOST}:8443/sub/1`,
    ]) {
      const res = await request.put(followsUrl(slug), {
        data: {
          subscription: { ...fakeSubscription(), endpoint },
          locale: "en",
          targets: [{ playerId: player.id }],
        },
      });
      expect(res.status(), endpoint).toBe(400);
      const body = await res.json();
      expect(Array.isArray(body.details), endpoint).toBe(true);
    }
  });
});
