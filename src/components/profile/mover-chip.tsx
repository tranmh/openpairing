import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { MoverChipData } from "@/lib/rankings/mover-chip";

/**
 * "🔥 +87 / 30 Tage" identity-strip chip linking to the biggest-movers board.
 * Presentational only — the threshold and the "gains only" rule live in
 * src/lib/rankings/mover-chip.ts. Renders nothing when there is no chip, so the
 * player page can drop it into the chip row unconditionally.
 */
export async function MoverChip({ chip }: { chip: MoverChipData | null }) {
  if (!chip) return null;
  const t = await getTranslations("playerProfile.moverChip");
  return (
    <Link
      href={chip.href}
      className="bg-tag ok"
      title={t("hint", {
        days: chip.windowDays,
        previous: chip.previousRating,
        current: chip.currentRating,
      })}
    >
      {t("label", { delta: chip.delta, days: chip.windowDays })}
    </Link>
  );
}
