/**
 * Pure decisions of the "Notify me" button and dialog
 * (docs/plans/web-push-notifications.md §6, Journeys A–E): what this browser
 * can do, the VAPID key bytes, the follow set and its 20-target limit, the
 * player search, and the `?follow=` preselection. No DOM: the hook reads the
 * browser and passes plain values in.
 */
import { MAX_PUSH_FOLLOW_TARGETS, type PushFollowTarget } from "@/lib/push/follows";
import type { PushFollowTargetView } from "@/lib/push/follow-store";
import { normalizeGermanName } from "@/lib/rating-lists/name-normalize";

export { MAX_PUSH_FOLLOW_TARGETS };
export type { PushFollowTarget, PushFollowTargetView };

/** What the dialog shows (Journeys A–E). */
export type PushState = "unsupported" | "ios-needs-install" | "denied" | "ready" | "subscribed";

/** What the browser offers, read by the hook (`readPushCapabilities`). */
export interface PushCapabilities {
  userAgent: string;
  /** `navigator.maxTouchPoints`: iPadOS reports itself as a Mac, with touch. */
  maxTouchPoints: number;
  /** Opened from the home screen (`display-mode: standalone` or iOS `navigator.standalone`). */
  standalone: boolean;
  secureContext: boolean;
  hasServiceWorker: boolean;
  /** `PushManager` exists: missing in in-app browsers of messengers and in an iOS tab. */
  hasPushManager: boolean;
  hasNotification: boolean;
  /** `Notification.permission`, null without the Notification API. */
  permission: NotificationPermission | null;
}

