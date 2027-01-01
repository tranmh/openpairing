"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { activeNavHref, type NavTarget } from "./active-path";
import { navLabelPath, type NavLink } from "./nav-links";

interface MoreMenuProps {
  /** The header's `more` links (nav-links.ts), in display order. */
  links: NavLink[];
  /**
   * Every href of the header (inline row + this menu): the current page
   * belongs to the most specific one, so an inline `/public/players` and a
   * `/public/players/milestones` item here never are both active.
   */
  menuHrefs: readonly NavTarget[];
}

/**
 * "More" dropdown at the end of the inline header row. The trigger carries
 * the inline links' active styling (`.on`) while the current page is one of
 * its links (most specific match over the whole header, see
 * `activeNavHref`); that item gets `aria-current="page"`. Base UI's menu provides
 * aria-expanded / aria-haspopup, arrow-key navigation, Escape and focus
 * return to the trigger.
 */
export function MoreMenu({ links, menuHrefs }: MoreMenuProps) {
  const t = useTranslations("nav");
  // Root-scoped resolver for link labels borrowed from other namespaces
  // (dotted labelKeys, e.g. rankings.presets.default).
  const tRoot = useTranslations();
  const pathname = usePathname() ?? "";
  const activeHref = activeNavHref(pathname, menuHrefs);
  const containsCurrentPage = links.some((link) => link.href === activeHref);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn("bg-nav-more text-sm", containsCurrentPage && "on")}
      >
        {t("more")}
        <ChevronDown className="size-3" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={10} className="w-max min-w-44">
        {links.map((link) => {
          const isActive = link.href === activeHref;
          return (
            <DropdownMenuItem
              key={link.href}
              className={cn("whitespace-nowrap", isActive && "font-semibold")}
              render={
                <Link href={link.href} aria-current={isActive ? "page" : undefined} />
              }
            >
              {tRoot(navLabelPath(link.labelKey))}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
