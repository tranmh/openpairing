"use client";

import type { ReactNode } from "react";
import { UncrawledLink } from "./uncrawled-link";

/**
 * The "claim this profile" link of an unclaimed player page. The URL is built
 * here, in the browser: a server page passing it as a prop would put it into
 * the page's RSC payload, where a scraper finds it as text (see UncrawledLink).
 */
export function ClaimProfileLink({
  profileKey,
  children,
}: {
  profileKey: string;
  children: ReactNode;
}) {
  return (
    <UncrawledLink
      to={claimProfileHref(profileKey)}
      style={{
        color: "var(--bg-accent)",
        textDecoration: "underline",
        marginLeft: 6,
        padding: 0,
        background: "none",
        fontSize: "inherit",
      }}
    >
      {children}
    </UncrawledLink>
  );
}

export function claimProfileHref(profileKey: string): string {
  return `/public/profile/claim?key=${encodeURIComponent(profileKey)}`;
}
