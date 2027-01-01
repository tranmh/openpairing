"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { activeNavHref, isActivePath, type NavTarget } from "./active-path";

interface ActiveLinkProps {
  href: string;
  children: React.ReactNode;
  className?: string;
  activeClassName?: string;
  inactiveClassName?: string;
  /**
   * Every href of the menu this link belongs to (itself included). When
   * given, the link is active only if it is the most specific match
   * ({@link activeNavHref}), so nested hrefs never light up twice.
   */
  menuHrefs?: readonly NavTarget[];
}

export function ActiveLink({
  href,
  children,
  className,
  activeClassName = "text-foreground font-semibold",
  inactiveClassName = "text-muted-foreground hover:text-foreground",
  menuHrefs,
}: ActiveLinkProps) {
  const pathname = usePathname() ?? "";
  const isActive = menuHrefs
    ? activeNavHref(pathname, menuHrefs) === href
    : isActivePath(pathname, href);

  return (
    <Link
      href={href}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "transition-colors text-sm",
        className,
        isActive ? activeClassName : inactiveClassName
      )}
    >
      {children}
    </Link>
  );
}
