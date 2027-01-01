"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";

export default function ForgotPasswordPage() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [refusal, setRefusal] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setRefusal("");

    const formData = new FormData(e.currentTarget);
    const res = await apiFetch("/api/auth/forgot-password", {
      method: "POST",
      body: { email: formData.get("email") },
      parse: "none",
      errorBody: "lenient",
    });

    // The answer is the same for every address (no account enumeration);
    // only a 409 differs: an explained refusal (e.g. no mail in the offline
    // version), shown instead of "sent".
    if (!res.ok && res.status === 409 && res.error) setRefusal(res.error);
    else setSent(true);
    setLoading(false);
  }

  return (
    <div className="bg">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "80px 24px",
        }}
      >
        <div className="bg-form-card" style={{ width: "100%", maxWidth: 420 }}>
          <h1 className="bg-h2">{t("forgotPasswordTitle")}</h1>
          <div
            style={{
              color: "var(--bg-muted)",
              fontSize: "0.8125rem",
              marginBottom: 18,
            }}
          >
            {t("forgotPasswordDescription")}
          </div>

          {sent ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <p style={{ fontSize: "0.8125rem", color: "var(--bg-ink2)", margin: 0 }}>
                {t("resetLinkSent")}
              </p>
              <Link
                href="/login"
                className="bg-btn ghost"
                style={{ textAlign: "center", textDecoration: "none" }}
              >
                {t("signIn")}
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate>
              <label className="bg-label" htmlFor="email">
                {tc("email")}
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                className="bg-input"
              />
              {refusal && (
                <p role="alert" style={{ color: "var(--bg-err)", fontSize: "0.8125rem", marginTop: 12, marginBottom: 0 }}>
                  {refusal}
                </p>
              )}
              <button
                type="submit"
                disabled={loading}
                className="bg-btn acc"
                style={{ width: "100%", marginTop: 16 }}
              >
                {loading ? t("sendingResetLink") : t("sendResetLink")}
              </button>
              <p
                style={{
                  textAlign: "center",
                  marginTop: 12,
                  fontSize: "0.8125rem",
                }}
              >
                <Link href="/login" style={{ color: "var(--bg-accent)" }}>
                  {t("signIn")}
                </Link>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
