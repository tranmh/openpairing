import { beforeEach, describe, expect, it, vi } from "vitest";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";

const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    pushSubscription: { findMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  },
}));
vi.mock("@/lib/db", () => ({ db: dbMock }));

import { renderPushPayload, sendPushMessages, PUSH_CONCURRENCY, PUSH_GONE_GRACE_MS, type PushTranslator } from "../send";
import type { PushMessage } from "../compose";

/** A root translator over a real bundle: `{name}` placeholders only, like the push strings. */
function bundleTranslator(bundle: Record<string, unknown>): PushTranslator {
  return (key, params = {}) => {
    let node: unknown = bundle;
    for (const segment of key.split(".")) {
      node = node && typeof node === "object" ? (node as Record<string, unknown>)[segment] : undefined;
    }
    if (typeof node !== "string") throw new Error(`missing message ${key}`);
    return node.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
  };
}

const BUNDLES: Record<string, Record<string, unknown>> = { de, en };
const translatorFor = async (locale: string) => bundleTranslator(BUNDLES[locale] ?? de);

function message(overrides: Partial<PushMessage> = {}): PushMessage {
  return {
    subscriptionId: "s1",
    locale: "de",
    messageKey: "paired.game",
    params: { board: 12, opponent: "Anna Müller (1850)" },
    colour: "white",
    roundLabel: { kind: "PLAIN", messageKey: "stages.roundLabel.plain", params: { n: 4 } },
    title: "Stadtmeisterschaft",
    url: "/public/tournaments/stadt/pairings?round=4",
    tag: "t:t1:r:4:p1",
    ...overrides,
  };
}

/** Subscribed long ago (`createdAt` far outside the grace period) unless told otherwise. */
function subscription(id: string, createdAt = new Date("2020-01-01T00:00:00Z")) {
  return { id, endpoint: `https://push.example/${id}`, p256dh: `key-${id}`, auth: `auth-${id}`, createdAt };
}

beforeEach(() => {
  dbMock.pushSubscription.findMany.mockReset();
  dbMock.pushSubscription.updateMany.mockReset().mockResolvedValue({ count: 1 });
  dbMock.pushSubscription.deleteMany.mockReset().mockImplementation(async ({ where }) => ({
    count: (where.id.in as string[]).length,
  }));
});

describe("renderPushPayload", () => {
  it("renders in German and English from the real bundles", () => {
    expect(renderPushPayload(message(), bundleTranslator(de))).toEqual({
      title: "Stadtmeisterschaft",
      body: "Runde 4: Brett 12, Weiß, gegen Anna Müller (1850)",
      tag: "t:t1:r:4:p1",
      url: "/public/tournaments/stadt/pairings?round=4",
    });
    expect(renderPushPayload(message({ locale: "en" }), bundleTranslator(en)).body).toBe(
      "Round 4: board 12, White, vs Anna Müller (1850)",
    );
  });

  it("renders a rescheduled match's date in the device's locale (team leagues, Phase 3)", () => {
    const moved = message({
      messageKey: "changed.matchDate",
      params: { home: "SK Altbach", away: "SC Göppingen" },
      colour: undefined,
      at: "2027-02-14T09:00:00.000Z",
    });
    expect(renderPushPayload(moved, bundleTranslator(de)).body).toContain("14.02.2027");
    expect(renderPushPayload(moved, bundleTranslator(de)).body).toContain("10:00");
    expect(renderPushPayload({ ...moved, locale: "en" }, bundleTranslator(en)).body).toContain("SC Göppingen");
  });

  it("names the followed player and the bracket round", () => {
    const payload = renderPushPayload(
      message({
        messageKey: "paired.bye",
        params: {},
        colour: undefined,
        player: "Ben Schmidt",
        roundLabel: {
          kind: "BRACKET",
          round: { roundNumber: 2, koBracketType: null, koRoundIndex: 1, koTiebreakStage: null },
          totalRounds: 3,
        },
      }),
      bundleTranslator(en),
    );
    expect(payload.body).toBe("Ben Schmidt — Semi-Final: bye (no game)");
  });

  // A parent's phone follows several players: the body names the player, so
  // the bye wording must not address the reader ("Anna — Round 4: you have a bye").
  it.each(["paired.bye", "changed.bye"] as const)("a named %s does not address the reader", (messageKey) => {
    const named = message({ messageKey, params: {}, colour: undefined, player: "Anna Müller" });
    const body = renderPushPayload({ ...named, locale: "en" }, bundleTranslator(en)).body;
    expect(body.startsWith("Anna Müller — Round 4")).toBe(true);
    expect(body).not.toMatch(/\byou\b/i);
    expect(renderPushPayload(named, bundleTranslator(de)).body).not.toMatch(/\b(du|Sie)\b/);
  });
});

