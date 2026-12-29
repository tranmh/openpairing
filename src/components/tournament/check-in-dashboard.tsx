"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Check, QrCode, UserX } from "lucide-react";
import { QrScanner } from "./qr-scanner";
import { apiFetch } from "@/lib/client/api-fetch";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { blockOf } from "@/components/blocks/blocks-logic";
import { postMarkAbsent } from "./check-in-api";

interface Player {
  id: string;
  name: string;
  startingRank: number;
  email: string | null;
  checkedIn: boolean;
  checkInMethod: string | null;
  checkedAt: string | null;
}

interface CheckInDashboardProps {
  players: Player[];
  tournamentId: string;
  total: number;
  checkedIn: number;
  readOnly?: boolean;
}

export function CheckInDashboard({
  players,
  tournamentId,
  total,
  checkedIn,
  readOnly = false,
}: CheckInDashboardProps) {
  const router = useRouter();
  const t = useTranslations("checkIn");
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  const th = useTranslations("arbiterHelp");
  const [loading, setLoading] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  // MARK_ABSENT_AFTER_ROUND: why "mark absent" was refused and the way out.
  const blocked = useBlockedAction();

  async function handleManualCheckIn(playerId: string) {
    setLoading(playerId);
    try {
      const res = await apiFetch(
        `/api/tournaments/${tournamentId}/check-ins/manual`,
        {
          method: "POST",
          body: { playerId },
          parse: "none",
          errorBody: "strict",
        }
      );
      if (!res.ok) {
        toast.error(res.error || t("checkInFailed"));
        return;
      }
      toast.success(t("playerCheckedIn"));
      router.refresh();
    } catch {
      toast.error(t("checkInFailed"));
    } finally {
      setLoading(null);
    }
  }

  async function handleMarkAbsent() {
    const absent = total - checkedIn;
    if (
      !confirm(
        t("markAbsentConfirm", { count: absent })
      )
    )
      return;

    try {
      const res = await postMarkAbsent(tournamentId);
      if (!res.ok) {
        // A round was played: the explained block (class ii) instead of a
        // generic failure.
        const block = res.status === 409 ? blockOf(res.body) : null;
        if (block) {
          blocked.present({ block, sent: [], retry: async () => {} });
          return;
        }
        toast.error(t("failedMarkAbsent"));
        return;
      }
      const data = res.data;
      toast.success(t("markedInactive", { count: data.markedInactive }));
      router.refresh();
    } catch {
      toast.error(t("failedMarkAbsent"));
    }
  }

  function handleQrResult(url: string) {
    // Extract playerId and signature from QR URL
    try {
      const parsed = new URL(url);
      const playerId = parsed.searchParams.get("playerId");
      const sig = parsed.searchParams.get("sig");

      if (playerId) {
        // Both bodies unguarded as before: a non-JSON body rejects into the .catch.
        apiFetch<{ playerName: string }>(`/api/tournaments/${tournamentId}/check-ins/scan`, {
          method: "POST",
          body: { playerId, signature: sig },
          errorBody: "strict",
        })
          .then(async (res) => {
            if (res.ok) {
              const data = res.data;
              toast.success(`Checked in: ${data.playerName}`);
              router.refresh();
            } else {
              toast.error(res.error || t("checkInFailed"));
            }
          })
          .catch(() => toast.error(t("checkInFailed")));
      }
    } catch {
      toast.error(t("invalidQr"));
    }
  }

  return (
    <div className="space-y-4">
      {/* Summary + Actions */}
      <div className="bg-toolbar print:hidden" style={{ marginBottom: 0 }}>
        <div
          className="bg-panel"
          style={{
            padding: "10px 16px",
            display: "flex",
            alignItems: "baseline",
            gap: 10,
          }}
        >
          <div style={{ fontSize: 22, fontWeight: 600 }}>
            {checkedIn}/{total}
          </div>
          <div className="mono" style={{ fontSize: 11, color: "var(--bg-muted)", letterSpacing: ".14em", textTransform: "uppercase" }}>
            {t("checkedIn")}
          </div>
        </div>

        {!readOnly && (
          <button
            type="button"
            className="bg-btn ghost"
            onClick={() => setScanning(!scanning)}
            title={th("checkIn.scanQr")}
          >
            <QrCode className="h-4 w-4" />
            {scanning ? t("closeScanner") : t("scanQr")}
          </button>
        )}

        {!readOnly && checkedIn < total && (
          <button
            type="button"
            className="bg-btn danger"
            onClick={handleMarkAbsent}
            title={th("checkIn.markAbsent")}
          >
            <UserX className="h-4 w-4" />
            {t("markAbsent", { count: total - checkedIn })}
          </button>
        )}
      </div>

      {/* QR Scanner */}
      {scanning && (
        <div className="bg-form-card" style={{ marginBottom: 0 }}>
          <QrScanner onResult={handleQrResult} />
        </div>
      )}

      {/* Player Table */}
      <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
        <table className="bg-table">
          <thead>
            <tr>
              <th className="rank">{tp("sno")}</th>
              <th>{tc("name")}</th>
              <th className="hidden md:table-cell print:table-cell">{tc("email")}</th>
              <th className="center">{tc("status")}</th>
              <th className="hidden sm:table-cell print:table-cell">{t("method")}</th>
              {!readOnly && <th className="right print:hidden">{tc("actions")}</th>}
            </tr>
          </thead>
          <tbody>
            {players.map((player) => (
              <tr key={player.id}>
                <td className="num">{player.startingRank}</td>
                <td style={{ fontWeight: 500, whiteSpace: "nowrap" }}>{player.name}</td>
                <td
                  className="hidden md:table-cell print:table-cell"
                  style={{ color: "var(--bg-muted)" }}
                >
                  {player.email || "—"}
                </td>
                <td className="center">
                  {player.checkedIn ? (
                    <span className="bg-tag ok">
                      <Check className="h-3 w-3" />
                      {t("checkedIn")}
                    </span>
                  ) : (
                    <span className="bg-tag muted">{t("notCheckedIn")}</span>
                  )}
                </td>
                <td
                  className="hidden sm:table-cell print:table-cell"
                  style={{ color: "var(--bg-muted)" }}
                >
                  {player.checkInMethod || "—"}
                </td>
                {!readOnly && (
                  <td className="right print:hidden">
                    {!player.checkedIn && (
                      <button
                        type="button"
                        className="bg-btn acc sm"
                        onClick={() => handleManualCheckIn(player.id)}
                        disabled={loading === player.id}
                        title={th("checkIn.manualCheckIn")}
                      >
                        {t("checkIn")}
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Explained blocks: no action workarounds here, the way out is a link. */}
      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={() => void blocked.accept()}
        onCancel={blocked.dismiss}
        onWorkaround={blocked.dismiss}
        actionIds={[]}
      />
    </div>
  );
}
