import { useTranslations } from "next-intl";
import type { ClubKind } from "@/lib/clubs/kind";

/** Marks a club as official or as an OpenPairing group, in words. */
export function ClubKindBadge({ kind }: { kind: ClubKind }) {
  const t = useTranslations("clubs");
  return (
    <span
      className={`bg-tag ${kind === "official" ? "ok" : ""} align-middle whitespace-nowrap`}
      style={{ fontWeight: 500 }}
      title={t(kind === "official" ? "officialHint" : "groupsHint")}
      data-testid={`club-kind-${kind}`}
    >
      {t(kind === "official" ? "badgeOfficial" : "badgeGroup")}
    </span>
  );
}
