"use client";

import {
  buildPublicTournamentUrl,
  publicSubpathFor,
  type PublicSurface,
} from "@/lib/url/public-url";
import { useOrigin } from "@/lib/url/use-origin";
import { PrintButton } from "./print-button";
import { PrintBanner } from "./print-banner";

export interface DashboardPrintRowProps {
  slugOrId: string;
  surface: PublicSurface;
  /** Optional override for the on-screen button label. */
  label?: string;
}

/**
 * Renders the on-screen Print button + the print-only ♻ banner on dashboard
 * tournament pages (Players, Standings, Registrations, Check-in).
 *
 * The live URL points at the public-facing version of the same surface so
 * organisers can hand visitors a phone-friendly link instead of paper.
 */
export function DashboardPrintRow({
  slugOrId,
  surface,
  label,
}: DashboardPrintRowProps) {
  const origin = useOrigin();
  const liveUrl = origin
    ? buildPublicTournamentUrl(origin, slugOrId, publicSubpathFor(surface))
    : "";
  if (!liveUrl) return null;
  return (
    <>
      <PrintBanner liveUrl={liveUrl} />
      <div className="flex justify-end print:hidden">
        <PrintButton liveUrl={liveUrl} label={label} variant="ghost" />
      </div>
    </>
  );
}
