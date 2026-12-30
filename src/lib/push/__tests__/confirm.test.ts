import { beforeEach, describe, expect, it, vi } from "vitest";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";

vi.mock("@/lib/db", () => ({ db: {} }));

import { PUSH_GONE_GRACE_MS } from "../send";
import {
  CONFIRM_RETRY_DELAYS_MS,
  confirmationBody,
  confirmationPayload,
  PUSH_CONFIRM_KEYS,
  sendFollowConfirmation,
  type FollowConfirmation,
  type PushNamespaceTranslator,
} from "../confirm";

function pushTranslator(bundle: { push: Record<string, unknown> }): PushNamespaceTranslator {
  return (key, params = {}) => {
    let node: unknown = bundle.push;
    for (const segment of key.split(".")) {
      node = node && typeof node === "object" ? (node as Record<string, unknown>)[segment] : undefined;
    }
    if (typeof node !== "string") throw new Error(`missing message push.${key}`);
    return node.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
  };
}
const tEn = pushTranslator(en);
const tDe = pushTranslator(de);

const client = { pushSubscription: { updateMany: vi.fn(), deleteMany: vi.fn() } };

/** The subscription rows `client` holds: a delete honours `where.createdAt.lte` like Postgres would. */
const rows = new Map<string, { createdAt: Date }>();
const NOW = new Date("2027-01-01T10:00:00Z");
const OLD = new Date("2020-01-01T00:00:00Z");
const YOUNG = new Date(NOW.getTime() - 200);

function input(overrides: Partial<FollowConfirmation> = {}): FollowConfirmation {
  return {
    subscriptionId: "sub1",
    subscription: { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "pk", auth: "ak" } },
    locale: "en",
    tournament: { id: "T1", name: "Stadtmeisterschaft 2027", publicSlug: "stadt-2027" },
    targets: [{ playerId: "p1", name: "Anna Müller" }],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  client.pushSubscription.updateMany.mockResolvedValue({ count: 1 });
  rows.clear();
  rows.set("sub1", { createdAt: OLD });
  client.pushSubscription.deleteMany.mockImplementation(
    async ({ where }: { where: { id: string; createdAt?: { lte: Date } } }) => {
      const row = rows.get(where.id);
      if (!row || (where.createdAt && !(row.createdAt <= where.createdAt.lte))) return { count: 0 };
      rows.delete(where.id);
      return { count: 1 };
    },
  );
});

describe("confirmationBody", () => {
  it("has every key in de and en", () => {
    for (const key of PUSH_CONFIRM_KEYS) {
      expect(() => tEn(key)).not.toThrow();
      expect(() => tDe(key)).not.toThrow();
    }
  });

  it("names one player", () => {
    expect(confirmationBody([{ playerId: "p1", name: "Anna Müller" }], "Stadt", "en", tEn)).toBe(
      "You will be notified about Anna Müller in Stadt.",
    );
  });

  it("joins up to three names in the locale's list style", () => {
    const targets = [
      { playerId: "p1", name: "Anna" },
      { teamId: "t1", name: "SK Altbach" },
      { playerId: "p2", name: "Ben" },
    ];
    expect(confirmationBody(targets, "Stadt", "en", tEn)).toBe("You will be notified about Anna, SK Altbach, and Ben in Stadt.");
    expect(confirmationBody(targets, "Stadt", "de", tDe)).toBe("Sie werden über Anna, SK Altbach und Ben in Stadt benachrichtigt.");
  });

  it("shortens more than three names with a count", () => {
    const targets = ["A", "B", "C", "D", "E"].map((name, i) => ({ playerId: `p${i}`, name }));
    expect(confirmationBody(targets, "Stadt", "en", tEn)).toBe("You will be notified about A, B, C and 2 more in Stadt.");
  });

  it("uses the whole-tournament wording when no player or team is followed", () => {
    expect(confirmationBody([{ tournament: true }], "Stadt", "en", tEn)).toBe(
      "You will be notified when new pairings of Stadt are out.",
    );
  });

  it("names the players when the whole tournament is followed as well", () => {
    expect(confirmationBody([{ tournament: true }, { playerId: "p1", name: "Anna" }], "Stadt", "en", tEn)).toBe(
      "You will be notified about Anna in Stadt.",
    );
  });
});

describe("confirmationPayload", () => {
  it("tags the follow and links the public tournament page", () => {
    expect(confirmationPayload(input(), tEn)).toEqual({
      title: "Stadtmeisterschaft 2027",
      body: "You will be notified about Anna Müller in Stadtmeisterschaft 2027.",
      tag: "t:T1:follow",
      url: "/public/tournaments/stadt-2027",
    });
    expect(confirmationPayload(input({ tournament: { id: "T1", name: "X", publicSlug: null } }), tEn).url).toBe(
      "/public/tournaments/T1",
    );
  });
});