/** iPhone, iPod, iPad, and an iPad on iPadOS 13+ that reports itself as a Mac with a touch screen. */
export function isIOS(userAgent: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

/**
 * The iOS version a user agent names (`OS 17_4` on iPhone, `Version/17.4` on
 * an iPad posing as a Mac), or null.
 */
export function iosVersion(userAgent: string): number | null {
  const os = userAgent.match(/OS (\d+)[_.](\d+)/);
  if (os && /iPhone|iPad|iPod/.test(userAgent)) return Number(os[1]) + Number(os[2]) / 100;
  const version = userAgent.match(/Version\/(\d+)\.(\d+)/);
  if (version) return Number(version[1]) + Number(version[2]) / 100;
  return null;
}

/** iOS delivers web push to home-screen apps from 16.4 on. */
const IOS_PUSH_MIN_VERSION = 16.04;

/**
 * In-app browsers of messengers and social apps (a link tapped in WhatsApp,
 * Instagram, Facebook, …): no push, and on iOS no "Add to Home Screen" either.
 */
const IN_APP_BROWSER = /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|Telegram|Snapchat|MicroMessenger|TikTok|musical_ly|LinkedInApp|Twitter|GSA\//;

export function isInAppBrowser(userAgent: string): boolean {
  return IN_APP_BROWSER.test(userAgent);
}

/**
 * The dialog's state. Order matters: an iPhone tab has no `PushManager`
 * at all, so the home-screen step is checked before the push APIs; a
 * denied permission wins over an existing subscription (nothing arrives).
 */
export function detectPushState(caps: PushCapabilities, hasSubscription: boolean): PushState {
  const ios = isIOS(caps.userAgent, caps.maxTouchPoints);
  if (ios) {
    if (isInAppBrowser(caps.userAgent)) return "unsupported";
    const version = iosVersion(caps.userAgent);
    if (version !== null && version < IOS_PUSH_MIN_VERSION) return "unsupported";
    if (!caps.standalone) return "ios-needs-install";
  }
  if (!caps.secureContext || !caps.hasServiceWorker || !caps.hasPushManager || !caps.hasNotification) {
    return "unsupported";
  }
  if (caps.permission === "denied") return "denied";
  if (hasSubscription && caps.permission === "granted") return "subscribed";
  return "ready";
}

/** The states in which the name picker is shown. */
export function canPick(state: PushState): boolean {
  return state === "ready" || state === "subscribed";
}

/** A base64url VAPID public key as the bytes `pushManager.subscribe` wants. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/**
 * Whether an existing subscription was made with this VAPID key. A browser
 * that does not report the key (null) is taken as matching; a subscription
 * made with another key (the operator rotated the keys) must be replaced.
 */
export function subscriptionKeyMatches(subscriptionKey: ArrayBuffer | null | undefined, vapidPublicKey: string): boolean {
  if (!subscriptionKey) return true;
  const a = new Uint8Array(subscriptionKey);
  const b = urlBase64ToUint8Array(vapidPublicKey);
  if (a.length !== b.length) return false;
  return a.every((byte, i) => byte === b[i]);
}

/** `PushSubscription.toJSON()` as the PUT body wants it, or null when the browser left out a part. */
export function subscriptionBody(
  json: { endpoint?: string; keys?: Record<string, string> } | null | undefined,
): { endpoint: string; keys: { p256dh: string; auth: string } } | null {
  const endpoint = json?.endpoint;
  const p256dh = json?.keys?.p256dh;
  const auth = json?.keys?.auth;
  if (!endpoint || !p256dh || !auth) return null;
  return { endpoint, keys: { p256dh, auth } };
}

// ─── The follow set ─────────────────────────────────────────────────────────

/** A target's identity (the server's duplicate check uses the same split). */
export function targetKey(target: PushFollowTarget | PushFollowTargetView): string {
  if ("playerId" in target) return `p:${target.playerId}`;
  if ("teamId" in target) return `t:${target.teamId}`;
  return "all";
}

export function hasTarget(targets: readonly PushFollowTargetView[], target: PushFollowTarget): boolean {
  const key = targetKey(target);
  return targets.some((t) => targetKey(t) === key);
}

export function isLimitReached(targets: readonly PushFollowTargetView[], max = MAX_PUSH_FOLLOW_TARGETS): boolean {
  return targets.length >= max;
}

/**
 * Adds or removes a target. Adding past the limit changes nothing and says
 * so (`refused`), so the dialog can explain instead of silently ignoring.
 */
export function toggleTarget(
  targets: readonly PushFollowTargetView[],
  target: PushFollowTargetView,
  max = MAX_PUSH_FOLLOW_TARGETS,
): { targets: PushFollowTargetView[]; refused: boolean } {
  const key = targetKey(target);
  if (targets.some((t) => targetKey(t) === key)) {
    return { targets: targets.filter((t) => targetKey(t) !== key), refused: false };
  }
  if (targets.length >= max) return { targets: [...targets], refused: true };
  return { targets: [...targets, target], refused: false };
}

/** The request's targets: the route's schema is strict, so the names go. */
export function stripNames(targets: readonly PushFollowTargetView[]): PushFollowTarget[] {
  return targets.map((t): PushFollowTarget => {
    if ("playerId" in t) return { playerId: t.playerId };
    if ("teamId" in t) return { teamId: t.teamId };
    return { tournament: true };
  });
}

/** Same set of targets, in any order (the dialog's dirty check). */
export function sameTargets(a: readonly PushFollowTargetView[], b: readonly PushFollowTargetView[]): boolean {
  if (a.length !== b.length) return false;
  const keys = new Set(a.map(targetKey));
  return b.every((t) => keys.has(targetKey(t)));
}

// ─── Player search ──────────────────────────────────────────────────────────

export interface PushPlayerOption {
  id: string;
  name: string;
  startingRank?: number | null;
  teamName?: string | null;
}

export interface PushTeamOption {
  id: string;
  name: string;
}

/** How many matches the list renders; the rest is counted, never silently dropped. */
export const PUSH_PLAYER_LIST_LIMIT = 50;

/** Lowercase, accents stripped, whitespace collapsed ("Müller" → "muller", "José" → "jose"). */
function foldAccents(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Case- and diacritics-insensitive name match: "muller" and "mueller" both
 * find "Müller" (accent fold, and the German fold of `normalizeGermanName`
 * used for rating-list search), "weiss" finds "Weiß". A number matches the
 * starting rank.
 */
export function matchesPlayerQuery(player: PushPlayerOption, query: string): boolean {
  const needle = query.trim();
  if (!needle) return true;
  if (/^\d+$/.test(needle) && player.startingRank != null && String(player.startingRank) === needle) return true;
  const accent = foldAccents(needle);
  const german = normalizeGermanName(needle);
  return (
    foldAccents(player.name).includes(accent) ||
    normalizeGermanName(player.name).includes(german) ||
    foldAccents(normalizeGermanName(player.name)).includes(accent)
  );
}

/** The matches to render (at most `limit`) and how many more match. */
export function filterPlayers<P extends PushPlayerOption>(
  players: readonly P[],
  query: string,
  limit = PUSH_PLAYER_LIST_LIMIT,
): { shown: P[]; total: number; hidden: number } {
  const matches = players.filter((p) => matchesPlayerQuery(p, query));
  const shown = matches.slice(0, limit);
  return { shown, total: matches.length, hidden: matches.length - shown.length };
}

/** The player `?follow=<playerId>` names when it is one of this tournament's, else null. */
export function readFollowParam<P extends PushPlayerOption>(
  params: { get(name: string): string | null } | null | undefined,
  players: readonly P[],
): P | null {
  const id = params?.get("follow")?.trim();
  if (!id) return null;
  return players.find((p) => p.id === id) ?? null;
}

/**
 * The selection the dialog opens with: what the device follows, plus the
 * `?follow=` player when there is room (`refused` when there was not).
 */
export function initialSelection(
  saved: readonly PushFollowTargetView[],
  followPlayer: PushPlayerOption | null,
  max = MAX_PUSH_FOLLOW_TARGETS,
): { targets: PushFollowTargetView[]; refused: boolean } {
  if (!followPlayer || hasTarget(saved, { playerId: followPlayer.id })) return { targets: [...saved], refused: false };
  return toggleTarget(saved, { playerId: followPlayer.id, name: followPlayer.name }, max);
}

/** localStorage key of the follow set last read or saved for this tournament on this device. */
export function followCacheKey(slugOrId: string): string {
  return `op2.push.follows.${slugOrId}`;
}

/** How long a cached follow set is trusted before a page load asks the server again. */
export const FOLLOW_CACHE_MAX_AGE_MS = 30 * 60 * 1000;

/** What localStorage keeps per tournament: the subscription, its targets, when the server last confirmed them. */
export interface FollowCacheEntry {
  endpoint: string;
  targets: PushFollowTargetView[];
  /** Epoch ms; null for entries written before the timestamp existed. */
  checkedAt: number | null;
}

export function serializeFollowCache(endpoint: string, targets: readonly PushFollowTargetView[], now: number): string {
  return JSON.stringify({ endpoint, targets, checkedAt: now });
}

/** The cache entry, whatever subscription it belongs to; null when absent or unreadable. */
export function readFollowCacheEntry(raw: string | null): FollowCacheEntry | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { endpoint, targets, checkedAt } = parsed as { endpoint?: unknown; targets?: unknown; checkedAt?: unknown };
    if (typeof endpoint !== "string" || !endpoint || !Array.isArray(targets)) return null;
    return {
      endpoint,
      targets: targets.filter(isTargetView),
      checkedAt: typeof checkedAt === "number" && Number.isFinite(checkedAt) ? checkedAt : null,
    };
  } catch {
    return null;
  }
}

