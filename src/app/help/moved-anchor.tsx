"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Sends `/help#section` to the page the section stands on now
 * (`movedHelpAnchors`). The part after `#` never reaches the server, so this
 * cannot be a redirect there.
 */
export function MovedHelpAnchor({ moved }: { moved: Record<string, string> }) {
  const router = useRouter();
  useEffect(() => {
    const follow = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (id && Object.hasOwn(moved, id)) router.replace(`${moved[id]}#${id}`);
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [moved, router]);
  return null;
}
