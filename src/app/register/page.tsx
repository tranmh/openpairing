"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";

export default function RegisterPage() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [role, setRole] = useState<"PLAYER" | "ARBITER">("PLAYER");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const formData = new FormData(e.currentTarget);
    const name = formData.get("name") as string;
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;

    const res = await apiFetch("/api/auth/register", {
      method: "POST",
      body: { name, email, password, role },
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

    // Role-aware landing — mirror /login. Fresh PLAYER accounts go to /me
    // (their own dashboard), ADMIN/SUPER_ADMIN to /admin, ARBITER and any
    // unknown fallthrough to /tournaments.
    try {
      const sessionRes = await apiFetch<{ user?: { role?: string } } | null>("/api/auth/session", {
        errorBody: "skip",
      });
      if (sessionRes.ok) {
        const session = sessionRes.data;
        const role = session?.user?.role;
        if (role === "PLAYER") {
          router.push("/me");
          return;
        }
        if (role === "ADMIN" || role === "SUPER_ADMIN") {
          router.push("/admin");
          return;
        }
      }
    } catch {
      // fall through to default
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
              fontSize: 13,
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
                minLength={6}
                className="bg-input"
              />
            </div>

            <fieldset style={{ border: 0, padding: 0, margin: 0, marginBottom: 18 }}>
              <legend className="bg-label" style={{ marginBottom: 8 }}>
                {t("roleLabel")}
              </legend>
              <p
                style={{
                  color: "var(--bg-muted)",
                  fontSize: 11,
                  marginTop: 0,
                  marginBottom: 10,
                  lineHeight: 1.5,
                }}
              >
                {t("roleHelp")}
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <label
                  style={{
                    display: "flex",
                    gap: 10,
                    padding: 12,
                    border:
                      role === "PLAYER"
                        ? "2px solid var(--bg-accent)"
                        : "1px solid var(--bg-rule2)",
                    background:
                      role === "PLAYER" ? "var(--bg-accent-lo)" : "var(--bg-surface)",
                    cursor: "pointer",
                    alignItems: "flex-start",
                  }}
                >
                  <input
                    type="radio"
                    name="role"
                    value="PLAYER"
                    checked={role === "PLAYER"}
                    onChange={() => setRole("PLAYER")}
                    style={{ marginTop: 3 }}
                  />
                  <span style={{ fontSize: 13 }}>
                    <b>{t("rolePlayer")}</b>
                    <div style={{ color: "var(--bg-muted)", fontSize: 12, marginTop: 2 }}>
                      {t("rolePlayerDescription")}
                    </div>
                  </span>
                </label>
                <label
                  style={{
                    display: "flex",
                    gap: 10,
                    padding: 12,
                    border:
                      role === "ARBITER"
                        ? "2px solid var(--bg-accent)"
                        : "1px solid var(--bg-rule2)",
                    background:
                      role === "ARBITER" ? "var(--bg-accent-lo)" : "var(--bg-surface)",
                    cursor: "pointer",
                    alignItems: "flex-start",
                  }}
                >
                  <input
                    type="radio"
                    name="role"
                    value="ARBITER"
                    checked={role === "ARBITER"}
                    onChange={() => setRole("ARBITER")}
                    style={{ marginTop: 3 }}
                  />
                  <span style={{ fontSize: 13 }}>
                    <b>{t("roleArbiter")}</b>
                    <div style={{ color: "var(--bg-muted)", fontSize: 12, marginTop: 2 }}>
                      {t("roleArbiterDescription")}
                    </div>
                  </span>
                </label>
              </div>
            </fieldset>

            {error && (
              <p style={{ color: "var(--bg-err)", fontSize: 13, marginBottom: 12 }}>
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
                fontSize: 13,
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
