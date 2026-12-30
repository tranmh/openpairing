"use client";

import { usePageRefresh } from "@/components/pairing/use-page-refresh";

/** Keeps a public server page current: fetched again every few seconds while the tab is on show. Renders nothing. */
export function PageRefresher() {
  usePageRefresh(true);
  return null;
}
