import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ActiveLink } from "./active-link";
import { BrandMark } from "./brand-mark";
import { UserMenu } from "./user-menu";
import { MobileNav } from "./mobile-nav";
import { ModeToggle } from "./mode-toggle";
import { MoreMenu } from "./more-menu";
import { getDashboardLinks, navLabelPath, publicLinks, splitNavLinks } from "./nav-links";
import { inlineNavClasses, inlineNavTier } from "./inline-nav";
import { OfflineBadge } from "@/components/offline/offline-badge";
import { withOfflineNavLink } from "@/components/offline/offline-nav";
import { isOfflineProfile } from "@/lib/offline/profile";

interface NavbarProps {
  variant: "dashboard" | "public";
}

export async function Navbar({ variant }: NavbarProps) {
  const session = await auth();
  const t = await getTranslations("nav");
  const ta = await getTranslations("a11y");
  // Root-scoped resolver for link labels borrowed from other namespaces
  // (dotted labelKeys, e.g. rankings.presets.default).
  const tRoot = await getTranslations();
  const locale = await getLocale();
  const isAuthenticated = !!session?.user;
  const userName = (session?.user?.name as string) ?? "";
  const userRole = (session?.user as { role?: string })?.role ?? "";
  const links =
    variant === "dashboard" ? withOfflineNavLink(getDashboardLinks(userRole), userRole) : publicLinks;
  // Wide screens: primary links inline, the rest in the "More" dropdown;
  // the hamburger sheet always lists every link.
  const { primary, more } = splitNavLinks(links);
  // Inline row + "More" are one menu: only the most specific href is active.
  const menuHrefs = links.map((link) => link.href);
  const inlineNav = inlineNavClasses(inlineNavTier(variant, isAuthenticated, userRole), locale);

  return (
    // @container: the inline row and the hamburger switch on the header's
    // own width, at a threshold per header tier and locale (inline-nav.ts)
    // — the row is used only where it fits on one line.
    <header className="bg-top @container sticky top-0 z-40 print:hidden">
      <div className={`flex shrink-0 items-center ${inlineNav.hamburger}`}>
        <MobileNav
          links={links}
          isAuthenticated={isAuthenticated}
          userName={userName}
          userRole={userRole}
        />
      </div>

      <Link href="/" className="bg-logo shrink-0">
        <BrandMark tile className="mark" />
        OpenPairing
      </Link>
      {/* Offline profile only (renders nothing on the hosted platform). */}
      {variant === "dashboard" && <OfflineBadge />}

      {/* min-w-0 + flex-wrap are only a safety net for an unmeasured,
          longer translation: a wrapped row beats a page that scrolls
          sideways. */}
      <nav
        aria-label={ta("mainNav")}
        className={`hidden ${inlineNav.nav} min-w-0 flex-wrap items-center gap-x-5 gap-y-1`}
      >
        {primary.map((link) => (
          <ActiveLink
            key={link.href}
            href={link.href}
            className="whitespace-nowrap"
            activeClassName="on"
            inactiveClassName=""
            menuHrefs={menuHrefs}
          >
            {tRoot(navLabelPath(link.labelKey))}
          </ActiveLink>
        ))}
        {more.length > 0 && <MoreMenu links={more} menuHrefs={menuHrefs} />}
      </nav>

      <span className="spacer" />

      {isAuthenticated && (
        <div className="hidden md:flex shrink-0">
          <ModeToggle variant={variant} />
        </div>
      )}
      <div className="hidden sm:flex shrink-0 items-center">
        <LanguageSwitcher />
      </div>
      {isAuthenticated ? (
        <UserMenu userName={userName} userRole={userRole} leagueLink={!isOfflineProfile()} />
      ) : (
        <Link href="/login" className="bg-btn acc sm shrink-0">
          {t("login")}
        </Link>
      )}
    </header>
  );
}