describe("sendFollowConfirmation", () => {
  const translatorFor = vi.fn(async (locale: string) => (locale === "en" ? tEn : tDe));

  it("sends one push in the subscription's locale and stamps lastSuccessAt", async () => {
    const sender = vi.fn().mockResolvedValue(undefined);
    const now = new Date("2027-01-01T10:00:00Z");
    const outcome = await sendFollowConfirmation(input({ locale: "de" }), { sender, translatorFor, client, now: () => now });
    expect(outcome).toBe("sent");
    expect(translatorFor).toHaveBeenCalledWith("de");
    expect(sender).toHaveBeenCalledTimes(1);
    const [endpoint, payload] = sender.mock.calls[0];
    expect(endpoint).toEqual(input().subscription);
    expect(JSON.parse(payload)).toMatchObject({ body: "Sie werden über Anna Müller in Stadtmeisterschaft 2027 benachrichtigt." });
    expect(client.pushSubscription.updateMany).toHaveBeenCalledWith({ where: { id: "sub1" }, data: { lastSuccessAt: now } });
  });

  it.each([404, 410])("deletes an old subscription when the push service answers %i, without a retry", async (statusCode) => {
    const sender = vi.fn().mockRejectedValue(Object.assign(new Error("gone"), { statusCode }));
    const sleep = vi.fn(async (_ms: number) => {});
    expect(await sendFollowConfirmation(input(), { sender, translatorFor, client, sleep, now: () => NOW })).toBe("removed");
    expect(rows.has("sub1")).toBe(false);
    expect(sender).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(client.pushSubscription.updateMany).not.toHaveBeenCalled();
  });

  it("has three retries, 3 s, 6 s and 12 s apart", () => {
    expect(CONFIRM_RETRY_DELAYS_MS).toEqual([3000, 6000, 12000]);
    expect(PUSH_GONE_GRACE_MS).toBe(10 * 60 * 1000);
  });

  // Measured against FCM: a push sent within ~200 ms of subscribing is
  // answered 410 in about 3 of 13 cases; the same push 3-6 s later is delivered.
  it("retries a young subscription's 410 and keeps the row when the retry is delivered", async () => {
    rows.set("sub1", { createdAt: YOUNG });
    const sender = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("gone"), { statusCode: 410 }))
      .mockResolvedValueOnce(undefined);
    const sleep = vi.fn(async (_ms: number) => {});
    const outcome = await sendFollowConfirmation(input(), { sender, translatorFor, client, sleep, now: () => NOW });
    expect(outcome).toBe("sent");
    expect(sender).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(3000);
    expect(rows.has("sub1")).toBe(true);
    expect(client.pushSubscription.updateMany).toHaveBeenCalledWith({ where: { id: "sub1" }, data: { lastSuccessAt: NOW } });
  });

  it.each([404, 410])("gives up on a young subscription answered %i every time, logs it and keeps the row", async (statusCode) => {
    rows.set("sub1", { createdAt: YOUNG });
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sender = vi.fn().mockRejectedValue(Object.assign(new Error("gone"), { statusCode }));
    const sleep = vi.fn(async (_ms: number) => {});
    const outcome = await sendFollowConfirmation(input(), { sender, translatorFor, client, sleep, now: () => NOW });
    expect(outcome).toBe("failed");
    expect(sender).toHaveBeenCalledTimes(4);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([3000, 6000, 12000]);
    expect(rows.has("sub1")).toBe(true);
    expect(client.pushSubscription.updateMany).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it("stops retrying on another error after a young subscription's 410", async () => {
    rows.set("sub1", { createdAt: YOUNG });
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sender = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("gone"), { statusCode: 410 }))
      .mockRejectedValueOnce(Object.assign(new Error("bad"), { statusCode: 500 }));
    const sleep = vi.fn(async (_ms: number) => {});
    expect(await sendFollowConfirmation(input(), { sender, translatorFor, client, sleep, now: () => NOW })).toBe("failed");
    expect(sender).toHaveBeenCalledTimes(2);
    expect(rows.has("sub1")).toBe(true);
    error.mockRestore();
  });

  it("does not retry an error other than 404 / 410, young or not", async () => {
    rows.set("sub1", { createdAt: YOUNG });
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sender = vi.fn().mockRejectedValue(Object.assign(new Error("bad"), { statusCode: 500 }));
    const sleep = vi.fn(async (_ms: number) => {});
    expect(await sendFollowConfirmation(input(), { sender, translatorFor, client, sleep, now: () => NOW })).toBe("failed");
    expect(sender).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it("logs other failures without throwing or deleting", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sender = vi.fn().mockRejectedValue(Object.assign(new Error("bad"), { statusCode: 400 }));
    expect(await sendFollowConfirmation(input(), { sender, translatorFor, client })).toBe("failed");
    const network = vi.fn().mockRejectedValue(new Error("getaddrinfo ENOTFOUND"));
    expect(await sendFollowConfirmation(input(), { sender: network, translatorFor, client })).toBe("failed");
    expect(client.pushSubscription.deleteMany).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it("sends nothing for an empty set", async () => {
    const sender = vi.fn();
    expect(await sendFollowConfirmation(input({ targets: [] }), { sender, translatorFor, client })).toBe("skipped");
    expect(sender).not.toHaveBeenCalled();
  });
});
