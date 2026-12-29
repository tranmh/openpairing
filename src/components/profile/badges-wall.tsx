import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { BadgeType } from "@/generated/prisma/client";
import { badgeMessageValues, badgeTournamentId, shownBadges } from "@/lib/badges/display";

export interface WallBadge {
  id: string;
  type: BadgeType;
  payload: unknown;
}

/**
 * The achievements of a claimed profile (docs/plans/player-journey-bundle.md,
 * D2): one tag per shipped badge with its translated title, the description
 * as hint, and — for a per-tournament badge — the tournament, linked, when
 * the profile's own tournament list shows it (`tournaments`: the profile
 * aggregate, already consent-filtered). Renders nothing without a badge to
 * show. Server component: `badges.<TYPE>.title|description`, the
 * description's `{count}` from the catalogue (`badgeMessageValues`).
 */
export async function BadgesWall({
  badges,
  tournaments,
}: {
  badges: WallBadge[];
  tournaments: Array<{ tournamentId: string; tournamentName: string }>;
}) {
  const shown = shownBadges(badges);
  if (shown.length === 0) return null;
  const t = await getTranslations("badges");
  const names = new Map(tournaments.map((x) => [x.tournamentId, x.tournamentName]));
  return (
    <ul style={{ display: "flex", gap: 8, flexWrap: "wrap", listStyle: "none", margin: 0, padding: 0 }}>
      {shown.map((b) => {
        const tournamentId = badgeTournamentId(b.payload);
        const name = tournamentId ? names.get(tournamentId) : undefined;
        return (
          <li key={b.id} className="bg-tag" title={t(`${b.type}.description`, badgeMessageValues(b.type))}>
            <strong>{t(`${b.type}.title`)}</strong>
            {tournamentId && name && (
              <>
                {" · "}
                <Link href={`/public/tournaments/${tournamentId}`} style={{ color: "inherit" }}>
                  {name}
                </Link>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
