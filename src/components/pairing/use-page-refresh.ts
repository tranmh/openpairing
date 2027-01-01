"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

const EVERY_MS = 8_000;

/**
 * Fetches the server page again every few seconds while `active` and the tab
 * is on show, so results entered elsewhere appear without a reload. `busy`: a
 * request of this view is under way — its answer comes first.
 */
export function usePageRefresh(active: boolean, busy: () => boolean = () => false) {
  const router = useRouter();
  const busyRef = useRef(busy);
  useEffect(() => {
    busyRef.current = busy;
  });
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && !busyRef.current()) router.refresh();
    }, EVERY_MS);
    return () => clearInterval(id);
  }, [active, router]);
}