/**
 * What a page load does with the cached follows of a device that has a push
 * subscription:
 * - `use`: a fresh entry of this subscription; no request (a hall of players
 *   behind one IP must not spend the query route's per-IP limit on page loads).
 * - `revalidate`: this subscription's entry is older than
 *   `FOLLOW_CACHE_MAX_AGE_MS` (or has no timestamp, or one in the future):
 *   show it and ask the server in the background, which may have dropped the
 *   follows meanwhile (backup restore, prune job, push service 404/410).
 * - `resave`: the entry belongs to another endpoint (the browser rotated its
 *   subscription) and the permission is still granted: PUT the cached targets
 *   with the current subscription; the server's follows sit under the dead
 *   endpoint otherwise. Never without a granted permission: a prompt may only
 *   come from the Save click.
 * - `query`: anything else; ask the server about the current endpoint.
 */
export type CacheAction = "use" | "revalidate" | "resave" | "query";

export function cacheAction(
  entry: FollowCacheEntry | null,
  currentEndpoint: string,
  permission: NotificationPermission | null,
  now: number,
): CacheAction {
  if (!entry) return "query";
  if (entry.endpoint !== currentEndpoint) {
    return permission === "granted" && entry.targets.length > 0 ? "resave" : "query";
  }
  if (entry.checkedAt === null) return "revalidate";
  const age = now - entry.checkedAt;
  return age < 0 || age > FOLLOW_CACHE_MAX_AGE_MS ? "revalidate" : "use";
}

function isTargetView(value: unknown): value is PushFollowTargetView {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if (v.tournament === true) return true;
  return (typeof v.playerId === "string" || typeof v.teamId === "string") && typeof v.name === "string";
}
