"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";

export default function ResetPasswordPage() {
  const t = useTranslations("auth");
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setLoading(true);

    const formData = new FormData(e.currentTarget);
    const password = formData.get("password") as string;
    const confirm = formData.get("confirm") as string;

    if (password !== confirm) {
      setError(t("passwordsDoNotMatch"));
      setLoading(false);
      return;
    }

    const res = await apiFetch("/api/auth/reset-password", {
      method: "POST",
      body: { token, password },
      parse: "none",
      errorBody: "skip",
    });

    if (res.ok) {
      setSuccess(true);
    } else {
      setError(t("invalidResetToken"));
    }
    setLoading(false);
  }

  if (!token) {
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
          <div className="bg-form-card" style={{ width: "100%", maxWidth: 420, textAlign: "center" }}>
            <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", marginBottom: 16 }}>
              {t("invalidResetToken")}
            </p>
            <Link
              href="/forgot-password"
              style={{ color: "var(--bg-accent)", fontSize: "0.8125rem" }}
            >
              {t("tryAgain")}
            </Link>
          </div>
        </div>
      </div>
    );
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
          <h1 className="bg-h2">{t("resetPasswordTitle")}</h1>
          <div
            style={{
              color: "var(--bg-muted)",
              fontSize: "0.8125rem",
              marginBottom: 18,
            }}
          >
            {t("resetPasswordDescription")}
          </div>

          {success ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <p style={{ fontSize: "0.8125rem", color: "var(--bg-ink2)", margin: 0 }}>
                {t("passwordResetSuccess")}
              </p>
              <Link
                href="/login"
                className="bg-btn acc"
                style={{ textAlign: "center", textDecoration: "none" }}
              >
                {t("signIn")}
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate>
              <div style={{ marginBottom: 12 }}>
                <label className="bg-label" htmlFor="password">
                  {t("newPassword")}
                </label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  minLength={6}
                  className="bg-input"
                />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label className="bg-label" htmlFor="confirm">
                  {t("confirmPassword")}
                </label>
                <input
                  id="confirm"
                  name="confirm"
                  type="password"
                  required
                  minLength={6}
                  className="bg-input"
                />
              </div>
              {error && (
                <p style={{ color: "var(--bg-err)", fontSize: "0.8125rem", marginBottom: 12 }}>
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={loading}
                className="bg-btn acc"
                style={{ width: "100%" }}
              >
                {loading ? t("resettingPassword") : t("resetPassword")}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
