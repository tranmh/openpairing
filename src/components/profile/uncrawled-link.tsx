"use client";

import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";

/**
 * A link whose target never appears in the HTML: a button that navigates on
 * click. For the per-player links of a player page (claim form, compare
 * page): one URL per player, nothing a player page does not say. Production
 * logs (2026-12) showed a residential-proxy scraper (one request per IP,
 * faked Chrome headers) fetching every one of them despite robots.txt and
 * rel="nofollow"; an HTML scraper finds no href here, so it has nothing to
 * follow. Ctrl / Cmd / Shift / middle click still open a new tab.
 */
export function UncrawledLink({
  to,
  className,
  style,
  title,
  children,
}: {
  to: string;
  className?: string;
  style?: CSSProperties;
  title?: string;
  children: ReactNode;
}) {
  const router = useRouter();

  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      window.open(to, "_blank", "noopener");
      return;
    }
    router.push(to);
  };
  const onAuxClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (e.button === 1) window.open(to, "_blank", "noopener");
  };

  return (
    <button
      type="button"
      className={className}
      title={title}
      onClick={onClick}
      onAuxClick={onAuxClick}
      style={{
        border: 0,
        cursor: "pointer",
        font: "inherit",
        ...style,
      }}
    >
      {children}
    </button>
  );
}
