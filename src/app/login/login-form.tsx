"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { postLoginPath } from "@/lib/url/post-login";
import { apiFetch } from "@/lib/client/api-fetch";

type Tab = "magic" | "password";

/**
 * @param next Where to return after a password sign-in (`/login?next=…`, set
 *   by the proxy auth redirect and protected pages). Re-validated by
 *   postLoginPath — unsafe or missing values fall back to the role's home.
 */
export function LoginForm({ next }: { next?: string | null } = {}) {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const tEmail = useTranslations("magicLink");
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("magic");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);

  async function handlePasswordLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setInfo("");

    const formData = new FormData(e.currentTarget);
    const result = await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirect: false,
    });

    if (result?.error) {
      setError(t("invalidCredentials"));
      setLoading(false);
    } else {
      // A safe ?next= wins; otherwise redirect by role. Fetch the
      // freshly-minted session so we know which dashboard to land on.
      // Administrators → /admin, everyone else (and on any session-fetch
      // error) → /tournaments.
      let role: string | undefined;
      try {
        const sessionRes = await apiFetch<{ user?: { role?: string } } | null>("/api/auth/session", {
          errorBody: "skip",
        });
        if (sessionRes.ok) {
          const session = sessionRes.data;
          role = session?.user?.role;
        }
      } catch {
        // fall through to default
      }
      router.push(postLoginPath(role, next));
    }
  }

  async function handleMagicLink(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setInfo("");

    const formData = new FormData(e.currentTarget);
    const email = String(formData.get("email") ?? "").trim();
    if (!email) {
      setError(t("invalidCredentials"));
      setLoading(false);
      return;
    }

    try {
      const res = await apiFetch("/api/auth/email-link/request", {
        method: "POST",
        body: { email },
        parse: "none",
        errorBody: "lenient",
      });
      if (res.ok) {
        setInfo(t("emailLinkSent", { email }));
      } else {
        // A 409 is an explained refusal (e.g. no mail in the offline version): show its text.
        setError(res.status === 409 && res.error ? res.error : t("invalidCredentials"));
      }
    } catch {
      setError(t("invalidCredentials"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-form-card" style={{ width: "100%", maxWidth: 420 }}>
      <h1 className="bg-h2" style={{ marginBottom: 6 }}>
        {t("signIn")}
      </h1>
      <div
        style={{
          color: "var(--bg-muted)",
          fontSize: "0.8125rem",
          marginBottom: 18,
        }}
      >
        {t("signInDescription")}
      </div>

      {/* Tabs — sharp-cornered button row inside a 1px rule, per Board Grid */}
      <div
        role="tablist"
        aria-label={t("signIn")}
        style={{
          display: "flex",
          marginBottom: 16,
          border: "1px solid var(--bg-rule2)",
        }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "magic"}
          onClick={() => setTab("magic")}
          className={`bg-btn ${tab === "magic" ? "" : "ghost"}`}
          style={{ flex: 1, border: 0 }}
        >
          {t("tabMagicLink")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "password"}
          onClick={() => setTab("password")}
          className={`bg-btn ${tab === "password" ? "" : "ghost"}`}
          style={{ flex: 1, border: 0 }}
        >
          {t("tabPassword")}
        </button>
      </div>

      {tab === "magic" ? (
        <form onSubmit={handleMagicLink} noValidate>
          <label className="bg-label" htmlFor="email-magic">
            {tc("email")}
          </label>
          <input
            id="email-magic"
            name="email"
            type="email"
            required
            autoComplete="email"
            placeholder={tEmail("emailPlaceholder")}
            className="bg-input"
          />
          <small
            style={{
              display: "block",
              color: "var(--bg-muted)",
              fontSize: "0.6875rem",
              marginTop: 6,
              marginBottom: 16,
            }}
          >
            {t("magicLinkHint")}
          </small>
          {error && (
            <p style={{ color: "var(--bg-err)", fontSize: "0.8125rem", marginBottom: 12 }}>
              {error}
            </p>
          )}
          {info && (
            <p style={{ color: "var(--bg-accent-hi)", fontSize: "0.8125rem", marginBottom: 12 }}>
              {info}
            </p>
          )}
          <button
            type="submit"
            disabled={loading}
            className="bg-btn acc"
            style={{ width: "100%" }}
          >
            {loading ? t("signingIn") : t("sendMagicLink")}
          </button>
        </form>
      ) : (
        <form onSubmit={handlePasswordLogin} noValidate>
          <label className="bg-label" htmlFor="email">
            {tc("email")}
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className="bg-input"
          />
          <div style={{ height: 14 }} />
          <label className="bg-label" htmlFor="password">
            {t("password")}
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
            className="bg-input"
          />
          <div
            style={{
              textAlign: "right",
              marginTop: 8,
              marginBottom: 12,
              fontSize: "0.75rem",
            }}
          >
            <a
              href="/forgot-password"
              style={{ color: "var(--bg-accent)" }}
            >
              {t("forgotPassword")}
            </a>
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
            {loading ? t("signingIn") : t("signIn")}
          </button>
        </form>
      )}
    </div>
  );
}
