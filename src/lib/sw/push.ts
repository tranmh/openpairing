/**
 * Pure parts of the service worker's push handling (`src/app/sw.ts`):
 * reading a push payload, building the notification, sanitising the URL a
 * click opens and choosing the window that shows it. No worker globals here,
 * so the module is unit-tested in node (`__tests__/push.test.ts`).
 *
 * The payload is the JSON the server sends (`src/lib/push/`):
 * `{ title, body, tag, url }`.
 */

import { isPersonalPagePath } from "./network-only";

export const NOTIFICATION_ICON = "/icons/icon-192.png";
/** Monochrome (white on transparent): Android draws only its alpha channel. */
export const NOTIFICATION_BADGE = "/icons/badge-96.png";
/** Shown when a push arrives without a readable payload. Not translated: the
 * worker has no locale, and a push must always show a notification. */
export const FALLBACK_TITLE = "OpenPairing";
export const FALLBACK_URL = "/";

export interface PushPayload {
  title: string;
  body: string;
  /** Empty when the payload had none: then the notification has no tag. */
  tag: string;
  /** Same-origin path (see `sanitizeNotificationUrl`). */
  url: string;
}

/** `NotificationOptions` plus `renotify`, which TypeScript's lib leaves out. */
export interface PushNotificationOptions {
  body: string;
  tag?: string;
  renotify?: boolean;
  icon: string;
  badge: string;
  data: { url: string };
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Reads a push payload's text. Never throws: a missing, non-JSON or
 * malformed payload becomes the fallback notification, because a push the
 * worker does not show a notification for counts against the site
 * (userVisibleOnly).
 */
export function parsePushPayload(
  text: string | null | undefined,
  origin: string,
): PushPayload {
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { title: FALLBACK_TITLE, body: "", tag: "", url: FALLBACK_URL };
  }
  const record = parsed as Record<string, unknown>;
  return {
    title: stringField(record, "title") || FALLBACK_TITLE,
    body: stringField(record, "body"),
    tag: stringField(record, "tag"),
    url: sanitizeNotificationUrl(record.url, origin),
  };
}

/**
 * The `showNotification` arguments for a payload. `renotify` is set only with
 * a tag: browsers throw a TypeError for `renotify` without one.
 */
export function buildNotification(payload: PushPayload): {
  title: string;
  options: PushNotificationOptions;
} {
  const options: PushNotificationOptions = {
    body: payload.body,
    icon: NOTIFICATION_ICON,
    badge: NOTIFICATION_BADGE,
    data: { url: payload.url },
  };
  if (payload.tag) {
    options.tag = payload.tag;
    options.renotify = true;
  }
  return { title: payload.title, options };
}

/**
 * The path a notification click may open: a relative, same-origin path
 * (`/public/tournaments/…`). Anything else — absolute URLs, protocol-relative
 * `//host`, backslash tricks, `javascript:` — becomes `/`.
 */
export function sanitizeNotificationUrl(raw: unknown, origin: string): string {
  if (typeof raw !== "string") return FALLBACK_URL;
  const value = raw.trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return FALLBACK_URL;
  }
  let resolved: URL;
  try {
    resolved = new URL(value, origin);
  } catch {
    return FALLBACK_URL;
  }
  if (resolved.origin !== new URL(origin).origin) return FALLBACK_URL;
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

/** The URL a click opens, from the notification's `data`. */
export function notificationClickUrl(data: unknown, origin: string): string {
  const url =
    typeof data === "object" && data !== null
      ? (data as Record<string, unknown>).url
      : undefined;
  return sanitizeNotificationUrl(url, origin);
}

/** The part of a `WindowClient` the choice needs. */
export interface WindowClientLike {
  url: string;
}

export type ClickTarget<C extends WindowClientLike> =
  | { action: "focus"; client: C }
  | { action: "navigate"; client: C }
  | { action: "open" };

function isPublicPath(pathname: string): boolean {
  return pathname === "/public" || pathname.startsWith("/public/");
}

/** A window a click may navigate away: a public page that is not personal
 * (registration form, player portal, … — `isPersonalPagePath`). */
function isNavigablePath(pathname: string): boolean {
  return isPublicPath(pathname) && !isPersonalPagePath(pathname);
}

/**
 * Which window shows a clicked notification's page (`path` from
 * `sanitizeNotificationUrl`):
 * 1. a window already on that page → focus it;
 * 2. else a same-origin window on a public page (`/public/…`, read-only) →
 *    navigate it there;
 * 3. else open a new window.
 * A window outside `/public/` is never navigated away: it may be an arbiter's
 * dashboard with an unsaved form. Nor is a personal public page
 * (`isPersonalPagePath`: a registration form being filled in, the player
 * portal).
 */
export function chooseClickTarget<C extends WindowClientLike>(
  clients: readonly C[],
  path: string,
  origin: string,
): ClickTarget<C> {
  const target = new URL(path, origin);
  const sameOrigin: { client: C; url: URL }[] = [];
  for (const client of clients) {
    let url: URL;
    try {
      url = new URL(client.url);
    } catch {
      continue;
    }
    if (url.origin === target.origin) sameOrigin.push({ client, url });
  }

  const onPage = sameOrigin.find(
    ({ url }) =>
      url.pathname === target.pathname && url.search === target.search,
  );
  if (onPage) return { action: "focus", client: onPage.client };

  const publicWindow = sameOrigin.find(({ url }) => isNavigablePath(url.pathname));
  if (publicWindow) return { action: "navigate", client: publicWindow.client };

  return { action: "open" };
}
