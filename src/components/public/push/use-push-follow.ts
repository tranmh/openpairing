"use client";

/**
 * The browser side of "Notify me" (docs/plans/web-push-notifications.md §6):
 * what this browser can do, its push subscription, and what it follows in
 * this tournament.
 *
 * - The service worker is registered by `ServiceWorkerRegister`
 *   (src/components/pwa/sw-register.tsx); this hook only waits for
 *   `navigator.serviceWorker.ready`, with a timeout: a worker that never
 *   activates (blocked, failed install) ends in the `error` phase instead of
 *   a dialog that waits for ever.
 * - `Notification.requestPermission()` runs ONLY inside `save` (the Save
 *   click), as its first statement, so Safari still sees the user's tap; never
 *   on page load or when the dialog opens.
 * - What the device follows is cached per tournament in localStorage (with
 *   the subscription's endpoint and when the server last confirmed it), so a
 *   page load shows the button's count without a request; the server is
 *   asked when there is no cache entry, when the entry is older than 30
 *   minutes (the server may have dropped the follows: backup restore, prune
 *   job, push service 404/410), and whenever the dialog opens (`refresh`). A
 *   hall of players behind one IP would otherwise spend the query route's
 *   per-IP limit on page loads. What a page load does is `cacheAction`
 *   (push-logic.ts), run by `syncDeviceFollows`.
 * - Locale sent = the page's current locale (`useLocale()`); notifications
 *   are written in it.
 */
import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import {
  cacheAction,
  detectPushState,
  followCacheKey,
  readFollowCacheEntry,
  serializeFollowCache,
  stripNames,
  subscriptionBody,
  subscriptionKeyMatches,
  urlBase64ToUint8Array,
  type CacheAction,
  type FollowCacheEntry,
  type PushCapabilities,
  type PushFollowTargetView,
  type PushState,
} from "./push-logic";
import { queryFollows, saveFollows, type FollowsResult } from "./push-api";

/** How long `navigator.serviceWorker.ready` may take before the dialog gives up. */
export const SW_READY_TIMEOUT_MS = 10_000;

/** `checking` until the browser was read; `error`: the service worker never became ready. */
export type PushPhase = PushState | "checking" | "error";

/** What a Save / Stop click ended in; the dialog turns each into its toast. */
export type SaveOutcome =
  | FollowsResult
  | { kind: "permissionDismissed" }
  | { kind: "permissionDenied" }
  | { kind: "subscribeFailed" }
  | { kind: "workerUnavailable" }
  | { kind: "network" };

class WorkerTimeoutError extends Error {}

function readPushCapabilities(): PushCapabilities {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    standalone: window.matchMedia?.("(display-mode: standalone)").matches === true || nav.standalone === true,
    secureContext: window.isSecureContext,
    hasServiceWorker: "serviceWorker" in nav,
    hasPushManager: "PushManager" in window,
    hasNotification: "Notification" in window,
    permission: "Notification" in window ? Notification.permission : null,
  };
}

