"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";

export default function ChangePasswordPage() {
  const t = useTranslations("auth");
  const router = useRouter();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setLoading(true);

    const formData = new FormData(e.currentTarget);
    const currentPassword = formData.get("currentPassword") as string;
    const newPassword = formData.get("newPassword") as string;
    const confirm = formData.get("confirm") as string;

    if (newPassword !== confirm) {
      setError(t("passwordsDoNotMatch"));
      setLoading(false);
      return;
    }

    const res = await apiFetch("/api/account/change-password", {
      method: "POST",
      body: { currentPassword, newPassword },
      parse: "none",
      errorBody: "lenient",
    });

    if (res.ok) {
      // Hard reload so the refreshed session cookie is picked up by the
      // server components on the destination page.
      window.location.href = "/";
      return;
    }
    setError(res.error ?? t("invalidResetToken"));
    setLoading(false);
  }

  return (
    <div
      className="bg"
      style={{
        flex: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "32px 16px",
      }}
    >
      <div className="bg-form-card" style={{ width: "100%", maxWidth: 420, marginBottom: 0 }}>
        <h2>{t("changePasswordTitle")}</h2>
        <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem", margin: "0 0 16px" }}>
          {t("changePasswordDescription")}
        </p>
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="bg-field">
            <label htmlFor="currentPassword" className="bg-label">
              {t("currentPassword")}
            </label>
            <input
              id="currentPassword"
              name="currentPassword"
              type="password"
              className="bg-input"
              required
              autoComplete="current-password"
            />
          </div>
          <div className="bg-field">
            <label htmlFor="newPassword" className="bg-label">
              {t("newPassword")}
            </label>
            <input
              id="newPassword"
              name="newPassword"
              type="password"
              className="bg-input"
              required
              minLength={8}
              autoComplete="new-password"
            />
          </div>
          <div className="bg-field">
            <label htmlFor="confirm" className="bg-label">
              {t("confirmPassword")}
            </label>
            <input
              id="confirm"
              name="confirm"
              type="password"
              className="bg-input"
              required
              minLength={8}
              autoComplete="new-password"
            />
          </div>
          {error && (
            <p style={{ fontSize: "0.8125rem", color: "var(--bg-err)" }} role="alert">
              {error}
            </p>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <button type="submit" className="bg-btn acc" disabled={loading}>
              {loading ? t("savingPassword") : t("savePassword")}
            </button>
            <button
              type="button"
              className="bg-btn ghost"
              onClick={() => router.push("/api/auth/signout")}
            >
              {t("signOut")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
