"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { HelpHint } from "@/components/ui/help-hint";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { EntryClosedNotice } from "./late-entry-section";
import { reviewRegistration, reviewRegistrationsBulk } from "./registration-api";

interface Registration {
  id: string;
  email: string;
  status: string;
  playerData: Record<string, unknown>;
  rejectionNote: string | null;
  createdAt: string;
  /** The mail about a place that came up: FAILED = the player does not know yet. */
  promotionMail?: string | null;
  /** NAME_DIFFERS or UNCHECKED: for the arbiter to look at. */
  fideCheck?: string | null;
  /** The account that made the registration. */
  registeredBy?: { name: string } | null;
  player: { id: string; name: string; startingRank: number } | null;
}

interface RegistrationTableProps {
  registrations: Registration[];
  tournamentId: string;
  /** School tournament: the club column reads "Club / School" and a grade column follows (F-B1). */
  isSchoolTournament?: boolean;
}

const statusTagVariant: Record<string, string> = {
  PENDING: "warn",
  APPROVED: "ok",
  REJECTED: "err",
  WITHDRAWN: "muted",
  WAITLISTED: "warn",
};

const STATUS_KEY = { ALL: "filterAll", PENDING: "pending", APPROVED: "approved", REJECTED: "rejected", WITHDRAWN: "withdrawn", WAITLISTED: "waitlisted" } as const;

type FilterStatus = keyof typeof STATUS_KEY;

