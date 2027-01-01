"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { SplitPlayerModal } from "@/components/account/split-player-modal";
import { apiFetch } from "@/lib/client/api-fetch";

export interface ClaimedPlayerProfile {
  id: string;
  profileKey: string;
  publicSlug: string | null;
  displayName: string | null;
  consent: "NONE" | "OPT_IN" | "OPT_OUT";
  pendingErasureExecuteAt: string | null;
}

interface Props {
  profiles: ClaimedPlayerProfile[];
}

export function PlayerProfilesTab({ profiles }: Props) {
  const t = useTranslations("playerProfile");
  const format = useFormat();
  const [busy, setBusy] = useState<string | null>(null);
  const [splitFor, setSplitFor] = useState<{
    profileKey: string;
    name: string;
  } | null>(null);

  const requestErase = async (key: string) => {
    if (!confirm(t("eraseConfirm"))) return;
    setBusy(key);
    try {
      await apiFetch(`/api/public/profile/${encodeURIComponent(key)}/erase`, {
        method: "POST",
        parse: "none",
        errorBody: "skip",
      });
      window.location.reload();
    } finally {
      setBusy(null);
    }
  };

  const cancelErase = async (key: string) => {
    setBusy(key);
    try {
      await apiFetch(`/api/public/profile/${encodeURIComponent(key)}/erase`, {
        method: "DELETE",
        parse: "none",
        errorBody: "skip",
      });
      window.location.reload();
    } finally {
      setBusy(null);
    }
  };

  const downloadExport = (key: string) => {
    // Full navigation to the export API route (a file download, not a page),
    // so router.push() doesn't apply; assign() avoids mutating a global.
    window.location.assign(`/api/public/profile/${encodeURIComponent(key)}/export`);
  };

  if (profiles.length === 0) {
    return (
      <div className="bg-form-card">
        <h2>{t("playerProfileSection")}</h2>
        <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem", margin: "0 0 12px" }}>
          {t("noPlayerProfiles")}
        </p>
        <Link href="/public/profile/claim" className="bg-btn link">
          {t("claimYours")}
        </Link>
      </div>
    );
  }

  return (
    <div className="bg-form-card">
      <h2>{t("playerProfileSection")}</h2>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {profiles.map((p) => {
          const url = `/public/players/${p.publicSlug ?? p.profileKey}`;
          const consentClass =
            p.consent === "OPT_IN"
              ? "ok"
              : p.consent === "OPT_OUT"
              ? "err"
              : "muted";
          return (
            <div
              key={p.id}
              style={{
                border: "1px solid var(--bg-rule)",
                padding: 14,
                background: "var(--bg-bg)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                  marginBottom: 10,
                }}
              >
                <div>
                  <div style={{ fontWeight: 500 }}>
                    {p.displayName ?? p.profileKey}
                  </div>
                  <div
                    style={{
                      fontFamily: "var(--bg-mono)",
                      fontSize: "0.6875rem",
                      color: "var(--bg-muted)",
                      marginTop: 2,
                    }}
                  >
                    {p.profileKey}
                  </div>
                </div>
                <span className={`bg-tag ${consentClass}`}>{p.consent}</span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <Link href={url} className="bg-btn sm ghost">
                  {t("viewPublic")}
                </Link>
                <button
                  type="button"
                  className="bg-btn sm ghost"
                  onClick={() => downloadExport(p.profileKey)}
                >
                  {t("exportData")}
                </button>
                <button
                  type="button"
                  className="bg-btn sm ghost"
                  onClick={() =>
                    setSplitFor({
                      profileKey: p.profileKey,
                      name: p.displayName ?? p.profileKey,
                    })
                  }
                >
                  {t("splitOff")}
                </button>
                {p.pendingErasureExecuteAt ? (
                  <button
                    type="button"
                    className="bg-btn sm ghost"
                    onClick={() => cancelErase(p.profileKey)}
                    disabled={busy === p.profileKey}
                  >
                    {t("cancelErasure", {
                      date: format.date(p.pendingErasureExecuteAt),
                    })}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="bg-btn sm danger"
                    onClick={() => requestErase(p.profileKey)}
                    disabled={busy === p.profileKey}
                  >
                    {t("requestErasure")}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {splitFor && (
        <SplitPlayerModal
          profileKey={splitFor.profileKey}
          playerName={splitFor.name}
          open={!!splitFor}
          onOpenChange={(open) => !open && setSplitFor(null)}
          onSuccess={() => {
            window.location.reload();
          }}
        />
      )}
    </div>
  );
}
