"use client";

import { usePathname } from "next/navigation";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

/**
 * Maps the active public-tournament sub-route to its per-feature JSON download
 * URL, or null for tabs that have no JSON file (games, activity, photos,
 * portal, register, description). Exported for unit testing.
 */
export function resolveSectionHref(
  pathname: string,
  basePath: string,
  apiBase: string,
): string | null {
  const p = pathname.replace(/\/+$/, "");
  if (p === basePath) return `${apiBase}/standings.json`;
  const rest = p.startsWith(basePath) ? p.slice(basePath.length) : "";

  const playerMatch = rest.match(/^\/players\/([^/]+)$/);
  if (playerMatch) return `${apiBase}/players/${playerMatch[1]}/player.json`;

  switch (rest) {
    case "/pairings":
      return `${apiBase}/pairings.json`;
    case "/crosstable":
      return `${apiBase}/crosstable.json`;
    case "/players":
      return `${apiBase}/players.json`;
    case "/bracket":
      return `${apiBase}/bracket.json`;
    default:
      return null;
  }
}

/**
 * "Export" dropdown rendered next to the print button on public tournament
 * pages. Offers the active view's JSON file (where one exists) plus the full
 * tournament bundle. Links point at the public `*.json` routes, which force a
 * file download via `Content-Disposition`.
 */
export function PublicExportMenu({ slug }: { slug: string }) {
  const t = useTranslations("publicExport");
  const pathname = usePathname();
  const basePath = `/public/tournaments/${slug}`;
  const apiBase = `/api/public/tournaments/${slug}`;
  const thisViewHref = resolveSectionHref(pathname, basePath, apiBase);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="sm" className="print:hidden gap-1.5" />
        }
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        {t("export")}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {thisViewHref && (
          <DropdownMenuItem
            render={<a href={thisViewHref} download data-testid="export-this-view" />}
          >
            {t("thisView")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          render={
            <a
              href={`${apiBase}/tournament.json`}
              download
              data-testid="export-full-tournament"
            />
          }
        >
          {t("fullTournament")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
