"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Eye } from "lucide-react";
import { publicSubpathForDashboardSegment } from "@/lib/url/public-url";

/**
 * "Öffentliche Ansicht" button in the tournament hero. Client-side so it can
 * read the current dashboard tab from the pathname and land on the PUBLIC
 * TWIN of that tab (standings → standings, pairings → pairings, media →
 * photos, …) instead of always dropping the arbiter on the public landing
 * page.
 */
export function PublicViewLink({
  basePath,
  label,
}: {
  /** `/public/tournaments/{slugOrId}` */
  basePath: string;
  label: string;
}) {
  const pathname = usePathname();
  // /tournaments/{id}/{segment}/... → segment ("" on the overview).
  const segment = pathname.split("/").filter(Boolean)[2];
  return (
    <Link
      href={`${basePath}${publicSubpathForDashboardSegment(segment)}`}
      className="bg-btn ghost on-dark sm"
    >
      <Eye className="size-3.5" aria-hidden="true" />
      {label}
    </Link>
  );
}
