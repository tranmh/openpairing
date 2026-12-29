import Link from "next/link";
import { Tag } from "@/components/board-grid/tag";

/**
 * Small badge shown next to a pairing that has a matched broadcast game:
 * red pulsing LIVE while the game runs, a quiet game chip once finished.
 * `href` (the game-viewer link) is optional — kiosk surfaces render the
 * badge without navigation.
 */
export function LiveGameBadge({
  live,
  href,
  liveLabel,
  gameLabel,
}: {
  live: boolean;
  href?: string | null;
  liveLabel: string;
  gameLabel: string;
}) {
  const tag = live ? (
    <Tag variant="live" dot>
      {liveLabel}
    </Tag>
  ) : (
    <Tag variant="muted">{gameLabel}</Tag>
  );
  if (!href) return tag;
  return (
    <Link
      href={href}
      aria-label={live ? liveLabel : gameLabel}
      style={{ textDecoration: "none" }}
    >
      {tag}
    </Link>
  );
}
