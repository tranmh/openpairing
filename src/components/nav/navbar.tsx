import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ActiveLink } from "./active-link";
import { BrandMark } from "./brand-mark";
import { ReadingSwitches } from "./reading-switches";
import { UserMenu } from "./user-menu";
import { MobileNav } from "./mobile-nav";
import { MoreMenu } from "./more-menu";
import { accountLinks, barLinks, navLabelPath, splitNavLinks } from "./nav-links";
import { inlineNavClasses } from "./inline-nav";
import { OfflineBadge } from "@/components/offline/offline-badge";
import { offlineAccountLinks } from "@/components/offline/offline-nav";
import { isOfflineProfile } from "@/lib/offline/profile";

/**
 * The top bar of every page: the same entries in the same order for every
 * visitor. Only its right end differs: "Sign in", or the account's menu.
 */
export async function Navbar() {
  const session = await auth();
  const t = await getTranslations("nav");
  const ta = await getTranslations("a11y");
  // Root-scoped resolver for link labels borrowed from other namespaces
  // (dotted labelKeys, e.g. rankings.presets.default).
  const tRoot = await getTranslations();
  const locale = await getLocale();
  const account = session?.user
    ? {
        name: session.user.name ?? "",
        role: session.user.role ?? "",
        links: [
          ...accountLinks({ role: session.user.role ?? "", clubs: !isOfflineProfile() }),
          ...offlineAccountLinks(session.user.role ?? ""),
        ],
      }
    : null;
  // Wide screens: primary links inline, the rest in the "More" dropdown;
  // the hamburger sheet always lists every link.
  const { primary, more } = splitNavLinks(barLinks);
  const inlineNav = inlineNavClasses(locale);

  return (
    // @container: the inline row and the hamburger switch on the header's
    // own width, at a threshold per locale (inline-nav.ts) — the row is used
    // only where it fits on one line.
    <header className="bg-top @container sticky top-0 z-40 print:hidden">
      <div className={`nav-burger flex shrink-0 items-center ${inlineNav.hamburger}`}>
        <MobileNav account={account} />
      </div>

      <Link href="/" className="bg-logo shrink-0">
        <BrandMark tile className="mark" />
        OpenPairing
      </Link>
      {/* Offline profile only (renders nothing on the hosted platform). */}
      <OfflineBadge />

      {/* min-w-0 + flex-wrap are only a safety net for an unmeasured,
          longer translation: a wrapped row beats a page that scrolls
          sideways. */}
      <nav
        aria-label={ta("mainNav")}
        className={`hidden nav-inline ${inlineNav.nav} min-w-0 flex-wrap items-center gap-x-5 gap-y-1`}
      >
        {primary.map((link) => (
          <ActiveLink
            key={link.href}
            href={link.href}
            className="whitespace-nowrap"
            activeClassName="on"
            inactiveClassName=""
            // Inline row + "More" are one menu: only the most specific entry is active.
            menuHrefs={barLinks}
          >
            {tRoot(navLabelPath(link.labelKey))}
          </ActiveLink>
        ))}
        {more.length > 0 && <MoreMenu links={more} menuHrefs={barLinks} />}
      </nav>

      <span className="spacer" />

      <div className="hidden sm:flex shrink-0 items-center gap-2">
        <ReadingSwitches compact />
        <LanguageSwitcher />
      </div>
      {account ? (
        <UserMenu userName={account.name} userRole={account.role} links={account.links} />
      ) : (
        <Link href="/login" className="bg-btn acc sm shrink-0">
          {t("login")}
        </Link>
      )}
    </header>
  );
}