function workerReady(): Promise<ServiceWorkerRegistration> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new WorkerTimeoutError()), SW_READY_TIMEOUT_MS);
    navigator.serviceWorker.ready.then(
      (registration) => {
        window.clearTimeout(timer);
        resolve(registration);
      },
      (error: unknown) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function readCache(slugOrId: string): FollowCacheEntry | null {
  try {
    return readFollowCacheEntry(window.localStorage.getItem(followCacheKey(slugOrId)));
  } catch {
    return null; // storage blocked (private mode, settings)
  }
}

/** Stores what the server confirmed just now; an empty set (or null) removes the entry. */
function writeCache(slugOrId: string, endpoint: string, targets: PushFollowTargetView[] | null): void {
  try {
    if (!targets || targets.length === 0) window.localStorage.removeItem(followCacheKey(slugOrId));
    else window.localStorage.setItem(followCacheKey(slugOrId), serializeFollowCache(endpoint, targets, Date.now()));
  } catch {
    // storage blocked: the count is then read from the server next time
  }
}

/**
 * The page-load step once the browser has a push subscription: act on
 * `cacheAction`. `show` sets the button's follow set, `store` the cache
 * (null drops the entry). Failures leave the cache as it was, so the next
 * load tries again, except a re-save the server refused (400 / 404), which
 * would be refused again.
 *
 * `resave` is the repair of a subscription the browser rotated (new
 * endpoint), also while the page was closed: the service worker has no
 * `pushsubscriptionchange` handler (out of scope), so this on-load repair is
 * the only handling. It runs only with the permission already granted; a
 * prompt may only come from the Save click.
 */
export async function syncDeviceFollows(deps: {
  entry: FollowCacheEntry | null;
  endpoint: string;
  permission: NotificationPermission | null;
  now: number;
  query: () => Promise<FollowsResult>;
  resave: (targets: PushFollowTargetView[]) => Promise<FollowsResult>;
  show: (targets: PushFollowTargetView[]) => void;
  store: (targets: PushFollowTargetView[] | null) => void;
}): Promise<CacheAction> {
  const { entry } = deps;
  const action = cacheAction(entry, deps.endpoint, deps.permission, deps.now);
  if (action === "use" && entry) {
    deps.show(entry.targets);
    return action;
  }
  if (action === "resave" && entry) {
    const result = await deps.resave(entry.targets).catch(() => null);
    if (result?.kind === "ok") {
      deps.show(result.targets);
      deps.store(result.targets);
    } else if (result?.kind === "invalid" || result?.kind === "unavailable") {
      deps.store(null);
    }
    return action;
  }
  if (action === "revalidate" && entry) deps.show(entry.targets);
  const result = await deps.query().catch(() => null);
  if (result?.kind === "ok") {
    deps.show(result.targets);
    deps.store(result.targets);
  }
  return action;
}

export function usePushFollow({ slugOrId, vapidPublicKey }: { slugOrId: string; vapidPublicKey: string }) {
  const locale = useLocale();
  const [phase, setPhase] = useState<PushPhase>("checking");
  const [saved, setSaved] = useState<PushFollowTargetView[]>([]);
  const [busy, setBusy] = useState(false);
  const [endpoint, setEndpoint] = useState<string | null>(null);

  // Read the browser once on mount. Nothing here asks for a permission.
  useEffect(() => {
    let cancelled = false;
    async function check() {
      const caps = readPushCapabilities();
      const before = detectPushState(caps, false);
      if (before !== "ready") {
        setPhase(before);
        return;
      }
      let registration: ServiceWorkerRegistration;
      try {
        registration = await workerReady();
      } catch {
        if (!cancelled) setPhase("error");
        return;
      }
      const subscription = await registration.pushManager.getSubscription().catch(() => null);
      if (cancelled) return;
      if (!subscription) {
        setPhase("ready");
        return;
      }
      setEndpoint(subscription.endpoint);
      setPhase(detectPushState(caps, true));
      await syncDeviceFollows({
        entry: readCache(slugOrId),
        endpoint: subscription.endpoint,
        permission: caps.permission,
        now: Date.now(),
        query: () => queryFollows(slugOrId, subscription.endpoint),
        resave: async (targets) => {
          const body = subscriptionBody(subscription.toJSON());
          if (!body) return { kind: "failed", status: 0 };
          return saveFollows(slugOrId, { subscription: body, locale, targets: stripNames(targets) });
        },
        show: (targets) => {
          if (!cancelled) setSaved(targets);
        },
        store: (targets) => writeCache(slugOrId, subscription.endpoint, targets),
      });
    }
    void check();
    return () => {
      cancelled = true;
    };
  }, [slugOrId, locale]);

  /** Re-reads the device's follows from the server (the dialog was opened). */
  async function refresh(): Promise<PushFollowTargetView[] | null> {
    if (!endpoint) return null;
    const result = await queryFollows(slugOrId, endpoint).catch(() => null);
    if (result?.kind !== "ok") return null;
    setSaved(result.targets);
    writeCache(slugOrId, endpoint, result.targets);
    return result.targets;
  }

  /** The subscription to send, made (or remade for another VAPID key) when needed. */
  async function ensureSubscription(): Promise<PushSubscription | SaveOutcome> {
    let registration: ServiceWorkerRegistration;
    try {
      registration = await workerReady();
    } catch {
      setPhase("error");
      return { kind: "workerUnavailable" };
    }
    try {
      let subscription = await registration.pushManager.getSubscription();
      if (subscription && !subscriptionKeyMatches(subscription.options?.applicationServerKey, vapidPublicKey)) {
        // Made with another key (the operator rotated the VAPID keys): the
        // push service would refuse our messages, so replace it.
        await subscription.unsubscribe();
        subscription = null;
      }
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }
      return subscription;
    } catch {
      return { kind: "subscribeFailed" };
    }
  }

  async function send(subscription: PushSubscription, targets: PushFollowTargetView[]): Promise<SaveOutcome> {
    const body = subscriptionBody(subscription.toJSON());
    if (!body) return { kind: "subscribeFailed" };
    let result: FollowsResult;
    try {
      result = await saveFollows(slugOrId, { subscription: body, locale, targets: stripNames(targets) });
    } catch {
      return { kind: "network" };
    }
    if (result.kind === "ok") {
      setSaved(result.targets);
      setEndpoint(body.endpoint);
      writeCache(slugOrId, body.endpoint, result.targets);
    }
    return result;
  }

  /** The Save click: permission (first, inside the tap), subscription, PUT. */
  async function save(targets: PushFollowTargetView[]): Promise<SaveOutcome> {
    const permissionRequest =
      Notification.permission === "granted" ? Promise.resolve<NotificationPermission>("granted") : Notification.requestPermission();
    setBusy(true);
    try {
      const permission = await permissionRequest;
      if (permission === "denied") {
        setPhase("denied");
        return { kind: "permissionDenied" };
      }
      if (permission !== "granted") return { kind: "permissionDismissed" };
      const subscription = await ensureSubscription();
      if ("kind" in subscription) return subscription;
      const outcome = await send(subscription, targets);
      if (outcome.kind === "ok") setPhase("subscribed");
      return outcome;
    } finally {
      setBusy(false);
    }
  }

  /**
   * "Stop all notifications" for this tournament: PUT an empty set. The
   * browser subscription is left in place on purpose: the device may follow
   * other tournaments with it, which this page cannot see; when it follows
   * nothing anywhere any more the server deletes the subscription row itself,
   * and a leftover browser subscription is harmless (nothing is sent to it).
   */
  async function stopAll(): Promise<SaveOutcome> {
    setBusy(true);
    try {
      const registration = await workerReady().catch(() => null);
      if (!registration) {
        setPhase("error");
        return { kind: "workerUnavailable" };
      }
      const subscription = await registration.pushManager.getSubscription().catch(() => null);
      if (!subscription) {
        setSaved([]);
        return { kind: "ok", targets: [] };
      }
      return await send(subscription, []);
    } finally {
      setBusy(false);
    }
  }

  return { phase, saved, busy, refresh, save, stopAll };
}
