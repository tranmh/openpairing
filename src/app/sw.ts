/// <reference no-default-lib="true" />
/// <reference lib="esnext" />
/// <reference lib="webworker" />
import { defaultCache } from "@serwist/turbopack/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { NetworkFirst, NetworkOnly, Serwist } from "serwist";
import {
  buildNotification,
  chooseClickTarget,
  notificationClickUrl,
  parsePushPayload,
} from "../lib/sw/push";
import { bypassesWorker } from "../lib/sw/network-only";
import { orderedRuntimeCaching } from "../lib/sw/runtime-caching";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  // Never from a cache: the API and the pages behind the login; then the
  // public tournament pages for offline viewing; then the defaults. The
  // order is the behaviour (src/lib/sw/runtime-caching.ts).
  runtimeCaching: orderedRuntimeCaching({
    networkOnly: new NetworkOnly(),
    tournamentPages: new NetworkFirst({
      cacheName: "tournament-pages",
      networkTimeoutSeconds: 5,
    }),
    defaults: defaultCache,
  }),
  fallbacks: {
    entries: [
      {
        url: "/offline",
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

// Registered before serwist's listeners, so a cross-origin request never
// reaches them and the browser fetches it under the page's CSP (see
// bypassesWorker in src/lib/sw/network-only.ts).
self.addEventListener("fetch", (event) => {
  if (bypassesWorker(event.request.url, self.location.origin)) {
    event.stopImmediatePropagation();
  }
});

serwist.addEventListeners();

// Web push (docs/plans/web-push-notifications.md). Every push shows a
// notification, a malformed one included: the subscription is
// userVisibleOnly.
self.addEventListener("push", (event) => {
  let text: string | null = null;
  try {
    text = event.data ? event.data.text() : null;
  } catch {
    text = null;
  }
  const { title, options } = buildNotification(
    parsePushPayload(text, self.location.origin),
  );
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const origin = self.location.origin;
  const path = notificationClickUrl(event.notification.data, origin);
  event.waitUntil(openNotificationTarget(path, origin));
});

async function openNotificationTarget(path: string, origin: string): Promise<void> {
  const url = new URL(path, origin).href;
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const target = chooseClickTarget(windows, path, origin);
  if (target.action === "focus") {
    await target.client.focus();
    return;
  }
  if (target.action === "navigate") {
    try {
      // Rejects for a window this worker does not control.
      const navigated = await target.client.navigate(url);
      if (navigated) {
        await navigated.focus();
        return;
      }
    } catch {
      // fall through to a new window
    }
  }
  await self.clients.openWindow(url);
}
