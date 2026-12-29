/**
 * Sends composed push messages (docs/plans/web-push-notifications.md §2):
 * renders each one in its subscription's locale, sends up to
 * `PUSH_CONCURRENCY` at a time, deletes a subscription its push service
 * reports gone (404 / 410) and stamps `lastSuccessAt` on the ones that
 * delivered. Payload: `{ title, body, tag, url }` for the service worker.
 *
 * A 404 / 410 deletes only a subscription at least `PUSH_GONE_GRACE_MS` old.
 * Measured against Google's push service: a push sent within ~200 ms of
 * subscribing is answered 410 in about 3 of 13 cases, and the same push 3 to
 * 6 s later is delivered; so for a young subscription a 404 / 410 is a failed
 * delivery (logged), not proof the subscription is dead. Round pushes are not
 * retried; the follow confirmation is (`confirm.ts`).
 *
 * The sender and the translator are injectable so tests run without the
 * network and without next-intl.
 */
import { LEAGUE_TIME_ZONE } from "@/lib/league/match-facts";
import { db } from "@/lib/db";
import { getEmailTranslations } from "@/lib/email/locale";
import { renderStageRoundLabel } from "@/lib/stages/round-label";
import type { KoTranslator } from "@/lib/knockout/ranking";
import { getPushConfig } from "./config";
import type { PushMessage } from "./compose";

/** Parallel requests to the push services. */
export const PUSH_CONCURRENCY = 20;
/** Seconds a push service keeps an undelivered message: an older pairing is dropped, not shown late. */
export const PUSH_TTL_SECONDS = 7200;
/** A subscription younger than this is never deleted because its push service answered 404 / 410. */
export const PUSH_GONE_GRACE_MS = 10 * 60 * 1000;

/** The push service reports the subscription gone (404 / 410). */
export function isGoneStatus(status: number | null): boolean {
  return status === 404 || status === 410;
}

/** The subscription as the Web Push protocol addresses it. */
export interface PushEndpoint {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Delivers one payload; rejects with an error carrying `statusCode` when the push service refuses. */
export type PushSender = (subscription: PushEndpoint, payload: string) => Promise<void>;

/**
 * A root translator for one locale: resolves fully-qualified keys
 * (`push.*`, `knockout.*`, `stages.*`).
 */
export type PushTranslator = KoTranslator;

/** The JSON the service worker shows. */
export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
}

export interface SendPushDeps {
  sender?: PushSender;
  translatorFor?: (locale: string) => Promise<PushTranslator>;
  client?: { pushSubscription: Pick<typeof db.pushSubscription, "findMany" | "updateMany" | "deleteMany"> };
  now?: () => Date;
}

export interface SendPushSummary {
  sent: number;
  failed: number;
  /** Subscriptions deleted because their push service answered 404 / 410 (young ones are kept, counted in `failed`). */
  removed: number;
}

/** The default sender: `web-push` with this installation's VAPID keys. */
export const webPushSender: PushSender = async (subscription, payload) => {
  const config = getPushConfig();
  if (!config) throw new Error("Web push is not configured (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT)");
  const { sendNotification } = await import("web-push");
  await sendNotification(subscription, payload, {
    vapidDetails: config,
    TTL: PUSH_TTL_SECONDS,
    urgency: "high",
    timeout: 10_000,
  });
};

/** Root translator over the three namespaces a push uses, via `getEmailTranslations`. */
async function defaultTranslatorFor(locale: string): Promise<PushTranslator> {
  const [tPush, tKnockout, tStages] = await Promise.all([
    getEmailTranslations(locale, "push"),
    getEmailTranslations(locale, "knockout"),
    getEmailTranslations(locale, "stages"),
  ]);
  const scoped: [string, KoTranslator][] = [
    ["push.", tPush],
    ["knockout.", tKnockout],
    ["stages.", tStages],
  ];
  return (key, params) => {
    for (const [prefix, t] of scoped) {
      if (key.startsWith(prefix)) return t(key.slice(prefix.length), params);
    }
    throw new Error(`push translator: no namespace for ${key}`);
  };
}

