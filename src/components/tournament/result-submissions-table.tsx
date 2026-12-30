"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Check, AlertTriangle, Monitor } from "lucide-react";
import { KIOSK_SUBMIT_EMAIL_SENTINEL } from "@/lib/validations/kiosk-config";
import { apiFetch } from "@/lib/client/api-fetch";

interface Submission {
  id: string;
  claimedResult: string;
  status: string;
  submittedByEmail: string;
  submittedForPlayerId: string;
  createdAt: string;
  pairing: {
    id: string;
    whitePlayer: { id: string; name: string };
    blackPlayer: { id: string; name: string } | null;
    round: { roundNumber: number };
  };
}

interface OpenPairing {
  id: string;
  result: string;
  roundNumber: number;
  whitePlayer: { id: string; name: string };
  blackPlayer: { id: string; name: string } | null;
}

interface ResultSubmissionsTableProps {
  submissions: Submission[];
  openPairings?: OpenPairing[];
  tournamentId: string;
  resultEntryMode: string;
}

// The 3 claimable results only (equal in both RESULT_DISPLAY tables); other values render raw, not as getResultLabel would.
const resultLabels: Record<string, string> = {
  WHITE_WIN: "1 - 0",
  BLACK_WIN: "0 - 1",
  DRAW: "½ - ½",
};

// Map submission status -> Board Grid `.bg-tag` variant
const statusTagVariant: Record<string, string> = {
  PENDING: "warn",
  CONFIRMED: "muted",
  DISPUTED: "err",
  APPROVED: "ok",
};

type FilterStatus =
  | "ALL"
  | "OPEN"
  | "PENDING"
  | "DISPUTED"
  | "APPROVED"
  | "CONFIRMED";

export function ResultSubmissionsTable({
  submissions,
  openPairings = [],
  tournamentId,
}: ResultSubmissionsTableProps) {
  const router = useRouter();
  const t = useTranslations("resultSubmissions");
  const tc = useTranslations("common");
  const format = useFormat();
  const [filter, setFilter] = useState<FilterStatus>("ALL");
  const [loading, setLoading] = useState<string | null>(null);

  const showingOpen = filter === "OPEN";
  const filtered =
    filter === "ALL"
      ? submissions
      : filter === "OPEN"
        ? []
        : submissions.filter((s) => s.status === filter);

  async function handleApprove(submissionId: string) {
    setLoading(submissionId);
    try {
      const res = await apiFetch(
        `/api/tournaments/${tournamentId}/result-submissions/${submissionId}`,
        {
          method: "PATCH",
          body: { action: "APPROVE" },
          parse: "none",
          errorBody: "strict",
        }
      );
      if (!res.ok) {
        toast.error(res.error || t("failedApprove"));
        return;
      }
      toast.success(t("resultApproved"));
      router.refresh();
    } catch {
      toast.error(t("failedApprove"));
    } finally {
      setLoading(null);
    }
  }

  const filters: FilterStatus[] = [
    "ALL",
    "OPEN",
    "PENDING",
    "DISPUTED",
    "CONFIRMED",
    "APPROVED",
  ];

  const filterLabel = (f: FilterStatus): string =>
    f === "OPEN" ? t("open") : f;

  return (
    <div className="space-y-4">
      <div className="bg-toolbar print:hidden" style={{ marginBottom: 0 }}>
        {filters.map((f) => {
          const count =
            f === "ALL"
              ? submissions.length
              : f === "OPEN"
                ? openPairings.length
                : submissions.filter((s) => s.status === f).length;
          return (
            <button
              key={f}
              type="button"
              className={`bg-chip${filter === f ? " on" : ""}`}
              onClick={() => setFilter(f)}
            >
              {filterLabel(f)} <span className="n">{count}</span>
            </button>
          );
        })}
      </div>

      <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
        <table className="bg-table">
          <thead>
            <tr>
              <th>{tc("round")}</th>
              <th>{tc("name")}</th>
              <th className="center">{t("claimedResult")}</th>
              <th className="hidden md:table-cell print:table-cell">
                {t("submittedBy")}
              </th>
              <th className="center">{tc("status")}</th>
              <th className="hidden md:table-cell print:table-cell">{tc("date")}</th>
              <th className="right print:hidden">{tc("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {showingOpen &&
              openPairings.map((p) => (
                <tr key={p.id}>
                  <td className="num">{p.roundNumber}</td>
                  <td style={{ fontWeight: 500 }}>
                    {p.whitePlayer.name} {t("vs")}{" "}
                    {p.blackPlayer?.name || "BYE"}
                  </td>
                  <td className="num center" style={{ color: "var(--bg-muted)" }}>
                    —
                  </td>
                  <td
                    className="hidden md:table-cell print:table-cell"
                    style={{ color: "var(--bg-muted)" }}
                  >
                    —
                  </td>
                  <td className="center">
                    <span className="bg-tag warn">{t("open")}</span>
                  </td>
                  <td className="hidden md:table-cell print:table-cell" />
                  <td className="right print:hidden" />
                </tr>
              ))}
            {showingOpen && openPairings.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="center"
                  style={{ padding: "32px 14px", color: "var(--bg-muted)" }}
                >
                  {t("noOpenResults")}
                </td>
              </tr>
            )}
            {!showingOpen &&
              filtered.map((sub) => (
              <tr key={sub.id}>
                <td className="num">{sub.pairing.round.roundNumber}</td>
                <td style={{ fontWeight: 500 }}>
                  {sub.pairing.whitePlayer.name} {t("vs")}{" "}
                  {sub.pairing.blackPlayer?.name || "BYE"}
                </td>
                <td className="num center" style={{ fontWeight: 600 }}>
                  {resultLabels[sub.claimedResult] || sub.claimedResult}
                </td>
                <td
                  className="hidden md:table-cell print:table-cell"
                  style={{ color: "var(--bg-muted)" }}
                >
                  {sub.submittedByEmail === KIOSK_SUBMIT_EMAIL_SENTINEL ? (
                    <span className="bg-tag muted">
                      <Monitor className="h-3 w-3" />
                      Kiosk
                    </span>
                  ) : (
                    sub.submittedByEmail
                  )}
                </td>
                <td className="center">
                  <span className={`bg-tag ${statusTagVariant[sub.status] ?? "muted"}`}>
                    {sub.status === "DISPUTED" && (
                      <AlertTriangle className="h-3 w-3" />
                    )}
                    {sub.status}
                  </span>
                </td>
                <td
                  className="hidden md:table-cell print:table-cell"
                  style={{ color: "var(--bg-muted)" }}
                >
                  {format.dateTime(sub.createdAt)}
                </td>
                <td className="right print:hidden">
                  {(sub.status === "PENDING" ||
                    sub.status === "DISPUTED" ||
                    sub.status === "CONFIRMED") && (
                    <button
                      type="button"
                      className="bg-btn acc sm"
                      disabled={loading === sub.id}
                      onClick={() => handleApprove(sub.id)}
                    >
                      <Check className="h-3 w-3" />
                      {tc("approve")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!showingOpen && filtered.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="center"
                  style={{
                    padding: "32px 14px",
                    color: "var(--bg-muted)",
                  }}
                >
                  {t("noSubmissions")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
