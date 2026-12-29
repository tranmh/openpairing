"use client";

import { usePathname } from "next/navigation";
import { useOrigin } from "@/lib/url/use-origin";
import { PrintButton } from "@/components/print/print-button";

/**
 * Print button used on public tournament pages.
 *
 * Resolves the live URL from the current `window.location.origin` plus
 * pathname (so the dialog points the user to the page they were already
 * viewing). Renders nothing during SSR to avoid hydration mismatch.
 */
export function PublicPrintButton({ label }: { label?: string }) {
  const pathname = usePathname();
  const origin = useOrigin();
  if (!origin) return null;
  const liveUrl = `${origin}${pathname}`;
  return <PrintButton liveUrl={liveUrl} label={label} variant="ghost" />;
}