/** A rescheduled match's date in the device's locale, in the leagues' time zone. */
function formatPushDate(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: LEAGUE_TIME_ZONE }).format(new Date(iso));
  } catch {
    return new Date(iso).toISOString();
  }
}

/** The payload of one message, rendered with a root translator. */
export function renderPushPayload(message: PushMessage, t: PushTranslator): PushPayload {
  const params: Record<string, string | number> = {
    ...message.params,
    round: renderStageRoundLabel(message.roundLabel, t),
  };
  if (message.colour) params.colour = t(`push.colour.${message.colour}`);
  if (message.at) params.date = formatPushDate(message.at, message.locale);
  const text = t(`push.${message.messageKey}`, params);
  const body = message.player ? t("push.named", { player: message.player, text }) : text;
  return { title: message.title, body, tag: message.tag, url: message.url };
}

export function statusCodeOf(error: unknown): number | null {
  if (typeof error === "object" && error !== null && "statusCode" in error) {
    const code = (error as { statusCode: unknown }).statusCode;
    return typeof code === "number" ? code : null;
  }
  return null;
}

/** Sends every message; never throws for a single failed delivery. */
export async function sendPushMessages(
  messages: readonly PushMessage[],
  deps: SendPushDeps = {},
): Promise<SendPushSummary> {
  const summary: SendPushSummary = { sent: 0, failed: 0, removed: 0 };
  if (messages.length === 0) return summary;

  const sender = deps.sender ?? webPushSender;
  const translatorFor = deps.translatorFor ?? defaultTranslatorFor;
  const client = deps.client ?? db;
  const now = deps.now ?? (() => new Date());

  const subscriptions = await client.pushSubscription.findMany({
    where: { id: { in: [...new Set(messages.map((m) => m.subscriptionId))] } },
    select: { id: true, endpoint: true, p256dh: true, auth: true, createdAt: true },
  });
  const createdAtById = new Map(subscriptions.map((s) => [s.id, s.createdAt]));
  const goneCutoff = now().getTime() - PUSH_GONE_GRACE_MS;
  const endpointById = new Map<string, PushEndpoint>(
    subscriptions.map((s) => [s.id, { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }]),
  );

  const translators = new Map<string, Promise<PushTranslator>>();
  const translator = (locale: string) => {
    let t = translators.get(locale);
    if (!t) {
      t = translatorFor(locale);
      translators.set(locale, t);
    }
    return t;
  };

  const delivered = new Set<string>();
  const gone = new Set<string>();
  // A subscription deleted meanwhile (unfollowed, pruned) is skipped.
  const deliverable = messages.filter((m) => endpointById.has(m.subscriptionId));

  for (let i = 0; i < deliverable.length; i += PUSH_CONCURRENCY) {
    const batch = deliverable.slice(i, i + PUSH_CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(async (message) => {
        const payload = renderPushPayload(message, await translator(message.locale));
        await sender(endpointById.get(message.subscriptionId)!, JSON.stringify(payload));
      }),
    );
    results.forEach((result, index) => {
      const { subscriptionId } = batch[index];
      if (result.status === "fulfilled") {
        summary.sent++;
        delivered.add(subscriptionId);
        return;
      }
      summary.failed++;
      const status = statusCodeOf(result.reason);
      if (isGoneStatus(status) && createdAtById.get(subscriptionId)!.getTime() <= goneCutoff) {
        gone.add(subscriptionId);
      } else if (isGoneStatus(status)) {
        console.error(
          `[push] delivery to subscription ${subscriptionId} answered ${status}; kept, it is a young subscription:`,
          result.reason,
        );
      } else {
        console.error(`[push] delivery to subscription ${subscriptionId} failed:`, result.reason);
      }
    });
  }

  const reached = [...delivered].filter((id) => !gone.has(id));
  if (reached.length > 0) {
    await client.pushSubscription.updateMany({ where: { id: { in: reached } }, data: { lastSuccessAt: now() } });
  }
  if (gone.size > 0) {
    const { count } = await client.pushSubscription.deleteMany({ where: { id: { in: [...gone] } } });
    summary.removed = count;
  }
  return summary;
}
