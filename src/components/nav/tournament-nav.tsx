"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { GroupLink } from "@/components/wam/group-link";
import { activeNavHref } from "./active-path";
import { getTournamentTabs } from "@/lib/nav/tournament-tabs";

interface TournamentNavProps {
  tournamentId: string;
  /** @deprecated Now rendered by the per-page TournamentHero. Kept for prop compat. */
  tournamentName?: string;
  tournamentType: string;
  registrationOpen: boolean;
  checkInEnabled: boolean;
  canAccessConfig?: boolean;
  /** Foreign arbiter viewing read-only: hides operational tabs. */
  readOnly?: boolean;
  /** Online play is on: shows the Online tab. */
  onlinePlay?: boolean;
  /** The tournament has an entry fee: the Fees tab. */
  entryFees?: boolean;
  /** @deprecated Now rendered by the per-page TournamentHero. */
  publicSlug?: string | null;
}

/**
 * Tournament tab strip — sticky just under the hero rendered by each page.
 * The breadcrumb + title + public-view link moved into <TournamentHero> so
 * the chrome lines up with the Board Grid visual system.
 */
export function TournamentNav({
  tournamentId,
  tournamentType,
  registrationOpen,
  checkInEnabled,
  canAccessConfig = true,
  readOnly = false,
  onlinePlay = false,
  entryFees = false,
}: TournamentNavProps) {
  const t = useTranslations("tournamentNav");
  const ta = useTranslations("a11y");
  const pathname = usePathname();
  const basePath = `/tournaments/${tournamentId}`;

  const tabs = getTournamentTabs({
    tournamentType,
    registrationOpen,
    checkInEnabled,
    canAccessConfig,
    readOnly,
    onlinePlay,
    entryFees,
  });
  // The overview tab's href (the base path) prefixes every other tab: only
  // the most specific match is the current tab.
  const activeHref = activeNavHref(
    pathname ?? "",
    tabs.map((tab) => `${basePath}${tab.path}`),
  );

  return (
    <div className="bg-tabs" role="tablist" aria-label={ta("tournamentSections")}>
      {tabs.map((tab) => {
        const href = `${basePath}${tab.path}`;
        const isActive = href === activeHref;
        // Per-section help text shown on hover/focus so an arbiter can tell the
        // sections apart without opening each one. Guarded with t.has so a
        // future tab without a help string degrades to no tooltip.
        const helpKey = `help.${tab.labelKey}`;
        const help = t.has(helpKey) ? t(helpKey) : undefined;

        return (
          <GroupLink
            key={tab.path}
            href={href}
            role="tab"
            aria-current={isActive ? "page" : undefined}
            aria-selected={isActive}
            title={help}
            aria-label={help ? `${t(tab.labelKey)} — ${help}` : undefined}
            className={`t ${isActive ? "on" : ""}`}
          >
            {t(tab.labelKey)}
          </GroupLink>
        );
      })}
    </div>
  );
}
