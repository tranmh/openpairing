"use client";

import { useCallback, useEffect, useState } from "react";
import {
  COOKIE_NAME,
  MAX_SAVED_IDS,
  parseSavedCookie,
  serializeSavedCookie,
  toggleSavedId,
} from "./saved-tournaments";

const ONE_YEAR = 60 * 60 * 24 * 365;

function readCookie(): string[] {
  if (typeof document === "undefined") return [];
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE_NAME}=`));
  if (!match) return [];
  return parseSavedCookie(match.slice(COOKIE_NAME.length + 1));
}

function writeCookie(ids: string[]): void {
  if (typeof document === "undefined") return;
  const value = serializeSavedCookie(ids);
  document.cookie = `${COOKIE_NAME}=${value}; Max-Age=${ONE_YEAR}; SameSite=Lax; Path=/`;
}

export function useSavedTournaments() {
  const [saved, setSaved] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time post-hydration read of the saved-IDs cookie
    setSaved(readCookie());
    setHydrated(true);
  }, []);

  const toggle = useCallback((id: string) => {
    setSaved((prev) => {
      const next = toggleSavedId(prev, id);
      writeCookie(next);
      return next;
    });
  }, []);

  const isSaved = useCallback((id: string) => saved.includes(id), [saved]);

  return { saved, toggle, isSaved, hydrated, max: MAX_SAVED_IDS };
}
