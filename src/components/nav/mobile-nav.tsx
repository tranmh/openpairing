"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Menu } from "lucide-react";
import { isAdminTier } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { activeNavHref } from "./active-path";
import { BrandMark, BrandWordmark } from "./brand-mark";
import { barLinks, navLabelPath, type AccountLink } from "./nav-links";
import { ReadingSwitches } from "./reading-switches";
import { roleLabelKey } from "./role-config";
import { signOutAction } from "@/app/(dashboard)/actions/sign-out";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

interface MobileNavProps {
  /** The signed-in account with its pages (nav-links.ts `accountLinks`); null: signed out. */
  account: { name: string; role: string; links: AccountLink[] } | null;
}

/** The top bar on a small screen: the same entries (`barLinks`) in a sheet. */
export function MobileNav({ account }: MobileNavProps) {
  const t = useTranslations("nav");
  const ta = useTranslations("a11y");
  // Root-scoped resolver for link labels borrowed from other namespaces
  // (dotted labelKeys, e.g. rankings.presets.default).
  const tRoot = useTranslations();
  const pathname = usePathname() ?? "";
  // One highlighted link: the most specific match among all of them.
  const activeHref = activeNavHref(pathname, barLinks);
  const [open, setOpen] = useState(false);
  const closeSheet = useCallback(() => setOpen(false), []);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          // No breakpoint here: the navbar hides the trigger per header
          // variant, together with showing the inline links.
          <Button variant="ghost" size="icon-sm" />
        }
      >
        <Menu className="size-5" />
        <span className="sr-only">{t("openMenu")}</span>
      </SheetTrigger>
      <SheetContent side="left" className="w-72 overflow-y-auto p-0">
        <SheetHeader className="border-b px-4 py-3">
          <SheetTitle>
            <Link href="/" onClick={closeSheet} className="inline-flex items-center gap-2 font-bold">
              <BrandMark tile className="size-7 shrink-0" />
              <BrandWordmark themed />
            </Link>
          </SheetTitle>
        </SheetHeader>

        <nav aria-label={ta("mainNav")} className="flex flex-1 flex-col">
          <div className="flex flex-col gap-0.5 p-2">
            {barLinks.map((link) => {
              const isActive = link.href === activeHref;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={closeSheet}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "rounded-md px-3 py-2 text-sm transition-colors",
                    isActive
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  )}
                >
                  {tRoot(navLabelPath(link.labelKey))}
                </Link>
              );
            })}
          </div>

          <div className="mt-auto border-t p-4">
            <div className="mb-3">
              {/* The sheet sits on token-based bg-background (portal, outside
                  the dark .bg-top header), so use the panel tone — the default
                  dark tone forces white text and is invisible here. */}
              <LanguageSwitcher tone="panel" />
              <ReadingSwitches className="mt-3" />
            </div>
            {account ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{account.name}</span>
                  {isAdminTier(account.role) && (
                    <Badge variant="secondary" className="text-xs">
                      {t(roleLabelKey(account.role))}
                    </Badge>
                  )}
                </div>
                <div className="flex flex-col gap-0.5">
                  {account.links.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      onClick={closeSheet}
                      className="rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                    >
                      {tRoot(navLabelPath(link.labelKey))}
                    </Link>
                  ))}
                </div>
                <form action={signOutAction}>
                  <Button variant="outline" size="sm" type="submit" className="w-full">
                    {t("signOut")}
                  </Button>
                </form>
              </div>
            ) : (
              <Link href="/login" onClick={closeSheet}>
                <Button size="sm" className="w-full">
                  {t("login")}
                </Button>
              </Link>
            )}
          </div>
        </nav>
      </SheetContent>
    </Sheet>
  );
}
