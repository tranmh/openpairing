/**
 * The confirmation push after a device saves a non-empty follow set
 * (docs/plans/web-push-notifications.md, Journey A): "You will be notified
 * about Anna Müller in Stadtmeisterschaft 2027". It confirms the saved state
 * and proves delivery works, so it is sent on every successful non-empty
 * save. Tag `t:<tournamentId>:follow`: a later confirmation replaces the
 * earlier one on the device.
 *
 * A push service answering 404 / 410 deletes the subscription only when it is
 * at least `PUSH_GONE_GRACE_MS` old. A younger one (the confirmation goes out
 * right after the browser subscribed) is retried after each of
 * `CONFIRM_RETRY_DELAYS_MS`: measured against Google's push service, a push
 * sent within ~200 ms of subscribing is answered 410 in about 3 of 13 cases
 * and delivered 3 to 6 s later. The route fires this without awaiting it, so
 * the retries never delay the save's response.
 *
 * The sender and the translator are injectable so tests run without the
 * network and without next-intl.
 */
import { db } from "@/lib/db";
import { getEmailTranslations } from "@/lib/email/locale";
import type { PushFollowTargetView } from "./follow-store";
import {
  isGoneStatus,
  PUSH_GONE_GRACE_MS,
  statusCodeOf,
  webPushSender,
  type PushEndpoint,
  type PushPayload,
  type PushSender,
} from "./send";

/** Waits before each further confirmation attempt after a young subscription's 404 / 410. */
export const CONFIRM_RETRY_DELAYS_MS: readonly number[] = [3000, 6000, 12000];

/** Names spelled out before "and {count} more". */
export const MAX_CONFIRM_NAMES = 3;

/** `push` keys `confirmationBody` renders. */
export const PUSH_CONFIRM_KEYS = ["confirm.targets", "confirm.targetsMore", "confirm.tournament"] as const;

/** Translator scoped to the `push` namespace. */
export type PushNamespaceTranslator = (key: string, params?: Record<string, string | number>) => string;

export interface FollowConfirmation {
  subscriptionId: string;
  subscription: PushEndpoint;
  locale: string;
  tournament: { id: string; name: string; publicSlug: string | null };
  targets: readonly PushFollowTargetView[];
}

export interface ConfirmDeps {
  sender?: PushSender;
  translatorFor?: (locale: string) => Promise<PushNamespaceTranslator>;
  client?: { pushSubscription: Pick<typeof db.pushSubscription, "updateMany" | "deleteMany"> };
  now?: () => Date;
  /** Waits between attempts; injectable so tests do not wait. */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type ConfirmOutcome = "sent" | "removed" | "failed" | "skipped";

function joinNames(names: readonly string[], locale: string): string {
  try {
    return new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(names);
  } catch {
    return names.join(", ");
  }
}

/** The body text: the followed names (shortened after three), or the whole-tournament wording. */
export function confirmationBody(
  targets: readonly PushFollowTargetView[],
  tournamentName: string,
  locale: string,
  t: PushNamespaceTranslator,
): string {
  const names = targets.flatMap((target) => ("name" in target ? [target.name] : []));
  if (names.length === 0) return t("confirm.tournament", { tournament: tournamentName });
  if (names.length <= MAX_CONFIRM_NAMES) {
    return t("confirm.targets", { names: joinNames(names, locale), tournament: tournamentName });
  }
  return t("confirm.targetsMore", {
    names: names.slice(0, MAX_CONFIRM_NAMES).join(", "),
    count: names.length - MAX_CONFIRM_NAMES,
    tournament: tournamentName,
  });
}

export function confirmationPayload(input: FollowConfirmation, t: PushNamespaceTranslator): PushPayload {
  const { tournament } = input;
  return {
    title: tournament.name,
    body: confirmationBody(input.targets, tournament.name, input.locale, t),
    tag: `t:${tournament.id}:follow`,
    url: `/public/tournaments/${tournament.publicSlug ?? tournament.id}`,
  };
}

async function defaultTranslatorFor(locale: string): Promise<PushNamespaceTranslator> {
  return getEmailTranslations(locale, "push");
}

/**
 * Sends the confirmation. A refused delivery never throws: 404 / 410 deletes
 * a subscription older than `PUSH_GONE_GRACE_MS`; for a younger one the push
 * is sent again after each delay of `CONFIRM_RETRY_DELAYS_MS` until it is
 * delivered or refused otherwise, and the row is kept (logged when every
 * attempt was refused). Any other failure is logged and not retried. Callers
 * still fire it with `.catch(console.error)` for the translator / database
 * steps.
 */
export async function sendFollowConfirmation(input: FollowConfirmation, deps: ConfirmDeps = {}): Promise<ConfirmOutcome> {
  if (input.targets.length === 0) return "skipped";
  const sender = deps.sender ?? webPushSender;
  const translatorFor = deps.translatorFor ?? defaultTranslatorFor;
  const client = deps.client ?? db;
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? defaultSleep;

  const payload = JSON.stringify(confirmationPayload(input, await translatorFor(input.locale)));
  for (let attempt = 0; ; attempt++) {
    try {
      await sender(input.subscription, payload);
      break;
    } catch (error) {
      const status = statusCodeOf(error);
      if (!isGoneStatus(status)) {
        console.error(`[push] confirmation to subscription ${input.subscriptionId} failed:`, error);
        return "failed";
      }
      // Deletes only an old row; a young one (or one deleted meanwhile) stays as it is.
      const cutoff = new Date(now().getTime() - PUSH_GONE_GRACE_MS);
      const { count } = await client.pushSubscription.deleteMany({
        where: { id: input.subscriptionId, createdAt: { lte: cutoff } },
      });
      if (count > 0) return "removed";
      if (attempt >= CONFIRM_RETRY_DELAYS_MS.length) {
        console.error(
          `[push] confirmation to young subscription ${input.subscriptionId} answered ${status} on all ${attempt + 1} attempts; kept:`,
          error,
        );
        return "failed";
      }
      await sleep(CONFIRM_RETRY_DELAYS_MS[attempt]);
    }
  }
  await client.pushSubscription.updateMany({ where: { id: input.subscriptionId }, data: { lastSuccessAt: now() } });
  return "sent";
}