describe("sendPushMessages", () => {
  it("sends each payload to its endpoint and stamps lastSuccessAt", async () => {
    dbMock.pushSubscription.findMany.mockResolvedValue([subscription("s1"), subscription("s2")]);
    const sender = vi.fn().mockResolvedValue(undefined);
    const now = new Date("2027-03-01T10:00:00Z");

    const summary = await sendPushMessages(
      [message(), message({ subscriptionId: "s2", locale: "en" })],
      { sender, translatorFor, now: () => now },
    );

    expect(summary).toEqual({ sent: 2, failed: 0, removed: 0 });
    expect(sender).toHaveBeenCalledTimes(2);
    const [endpoint, payload] = sender.mock.calls[0];
    expect(endpoint).toEqual({ endpoint: "https://push.example/s1", keys: { p256dh: "key-s1", auth: "auth-s1" } });
    expect(JSON.parse(payload)).toEqual({
      title: "Stadtmeisterschaft",
      body: "Runde 4: Brett 12, Weiß, gegen Anna Müller (1850)",
      tag: "t:t1:r:4:p1",
      url: "/public/tournaments/stadt/pairings?round=4",
    });
    expect(JSON.parse(sender.mock.calls[1][1]).body).toBe("Round 4: board 12, White, vs Anna Müller (1850)");
    expect(dbMock.pushSubscription.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["s1", "s2"] } },
      data: { lastSuccessAt: now },
    });
    expect(dbMock.pushSubscription.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes a subscription its push service reports gone (410, 404)", async () => {
    dbMock.pushSubscription.findMany.mockResolvedValue([subscription("s1"), subscription("s2"), subscription("s3")]);
    const sender = vi.fn(async (endpoint: { endpoint: string }) => {
      if (endpoint.endpoint.endsWith("s1")) throw Object.assign(new Error("Gone"), { statusCode: 410 });
      if (endpoint.endpoint.endsWith("s2")) throw Object.assign(new Error("Not found"), { statusCode: 404 });
    });

    const summary = await sendPushMessages(
      [message(), message({ subscriptionId: "s2" }), message({ subscriptionId: "s3" })],
      { sender, translatorFor },
    );

    expect(summary).toEqual({ sent: 1, failed: 2, removed: 2 });
    expect(dbMock.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["s1", "s2"] } } });
    expect(dbMock.pushSubscription.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ["s3"] } } }),
    );
  });

  // Measured against FCM: a subscription a few hundred ms old is answered
  // 410 now and then, and the same push is delivered seconds later.
  it.each([404, 410])("keeps a subscription younger than the grace period on %i, counted as failed", async (statusCode) => {
    const now = new Date("2027-03-01T10:00:00Z");
    const young = new Date(now.getTime() - PUSH_GONE_GRACE_MS + 1000);
    dbMock.pushSubscription.findMany.mockResolvedValue([subscription("s1", young), subscription("s2")]);
    const sender = vi.fn().mockRejectedValue(Object.assign(new Error("gone"), { statusCode }));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    const summary = await sendPushMessages([message(), message({ subscriptionId: "s2" })], {
      sender,
      translatorFor,
      now: () => now,
    });

    expect(summary).toEqual({ sent: 0, failed: 2, removed: 1 });
    expect(dbMock.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["s2"] } } });
    expect(sender).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("s1"), expect.anything());
    error.mockRestore();
  });

  it("deletes a subscription exactly as old as the grace period on 410", async () => {
    const now = new Date("2027-03-01T10:00:00Z");
    dbMock.pushSubscription.findMany.mockResolvedValue([subscription("s1", new Date(now.getTime() - PUSH_GONE_GRACE_MS))]);
    const sender = vi.fn().mockRejectedValue(Object.assign(new Error("gone"), { statusCode: 410 }));

    const summary = await sendPushMessages([message()], { sender, translatorFor, now: () => now });

    expect(summary).toEqual({ sent: 0, failed: 1, removed: 1 });
    expect(dbMock.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["s1"] } } });
  });

  it("keeps a subscription on a server error (500)", async () => {
    dbMock.pushSubscription.findMany.mockResolvedValue([subscription("s1")]);
    const sender = vi.fn().mockRejectedValue(Object.assign(new Error("Server error"), { statusCode: 500 }));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    const summary = await sendPushMessages([message()], { sender, translatorFor });

    expect(summary).toEqual({ sent: 0, failed: 1, removed: 0 });
    expect(dbMock.pushSubscription.deleteMany).not.toHaveBeenCalled();
    expect(dbMock.pushSubscription.updateMany).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("skips a message whose subscription is gone already", async () => {
    dbMock.pushSubscription.findMany.mockResolvedValue([]);
    const sender = vi.fn();
    const summary = await sendPushMessages([message()], { sender, translatorFor });
    expect(summary).toEqual({ sent: 0, failed: 0, removed: 0 });
    expect(sender).not.toHaveBeenCalled();
  });

  it(`sends at most ${PUSH_CONCURRENCY} at a time`, async () => {
    const ids = Array.from({ length: 45 }, (_, i) => `s${i}`);
    dbMock.pushSubscription.findMany.mockResolvedValue(ids.map((id) => subscription(id)));
    let inFlight = 0;
    let peak = 0;
    const sender = vi.fn(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
    });

    const summary = await sendPushMessages(
      ids.map((id) => message({ subscriptionId: id })),
      { sender, translatorFor },
    );

    expect(summary.sent).toBe(45);
    expect(peak).toBe(PUSH_CONCURRENCY);
  });

  it("asks the translator once per locale", async () => {
    dbMock.pushSubscription.findMany.mockResolvedValue([subscription("s1"), subscription("s2"), subscription("s3")]);
    const spy = vi.fn(translatorFor);
    await sendPushMessages(
      [message(), message({ subscriptionId: "s2" }), message({ subscriptionId: "s3", locale: "en" })],
      { sender: vi.fn().mockResolvedValue(undefined), translatorFor: spy },
    );
    expect(spy.mock.calls.map(([locale]) => locale).sort()).toEqual(["de", "en"]);
  });
});
