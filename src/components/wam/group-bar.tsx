"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Printer } from "lucide-react";
import type { WamGroupView } from "@/lib/wam/group-view";
import { GroupLink } from "./group-link";
import { hrefWithGroup } from "@/lib/wam/group-href";

/**
 * The group on show in a WAM's pairings, standings and crosstable. The choice
 * is in the address (`?group=`) and the links between the areas keep it. In
 * the dashboard also those links and the group sheets. `knockout`: the groups
 * have trees, no crosstable.
 */
export function WamGroupBar({ view, tournamentId, knockout = false }: { view: WamGroupView; tournamentId?: string; knockout?: boolean }) {
  const tp = useTranslations("player");
  const tn = useTranslations("publicNav");
  const th = useTranslations("hall");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  if (view.groups.length < 2 && !tournamentId) return null;

  function choose(group: string) {
    const next = new URLSearchParams(params);
    if (group) next.set("group", group);
    else next.delete("group");
    router.replace(`${pathname}${next.size > 0 ? `?${next}` : ""}`, { scroll: false });
  }

  const base = `/tournaments/${tournamentId}`;
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden" style={{ marginBottom: 14 }} data-testid="wam-group-bar">
      <label className="flex items-center gap-2 text-sm font-medium">
        {tp("group")}
        <select className="bg-select" value={view.selected ?? ""} onChange={(e) => choose(e.target.value)} data-testid="wam-group-select">
          <option value="">{tp("allGroups")}</option>
          {view.groups.map((g) => (
            <option key={g} value={g}>
              {tp("group")} {g}
            </option>
          ))}
        </select>
      </label>
      {tournamentId && (
        <>
          <GroupLink className="bg-chip" style={{ fontSize: "0.8125rem", textDecoration: "none" }} href={`${base}/pairings`}>{tn("pairings")}</GroupLink>
          <GroupLink className="bg-chip" style={{ fontSize: "0.8125rem", textDecoration: "none" }} href={`${base}/standings`}>{tn("standings")}</GroupLink>
          <GroupLink className="bg-chip" style={{ fontSize: "0.8125rem", textDecoration: "none" }} href={`${base}/reports?type=crosstable`}>{tn(knockout ? "bracket" : "crosstable")}</GroupLink>
          <a className="bg-btn ghost sm" href={hrefWithGroup(`/print/${tournamentId}/groups`, view.selected)} target="_blank" rel="noopener" data-testid="print-groups">
            <Printer size={14} aria-hidden="true" /> {th("groupSheets")}
          </a>
        </>
      )}
    </div>
  );
}
