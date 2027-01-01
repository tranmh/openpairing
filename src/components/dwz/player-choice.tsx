"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

/** Whose DWZ is calculated. */
export function PlayerChoice({ players, chosen }: { players: { id: string; name: string }[]; chosen: string }) {
  const t = useTranslations("dwzCalc");
  const router = useRouter();
  return (
    <label className="bg-field" style={{ maxWidth: 420 }}>
      <span className="bg-label">{t("player")}</span>
      <select className="bg-select" value={chosen} onChange={(e) => router.push(`?player=${encodeURIComponent(e.target.value)}`, { scroll: false })} data-testid="dwz-player">
        {!chosen && <option value="">{t("choose")}</option>}
        {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
  );
}
