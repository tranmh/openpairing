import { canManageTournaments, isAdminTier } from "@/lib/roles";

/**
 * When the site header shows its inline link row instead of the hamburger.
 *
 * The header (`navbar.tsx`) is a CSS size container; the inline `<nav>` and
 * the hamburger switch at the same container width, picked per header tier
 * (and, for a measured outlier, per locale) because the rows differ in
 * length: logo, the `primary` links plus the "More" trigger, mode toggle,
 * language switcher, user menu or login button. Each threshold is the widest
 * single-line row measured across the locales it applies to (user name at
 * its 10rem truncation cap) plus ~3 % slack for platform font differences,
 * rounded up to 10 px, so the row never wraps and never widens the page;
 * below it the hamburger takes over. No JavaScript measurement, so no
 * layout shift.
 *
 * A container query compares the header's CONTENT box: the thresholds below
 * exclude the 2 x 32 px header padding (viewport width = threshold + 64,
 * plus a scrollbar where the platform has one). Two bounds:
 *   - <= 1200: inline at a 1280 px laptop with a 16 px scrollbar;
 *   - >= INLINE_NAV_FLOOR (1000): tablets up to 1024 px keep the hamburger.
 *
 * Measured single-line row widths, content box (widest locale, runner-up;
 * DE / EN), Nov 2026, with the secondary links under "More":
 *   public             855 (hy; el  838; de  788, en 747)  -> floor 1000
 *   publicSignedIn    1048 (el; ja 1035; de  988, en 975)  -> 1080
 *   dashboardPlayer    823 (hy; el  820; de  771, en 794)  -> floor 1000
 *   dashboardManager  1173 (hy; el 1045; de  972, en 933)  -> 1080, hy 1210
 *   dashboardAdmin    1236 (hy; el 1133; de 1028, en 989)  -> 1170, hy 1280
 * Armenian is the one outlier: its "Events" / "Rating lists" labels make the
 * manager and admin rows wider than the 1200 px content box a 1280 px laptop
 * leaves with a classic 16 px scrollbar, even with only the work links
 * inline, so hy gets its own thresholds:
 *   - admin (1280): inline from a 1344 px viewport (1360 px with a classic
 *     scrollbar) — the hamburger at 1280 px on every platform, inline at
 *     1366 px;
 *   - manager (1210): inline from 1274 px without a classic scrollbar
 *     (overlay scrollbars: macOS default, touch devices, headless Chromium
 *     in the e2e runs) and from 1290 px with one (Windows, most Linux
 *     desktops) — so at 1280 px the manager row is inline on overlay-
 *     scrollbar platforms and keeps the hamburger only with a classic one.
 * Re-measure when nav links, their group or labels change (see
 * src/components/CLAUDE.md, "Site header nav"); the e2e matrix in
 * e2e/tests/ui/layout/no-horizontal-overflow.spec.ts fails if a row wraps.
 */
export type InlineNavTier =
  | "public"
  | "publicSignedIn"
  | "dashboardPlayer"
  | "dashboardManager"
  | "dashboardAdmin";

/** Below this content width every tier uses the hamburger (tablets, <= 1024 px). */
export const INLINE_NAV_FLOOR = 1000;

/** Threshold per tier, for every locale without an override below. */
export const INLINE_NAV_MIN_WIDTH: Record<InlineNavTier, number> = {
  public: 1000,
  publicSignedIn: 1080,
  dashboardPlayer: 1000,
  dashboardManager: 1080,
  dashboardAdmin: 1170,
};

/**
 * Locales whose row is too wide for a 1280 px laptop even with only the work
 * links inline: they keep the hamburger there and go inline from the
 * threshold given here.
 */
export const INLINE_NAV_LOCALE_MIN_WIDTH: Partial<
  Record<string, Partial<Record<InlineNavTier, number>>>
> = {
  hy: { dashboardManager: 1210, dashboardAdmin: 1280 },
};

export function inlineNavMinWidth(tier: InlineNavTier, locale: string): number {
  return INLINE_NAV_LOCALE_MIN_WIDTH[locale]?.[tier] ?? INLINE_NAV_MIN_WIDTH[tier];
}

/**
 * Container-query classes per threshold. Tailwind only generates classes it
 * finds as literals in the source, so each threshold in use is spelled out
 * here (the unit test pins the table to the thresholds).
 */
export const INLINE_NAV_CLASSES: Record<number, { nav: string; hamburger: string }> = {
  1000: { nav: "@min-[1000px]:flex", hamburger: "@min-[1000px]:hidden" },
  1080: { nav: "@min-[1080px]:flex", hamburger: "@min-[1080px]:hidden" },
  1170: { nav: "@min-[1170px]:flex", hamburger: "@min-[1170px]:hidden" },
  1210: { nav: "@min-[1210px]:flex", hamburger: "@min-[1210px]:hidden" },
  1280: { nav: "@min-[1280px]:flex", hamburger: "@min-[1280px]:hidden" },
};

export function inlineNavClasses(
  tier: InlineNavTier,
  locale: string,
): { nav: string; hamburger: string } {
  return INLINE_NAV_CLASSES[inlineNavMinWidth(tier, locale)];
}

/** The tier of a header; mirrors the role policy of `getDashboardLinks`. */
export function inlineNavTier(
  variant: "dashboard" | "public",
  isAuthenticated: boolean,
  role: string,
): InlineNavTier {
  if (variant === "public") return isAuthenticated ? "publicSignedIn" : "public";
  if (isAdminTier(role)) return "dashboardAdmin";
  if (canManageTournaments(role)) return "dashboardManager";
  return "dashboardPlayer";
}
