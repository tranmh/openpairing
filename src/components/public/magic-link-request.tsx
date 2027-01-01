"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Mail } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

interface MagicLinkRequestProps {
  slugOrId: string;
}

/**
 * Board Grid styled magic-link request form. Mirrors `PubRegister` (closed
 * state) in the design pack — `.bg-form-card` shell, mono `.bg-label`,
 * sharp-cornered `.bg-input`, accent `.bg-btn`. Keeps the existing fetch
 * call and sonner toast flow so API contracts and i18n stay intact.
 */
export function MagicLinkRequest({ slugOrId }: MagicLinkRequestProps) {
  const t = useTranslations("magicLink");

  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email) return;

    setLoading(true);
    try {
      const res = await apiFetch(
        `/api/public/tournaments/${slugOrId}/magic-link`,
        {
          method: "POST",
          body: { email },
          parse: "none",
          errorBody: "strict",
        }
      );

      if (!res.ok) {
        toast.error(res.error || t("failed"));
        return;
      }

      setSent(true);
      toast.success(t("sent"));
    } catch {
      toast.error(t("failed"));
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <div className="bg-form-card" style={{ textAlign: "center" }}>
        <Mail
          aria-hidden="true"
          style={{
            width: 36,
            height: 36,
            margin: "8px auto 14px",
            color: "var(--bg-muted)",
            display: "block",
          }}
        />
        <h3 className="bg-h3 acc" style={{ marginBottom: 10 }}>
          {t("checkEmail")}
        </h3>
        <p
          style={{
            color: "var(--bg-ink2)",
            fontSize: "0.8125rem",
            lineHeight: 1.55,
            marginBottom: 14,
          }}
        >
          {t("sentTo", { email })}
        </p>
        <button
          type="button"
          className="bg-btn ghost sm"
          onClick={() => setSent(false)}
        >
          {t("differentEmail")}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="bg-form-card">
      <h3 className="bg-h3 acc" style={{ marginBottom: 10 }}>
        {t("getAccess") /* falls back if missing */}
      </h3>
      <label className="bg-label" htmlFor="magic-link-email">
        {t("emailLabel")}
      </label>
      <input
        id="magic-link-email"
        type="email"
        className="bg-input"
        placeholder={t("emailPlaceholder")}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
      />
      <p
        style={{
          color: "var(--bg-muted)",
          fontSize: "0.75rem",
          marginTop: 10,
          marginBottom: 14,
          lineHeight: 1.55,
        }}
      >
        {t("description")}
      </p>
      <button
        type="submit"
        className="bg-btn acc"
        disabled={loading || !email}
      >
        {loading ? t("sending") : t("sendMagicLink")}
      </button>
    </form>
  );
}