export function RegistrationTable({
  registrations,
  tournamentId,
  isSchoolTournament = false,
}: RegistrationTableProps) {
  const router = useRouter();
  const t = useTranslations("registration");
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  const th = useTranslations("arbiterHelp");
  const format = useFormat();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<FilterStatus>("ALL");
  const [loading, setLoading] = useState(false);

  const filtered =
    filter === "ALL"
      ? registrations
      : registrations.filter((r) => r.status === filter);

  const pendingIds = filtered
    .filter((r) => r.status === "PENDING")
    .map((r) => r.id);

  function toggleAll() {
    if (selected.size === pendingIds.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(pendingIds));
    }
  }

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  }

  // An approval may answer an explained block (a finished tournament:
  // ENTRY_TOURNAMENT_COMPLETED; FIDE mode after the start): the
  // BlockedActionDialog shows why and the way out (F-B10), never a bare toast.
  const blocked = useBlockedAction();

  async function handleAction(
    ids: string[],
    status: "APPROVED" | "REJECTED"
  ) {
    setLoading(true);
    try {
      await blocked.run((acks) => reviewRegistrationsBulk(tournamentId, ids, status, acks), {
        onSuccess: (data) => {
          toast.success(
            t("processed", { count: data.processed, action: status.toLowerCase() })
          );
          setSelected(new Set());
          router.refresh();
        },
        onError: (res) => {
          toast.error(res.error || tc("actionFailed"));
        },
      });
    } catch {
      toast.error(tc("actionFailed"));
    } finally {
      setLoading(false);
    }
  }

  async function handleSingle(
    id: string,
    status: "APPROVED" | "REJECTED"
  ) {
    setLoading(true);
    try {
      await blocked.run((acks) => reviewRegistration(tournamentId, id, status, acks), {
        onSuccess: () => {
          toast.success(t("processed", { count: 1, action: status.toLowerCase() }));
          router.refresh();
        },
        onError: (res) => {
          toast.error(res.error || tc("actionFailed"));
        },
      });
    } catch {
      toast.error(tc("actionFailed"));
    } finally {
      setLoading(false);
    }
  }

  const filters: FilterStatus[] = ["ALL", "PENDING", "APPROVED", "REJECTED", "WITHDRAWN", "WAITLISTED"];
  const counts = {
    ALL: registrations.length,
    PENDING: registrations.filter((r) => r.status === "PENDING").length,
    APPROVED: registrations.filter((r) => r.status === "APPROVED").length,
    REJECTED: registrations.filter((r) => r.status === "REJECTED").length,
    WITHDRAWN: registrations.filter((r) => r.status === "WITHDRAWN").length,
    WAITLISTED: registrations.filter((r) => r.status === "WAITLISTED").length,
  };

  return (
    <div className="space-y-4">
      {/* A finished tournament takes no new player: said before an approval (F-B10). */}
      <EntryClosedNotice tournamentId={tournamentId} entity="player" enabled={counts.PENDING > 0} />

      {/* Filter chips */}
      <div className="bg-toolbar print:hidden" style={{ marginBottom: 0 }}>
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            className={`bg-chip${filter === f ? " on" : ""}`}
            onClick={() => setFilter(f)}
          >
            {t(STATUS_KEY[f])} <span className="n">{counts[f]}</span>
          </button>
        ))}
        <HelpHint text={th("registrations.filter")} />
      </div>

      {/* Bulk actions */}
      {selected.size > 0 && (
        <div
          className="bg-panel"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 14px",
          }}
        >
          <span style={{ fontSize: "0.75rem" }}>
            {tc("selected", { count: selected.size })}
          </span>
          <HelpHint text={th("registrations.bulkApprove")} />
          <button
            type="button"
            className="bg-btn acc sm"
            disabled={loading}
            onClick={() => handleAction([...selected], "APPROVED")}
          >
            <Check className="h-4 w-4" />
            {tc("approve")}
          </button>
          <button
            type="button"
            className="bg-btn danger sm"
            disabled={loading}
            onClick={() => handleAction([...selected], "REJECTED")}
          >
            <X className="h-4 w-4" />
            {tc("reject")}
          </button>
        </div>
      )}

      {/* Table */}
      <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
        <table className="bg-table">
          <thead>
            <tr>
              <th style={{ width: 40 }} className="print:hidden">
                {pendingIds.length > 0 && (
                  <input
                    type="checkbox"
                    checked={selected.size === pendingIds.length}
                    onChange={toggleAll}
                    aria-label={t("selectAllPending")}
                  />
                )}
              </th>
              <th>{tc("name")}</th>
              <th className="hidden md:table-cell print:table-cell">{tc("email")}</th>
              <th className="right">{tc("rating")}</th>
              <th className="hidden md:table-cell print:table-cell">
                {isSchoolTournament ? tp("clubOrSchool") : tc("club")}
              </th>
              {isSchoolTournament && <th>{tp("klassenstufe")}</th>}
              <th className="center">{tc("status")}</th>
              <th className="hidden md:table-cell print:table-cell">{tc("date")}</th>
              <th className="right print:hidden">{tc("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((reg) => (
              <tr key={reg.id}>
                <td className="print:hidden">
                  {reg.status === "PENDING" && (
                    <input
                      type="checkbox"
                      checked={selected.has(reg.id)}
                      onChange={() => toggle(reg.id)}
                      aria-label={tp("selectRow", { name: reg.playerData.name as string })}
                    />
                  )}
                </td>
                <td style={{ fontWeight: 500, whiteSpace: "nowrap" }}>
                  {reg.playerData.name as string}
                  {(reg.fideCheck === "NAME_DIFFERS" || reg.fideCheck === "UNCHECKED") && (
                    <div data-testid="fide-check" style={{ fontWeight: 400, fontSize: "0.6875rem", whiteSpace: "normal", color: "var(--bg-err)" }}>
                      {t("fideCheck")} {reg.playerData.fideId as string}: {t(reg.fideCheck === "UNCHECKED" ? "fideUnchecked" : "fideNameDiffers")}
                    </div>
                  )}
                  {(reg.promotionMail === "FAILED" || reg.promotionMail === "PENDING") && (
                    <div data-testid="promotion-mail" style={{ fontWeight: 400, fontSize: "0.6875rem", whiteSpace: "normal", color: "var(--bg-err)" }}>
                      {t("promotionMailFailed", { email: reg.email })}
                    </div>
                  )}
                  {reg.registeredBy && reg.registeredBy.name !== reg.playerData.name && (
                    <div style={{ fontWeight: 400, fontSize: "0.6875rem", color: "var(--bg-muted)" }}>{t("registeredByName", { name: reg.registeredBy.name })}</div>
                  )}
                </td>
                <td
                  className="hidden md:table-cell print:table-cell"
                  style={{ color: "var(--bg-muted)" }}
                >
                  {reg.email}
                </td>
                <td className="num right">
                  {(reg.playerData.ratingNational as number) || "—"}
                </td>
                <td className="hidden md:table-cell print:table-cell">
                  {(reg.playerData.club as string) || "—"}
                </td>
                {isSchoolTournament && <td>{(reg.playerData.klassenstufe as string) || "—"}</td>}
                <td className="center">
                  <span className={`bg-tag ${statusTagVariant[reg.status] ?? "muted"}`}>
                    {t(STATUS_KEY[reg.status as FilterStatus])}
                  </span>
                </td>
                <td
                  className="hidden md:table-cell print:table-cell"
                  style={{ color: "var(--bg-muted)" }}
                >
                  {format.date(reg.createdAt)}
                </td>
                <td className="right print:hidden">
                  {(reg.status === "PENDING" || reg.status === "WAITLISTED") && (
                    <div style={{ display: "inline-flex", gap: 4 }}>
                      {reg.status === "PENDING" && <button
                        type="button"
                        className="bg-btn acc sm"
                        disabled={loading}
                        onClick={() => handleSingle(reg.id, "APPROVED")}
                        aria-label={tc("approve")}
                      >
                        <Check className="h-3 w-3" />
                      </button>}
                      <button
                        type="button"
                        className="bg-btn danger sm"
                        disabled={loading}
                        onClick={() => handleSingle(reg.id, "REJECTED")}
                        aria-label={tc("reject")}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td
                  colSpan={isSchoolTournament ? 9 : 8}
                  className="center"
                  style={{
                    padding: "32px 14px",
                    color: "var(--bg-muted)",
                  }}
                >
                  {t("noRegistrations")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={() => void blocked.accept()}
        onCancel={blocked.dismiss}
        onWorkaround={() => undefined}
        actionIds={[]}
      />
    </div>
  );
}
