"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { CircleUserRound, ChevronDown, KeyRound, Users } from "lucide-react";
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
import { roleLabelKey, roleVariant } from "./role-config";

interface UserMenuProps {
  userName: string;
  userRole: string;
  /**
   * Team leagues, Phase 5: the "My teams" entry (captain and club accounts).
   * Hosted only — the captain pages are online-only.
   */
  leagueLink?: boolean;
}

export function UserMenu({ userName, userRole, leagueLink = false }: UserMenuProps) {
  const t = useTranslations("nav");
  const tApiTokens = useTranslations("apiTokens");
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
          // Below lg the name span is hidden and the trigger is icon-only;
          // the aria-label keeps it named (axe button-name).
          <Button variant="ghost" size="sm" className="gap-1.5" aria-label={triggerLabel} />
        }
      >
        <CircleUserRound className="size-4" />
        {/* Name from lg: between sm and lg the hamburger, language switcher
            and a 10rem name overflowed the header (641-768 px). */}
        <span className="hidden max-w-40 truncate lg:block">{userName}</span>
        <ChevronDown className="size-3 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8}>
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-1 font-normal">
            <span className="font-medium">{userName}</span>
            <Badge variant={roleVariant[userRole] ?? "outline"} className="w-fit">
              {t(roleLabelKey[userRole] ?? "roleViewer")}
            </Badge>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          render={<Link href="/account/tokens" />}
        >
          <KeyRound className="size-4" aria-hidden="true" />
          {tApiTokens("title")}
        </DropdownMenuItem>
        {leagueLink && (
          <DropdownMenuItem render={<Link href="/league/my" />}>
            <Users className="size-4" aria-hidden="true" />
            {t("myLeague")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          render={<Link href="/help" />}
        >
          {t("help")}
        </DropdownMenuItem>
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
