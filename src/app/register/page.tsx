"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";

const MIN_PASSWORD_LENGTH = 8;

export default function RegisterPage() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const formData = new FormData(e.currentTarget);
    const name = formData.get("name") as string;
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;

    // The server asks for the same (register/route.ts); said here before the request.
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t("passwordTooShort"));
      setLoading(false);
      return;
    }

    const res = await apiFetch("/api/auth/register", {
      method: "POST",
      body: { name, email, password },
      parse: "none",
      errorBody: "strict",
    });

    if (!res.ok) {
      setError(res.error || t("registrationFailed"));
      setLoading(false);
      return;
    }

    const result = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });

    if (result?.error) {
      setError(t("accountCreatedLoginFailed"));
      setLoading(false);
      return;
    }

    router.push("/tournaments");
  }

  return (
    <div className="bg">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "60px 24px",
        }}
      >
        <div className="bg-form-card" style={{ width: "100%", maxWidth: 460 }}>
          <h1 className="bg-h2">{t("createAccount")}</h1>
          <div
            style={{
              color: "var(--bg-muted)",
              fontSize: "0.8125rem",
              marginBottom: 18,
            }}
          >
            {t("createAccountDescription")}
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <div style={{ marginBottom: 12 }}>
              <label className="bg-label" htmlFor="name">
                {tc("name")}
              </label>
              <input id="name" name="name" required className="bg-input" />
            </div>
            <div style={{ marginBottom: 12 }}>
              <label className="bg-label" htmlFor="email">
                {tc("email")}
              </label>
              <input id="email" name="email" type="email" required className="bg-input" />
            </div>
            <div style={{ marginBottom: 14 }}>
              <label className="bg-label" htmlFor="password">
                {t("password")}
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                minLength={MIN_PASSWORD_LENGTH}
                aria-describedby="password-hint"
                className="bg-input"
              />
              <p id="password-hint" style={{ color: "var(--bg-muted)", fontSize: "0.75rem", margin: "4px 0 0" }}>
                {t("passwordTooShort")}
              </p>
            </div>

            {error && (
              <p role="alert" style={{ color: "var(--bg-err)", fontSize: "0.8125rem", marginBottom: 12 }}>
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={loading}
              className="bg-btn acc"
              style={{ width: "100%" }}
            >
              {loading ? t("creatingAccount") : t("register")}
            </button>
            <p
              style={{
                textAlign: "center",
                marginTop: 12,
                fontSize: "0.8125rem",
                color: "var(--bg-muted)",
              }}
            >
              {t("hasAccount")}{" "}
              <Link href="/login" style={{ color: "var(--bg-accent)" }}>
                {t("signIn")}
              </Link>
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}
