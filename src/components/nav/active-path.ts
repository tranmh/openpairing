/**
 * Determines if a given pathname matches a navigation link's href.
 *
 * Rules:
 * - Exact match always returns true
 * - "/" only matches exactly (no prefix matching)
 * - For other hrefs, pathname must start with href followed by "/" or end of string
 *   (prevents "/rating-lists" matching "/rating-lists-new")
 */
export function isActivePath(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  if (href === "/") return false;
  return pathname.startsWith(href + "/");
}

/**
 * The one href among `hrefs` that is active for `pathname`: the most
 * specific (longest) one that matches by {@link isActivePath}, or `null`.
 *
 * A menu whose hrefs nest (`/public/players` and
 * `/public/players/milestones`, or a tournament's overview tab and its
 * sub-tabs) must not light up two entries, so every entry of one menu —
 * the inline header row and its "More" dropdown together, the mobile
 * sheet, the tournament tabs — asks this with the menu's full href list.
 */
export function activeNavHref(pathname: string, hrefs: readonly string[]): string | null {
  let best: string | null = null;
  for (const href of hrefs) {
    if (isActivePath(pathname, href) && (best === null || href.length > best.length)) {
      best = href;
    }
  }
  return best;
}
