"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";
import { signOutAction } from "@/app/(dashboard)/actions/sign-out";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuGroup,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isAdminTier } from "@/lib/roles";
import { navLabelPath, type AccountLink } from "./nav-links";
import { roleLabelKey } from "./role-config";

interface UserMenuProps {
  userName: string;
  userRole: string;
  /** The account's pages (nav-links.ts `accountLinks`). */
  links: AccountLink[];
}

/** Up to two initials, "?" without a name. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const picked = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return picked.map((p) => [...p][0].toUpperCase()).join("") || "?";
}

export function UserMenu({ userName, userRole, links }: UserMenuProps) {
  const t = useTranslations("nav");
  const tRoot = useTranslations();
  const displayName = userName.trim();
  // Names the control AND the person; a blank display name must not leave the
  // icon-only trigger (below lg) unnamed.
  const triggerLabel = displayName
    ? t("userMenu", { name: displayName })
    : t("userMenuNoName");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          // Below lg the name span is hidden and the trigger is the picture
          // alone; the aria-label keeps it named (axe button-name).
          <Button variant="ghost" size="sm" className="gap-1.5" aria-label={triggerLabel} data-testid="account-menu" />
        }
      >
        <span
          aria-hidden="true"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-[0.625rem] font-semibold"
        >
          {initialsOf(displayName)}
        </span>
        {/* Name from lg: between sm and lg the hamburger, language switcher
            and a 10rem name overflowed the header (641-768 px). */}
        <span className="hidden max-w-40 truncate lg:block">{userName}</span>
        <ChevronDown className="size-3 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-max min-w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-1 font-normal">
            <span className="font-medium">{userName}</span>
            {isAdminTier(userRole) && <Badge className="w-fit">{t(roleLabelKey(userRole))}</Badge>}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {links.map((link) => (
          <DropdownMenuItem key={link.href} render={<Link href={link.href} />}>
            {tRoot(navLabelPath(link.labelKey))}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <form action={signOutAction}>
          <DropdownMenuItem
            render={<button type="submit" className="w-full" />}
            nativeButton
          >
            {t("signOut")}
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
