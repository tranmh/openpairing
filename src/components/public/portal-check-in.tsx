"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, QrCode } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

interface Player {
  id: string;
  name: string;
  checkIn: { id: string; method: string; checkedAt: string } | null;
}

interface PortalCheckInProps {
  slugOrId: string;
  players: Player[];
  tournamentId: string;
  onCheckIn: () => void;
}

export function PortalCheckIn({
  slugOrId,
  players,
  onCheckIn,
}: PortalCheckInProps) {
  const t = useTranslations("portalCheckIn");

  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [showQR, setShowQR] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);

  async function handleCheckIn(playerId: string) {
    setLoadingId(playerId);
    try {
      const res = await apiFetch(
        `/api/public/tournaments/${slugOrId}/check-in`,
        {
          method: "POST",
          body: { playerId },
          parse: "none",
          errorBody: "strict",
        }
      );

      if (!res.ok) {
        toast.error(res.error || t("failed"));
        return;
      }

      toast.success(t("success"));
      onCheckIn();
    } catch {
      toast.error(t("failed"));
    } finally {
      setLoadingId(null);
    }
  }

  async function handleShowQR(playerId: string) {
    if (showQR === playerId) {
      setShowQR(null);
      return;
    }
    try {
      const res = await apiFetch<{ svg: string }>(
        `/api/public/tournaments/${slugOrId}/check-in/qr?playerId=${playerId}`,
        { errorBody: "skip" }
      );
      if (res.ok) {
        const data = res.data;
        setQrSvg(data.svg);
        setShowQR(playerId);
      }
    } catch {
      toast.error(t("failedQr"));
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {players.map((player) => (
        <div
          key={player.id}
          style={{ display: "flex", flexDirection: "column", gap: 8 }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              padding: "10px 14px",
              background: "var(--bg-surface)",
              border: "1px solid var(--bg-rule)",
            }}
          >
            <span style={{ fontWeight: 500 }}>{player.name}</span>
            {player.checkIn ? (
              <span className="bg-tag ok">
                <Check className="h-3 w-3" aria-hidden="true" />
                {t("checkedIn")}
              </span>
            ) : (
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  onClick={() => handleShowQR(player.id)}
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  {t("qr")}
                </button>
                <button
                  type="button"
                  className="bg-btn acc sm"
                  onClick={() => handleCheckIn(player.id)}
                  disabled={loadingId === player.id}
                >
                  {loadingId === player.id ? "..." : t("checkIn")}
                </button>
              </div>
            )}
          </div>
          {showQR === player.id && qrSvg && (
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                background: "#ffffff",
                border: "1px solid var(--bg-rule)",
                padding: 16,
              }}
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
          )}
        </div>
      ))}
    </div>
  );
}
