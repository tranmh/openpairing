/**
 * The bell on a player's public page (docs/plans/web-push-notifications.md §6):
 * a link to the same page with `?follow=<playerId>`, which the layout's
 * "Notify me" button reads to open its dialog with this player ticked.
 * Rendered only when push is configured (the page checks `getPushConfig()`).
 */
import Link from "next/link";
import { Bell } from "lucide-react";
import { getTranslations } from "next-intl/server";

export function followPlayerHref(playerPagePath: string, playerId: string): string {
  return `${playerPagePath}?follow=${encodeURIComponent(playerId)}`;
}

export async function FollowPlayerLink({
  playerPagePath,
  playerId,
  playerName,
}: {
  playerPagePath: string;
  playerId: string;
  playerName: string;
}) {
  const t = await getTranslations("publicPush");
  return (
    <Link
      href={followPlayerHref(playerPagePath, playerId)}
      scroll={false}
      className="inline-flex items-center gap-1 text-sm text-primary underline print:hidden"
      aria-label={t("followPlayerLabel", { name: playerName })}
      data-testid="follow-player-link"
    >
      <Bell className="h-4 w-4" aria-hidden="true" />
      {t("followPlayer")}
    </Link>
  );
}
