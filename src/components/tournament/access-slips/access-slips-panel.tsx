"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Printer, KeyRound, Ban, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { issueSlips, revokeSlips, type IssueResponse } from "./access-slips-api";
import { linkProblemKey, shortBase, slipsForAnotherAddress, type LinkState } from "./access-slips-logic";
import { SlipSheets } from "./slip-sheet";

export interface SlipPlayerRow {
  id: string;
  name: string;
  team: string | null;
  startingRank: number;
  /** ISO expiry of the valid slip, or null. */
  slipExpiresAt: string | null;
  /** The address the valid slip's QR code names, where recorded (finding 87c). */
  printedFor: string | null;
}

/**
 * Access slips of a tournament (docs/plans/offline-single-binary.md, Phase 4
 * C): print for all / those without a valid slip / the selected players, a
 * new slip for one player, revoke one or all. Printing makes new codes and
 * the earlier slips of those players stop working.
 */
export function AccessSlipsPanel({
  tournamentId,
  tournamentName,
  initialLink,
  initialPlayers,
  offline,
}: {
  tournamentId: string;
  tournamentName: string;
  initialLink: LinkState;
  initialPlayers: SlipPlayerRow[];
  offline: boolean;
}) {
  const t = useTranslations("accessSlip");
  const format = useFormatter();
  const [players, setPlayers] = useState(initialPlayers);
  const [link, setLink] = useState(initialLink);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<IssueResponse | null>(null);
  const problem = linkProblemKey(link);
  const withSlip = useMemo(() => players.filter((p) => p.slipExpiresAt).length, [players]);
  const elsewhere = useMemo(() => slipsForAnotherAddress(players, link), [players, link]);
  const elsewhereIds = useMemo(() => new Set(elsewhere.map((p) => p.id)), [elsewhere]);

  function applyIssued(r: IssueResponse) {
    setIssued(r);
    setLink(r.link);
    const by = new Map(r.slips.map((s) => [s.playerId, s.expiresAt]));
    const base = r.link.reachable ? (r.link.base ?? null) : null;
    setPlayers((ps) => ps.map((p) => (by.has(p.id) ? { ...p, slipExpiresAt: by.get(p.id) ?? null, printedFor: base } : p)));
  }

  async function issue(only: "all" | "selected" | "missing", playerIds?: string[]) {
    if (only === "all" && withSlip > 0 && !window.confirm(t("confirmReissueAll"))) return;
    setBusy(true);
    try {
      const r = await issueSlips(tournamentId, { only, playerIds });
      if (!r.ok) {
        toast.error(r.error || t("issueFailed"));
        return;
      }
      if (r.data.slips.length === 0) {
        toast.info(t("nothingToIssue"));
        return;
      }
      applyIssued(r.data);
      toast.success(t("issued", { count: r.data.slips.length }));
    } catch {
      toast.error(t("issueFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(playerIds?: string[]) {
    if (!playerIds && !window.confirm(t("confirmRevokeAll"))) return;
    setBusy(true);
    try {
      const r = await revokeSlips(tournamentId, { playerIds });
      if (!r.ok) {
        toast.error(r.error || t("revokeFailed"));
        return;
      }
      const gone = playerIds ? new Set(playerIds) : null;
      setPlayers((ps) => ps.map((p) => (!gone || gone.has(p.id) ? { ...p, slipExpiresAt: null } : p)));
      setIssued((cur) => (cur ? { ...cur, slips: cur.slips.filter((s) => gone && !gone.has(s.playerId)) } : cur));
      toast.success(t("revoked", { count: r.data.revoked }));
    } catch {
      toast.error(t("revokeFailed"));
    } finally {
      setBusy(false);
    }
  }

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3 print:hidden">
        <p className="text-sm text-muted-foreground">{t("explain")}</p>
        {problem ? (
          <div role="status" data-testid="slip-link-problem" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
            {t(problem === "lanOff" ? "lanOff" : "noAddress")}{" "}
            {offline ? (
              <Link href="/sync" className="underline">
                {t("openSync")}
              </Link>
            ) : null}
          </div>
        ) : null}
        {elsewhere.length > 0 && link.reachable && link.base ? (
          <div role="status" data-testid="slip-address-changed" className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
            <p className="flex items-start gap-2 font-medium">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {t("addressChanged", { count: elsewhere.length, old: shortBase(elsewhere[0].printedFor ?? ""), current: shortBase(link.base) })}
            </p>
            <p>{t("reprintExplain", { current: shortBase(link.base) })}</p>
            <Button type="button" size="sm" disabled={busy} onClick={() => issue("selected", elsewhere.map((p) => p.id))} data-testid="slip-reprint-elsewhere">
              <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
              {t("reprintElsewhere", { count: elsewhere.length })}
            </Button>
          </div>
        ) : null}
        <p className="text-sm" data-testid="slip-count">
          {t("validCount", { valid: withSlip, total: players.length })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy || players.length === 0} onClick={() => issue("all")} data-testid="slip-issue-all">
            <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
            {t("issueAll")}
          </Button>
          <Button type="button" variant="outline" disabled={busy || withSlip === players.length} onClick={() => issue("missing")} data-testid="slip-issue-missing">
            {t("issueMissing")}
          </Button>
          <Button type="button" variant="outline" disabled={busy || selected.size === 0} onClick={() => issue("selected", [...selected])} data-testid="slip-issue-selected">
            {t("issueSelected", { count: selected.size })}
          </Button>
          <Button type="button" variant="ghost" disabled={busy || withSlip === 0} onClick={() => revoke()} data-testid="slip-revoke-all">
            <Ban className="mr-2 h-4 w-4" aria-hidden="true" />
            {t("revokeAll")}
          </Button>
        </div>
      </div>

      {issued && issued.slips.length > 0 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3 print:hidden">
            <p className="text-sm font-medium">{t("readyToPrint", { count: issued.slips.length })}</p>
            <Button type="button" onClick={() => window.print()} data-testid="slip-print">
              <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
              {t("print")}
            </Button>
            <p className="w-full text-xs text-muted-foreground">{t("codesOnce")}</p>
          </div>
          <SlipSheets tournamentName={tournamentName} slips={issued.slips} />
        </div>
      ) : null}

      <div className="overflow-x-auto print:hidden">
        <table className="w-full text-sm" data-testid="slip-players">
          <caption className="sr-only">{t("tableCaption")}</caption>
          <thead>
            <tr className="border-b text-start">
              <th scope="col" className="w-10 p-2 text-start">
                <span className="sr-only">{t("select")}</span>
              </th>
              <th scope="col" className="p-2 text-start">{t("colPlayer")}</th>
              <th scope="col" className="p-2 text-start">{t("colSlip")}</th>
              <th scope="col" className="p-2 text-end">
                <span className="sr-only">{t("colActions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.id} className="border-b" data-testid="slip-player-row" data-has-slip={p.slipExpiresAt ? "true" : "false"}>
                <td className="p-2">
                  <input type="checkbox" className="size-4" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={t("selectPlayer", { name: p.name })} />
                </td>
                <td className="p-2">
                  {p.name}
                  {p.team ? <span className="text-muted-foreground"> · {p.team}</span> : null}
                </td>
                <td className="p-2">
                  {p.slipExpiresAt ? t("validUntil", { date: format.dateTime(new Date(p.slipExpiresAt), { dateStyle: "medium" }) }) : <span className="text-muted-foreground">{t("noSlip")}</span>}
                  {elsewhereIds.has(p.id) && p.printedFor ? (
                    <span data-testid="slip-printed-elsewhere" className="block text-xs text-amber-800 dark:text-amber-200">
                      {t("printedFor", { address: shortBase(p.printedFor) })}
                    </span>
                  ) : null}
                </td>
                <td className="p-2 text-end whitespace-nowrap">
                  <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => issue("selected", [p.id])} aria-label={t("newSlipFor", { name: p.name })}>
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    <span className="ms-1 hidden sm:inline">{t("newSlip")}</span>
                  </Button>
                  {p.slipExpiresAt ? (
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => revoke([p.id])} aria-label={t("revokeFor", { name: p.name })}>
                      <Ban className="h-4 w-4" aria-hidden="true" />
                      <span className="ms-1 hidden sm:inline">{t("revoke")}</span>
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
