"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";

interface Props {
  initialKey?: string;
  initialMode: "email" | "code";
}

/** Both arms of the claim response: success fields, or the route's error body. */
interface ClaimResponse {
  magicLinkUrl?: string;
  profile?: { profileKey: string };
  error?: string;
}

/**
 * Board Grid styled profile-claim form. Toggle between email-based claim
 * (FIDE/DSB/email + birth year) and 6-digit claim-code claim. Both modes
 * post to the same endpoint; only the JSON body differs.
 */
export function ProfileClaimForm({ initialKey, initialMode }: Props) {
  const t = useTranslations("profileClaim");
  const [mode, setMode] = useState(initialMode);
  const [profileKey, setProfileKey] = useState(initialKey ?? "");
  const [fideId, setFideId] = useState("");
  const [nationalId, setNationalId] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [claimCode, setClaimCode] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const profileKeyId = useId();
  const fideIdId = useId();
  const nationalIdId = useId();
  const birthYearId = useId();
  const claimCodeId = useId();
  const emailId = useId();

  const submit = async () => {
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await apiFetch<ClaimResponse, ClaimResponse>("/api/public/profile/claim", {
        method: "POST",
        body:
          mode === "email"
            ? { mode, profileKey, fideId, nationalId, birthYear: Number(birthYear) }
            : { mode, claimCode, email },
        errorBody: "strict",
      });
      const data = res.ok ? res.data : res.body;
      if (res.ok) {
        if (data.magicLinkUrl) {
          setMessage(t("magicLinkSent"));
        } else if (data.profile) {
          setMessage(t("claimedSuccess", { profileKey: data.profile.profileKey }));
        }
      } else {
        setMessage(data.error || t("claimFailed"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      {/* Mode tab strip — sharp-cornered split toggle, matching ProfileClaim
          in screens-public.jsx. Selected tab uses .bg-btn (dark), the other
          uses .bg-btn.ghost. */}
      <div
        role="tablist"
        aria-label={t("modeTablistLabel")}
        style={{
          display: "flex",
          marginBottom: 18,
          border: "1px solid var(--bg-rule2)",
        }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "email"}
          onClick={() => setMode("email")}
          className={mode === "email" ? "bg-btn" : "bg-btn ghost"}
          style={{ flex: 1, borderRadius: 0, border: 0, justifyContent: "center" }}
        >
          {t("modeEmail")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "code"}
          onClick={() => setMode("code")}
          className={mode === "code" ? "bg-btn" : "bg-btn ghost"}
          style={{ flex: 1, borderRadius: 0, border: 0, justifyContent: "center" }}
        >
          {t("modeCode")}
        </button>
      </div>

      <div className="bg-form-card">
        {mode === "email" ? (
          <>
            <div className="bg-field" style={{ marginBottom: 12 }}>
              <label className="bg-label" htmlFor={profileKeyId}>
                {t("profileKeyLabel")}
              </label>
              <input
                id={profileKeyId}
                className="bg-input"
                value={profileKey}
                onChange={(e) => setProfileKey(e.target.value)}
                placeholder={t("profileKeyPlaceholder")}
              />
            </div>
            <div className="bg-grid-2">
              <div className="bg-field">
                <label className="bg-label" htmlFor={fideIdId}>
                  {t("fideIdLabel")}
                </label>
                <input
                  id={fideIdId}
                  className="bg-input"
                  value={fideId}
                  onChange={(e) => setFideId(e.target.value)}
                />
              </div>
              <div className="bg-field">
                <label className="bg-label" htmlFor={nationalIdId}>
                  {t("nationalIdLabel")}
                </label>
                <input
                  id={nationalIdId}
                  className="bg-input"
                  value={nationalId}
                  onChange={(e) => setNationalId(e.target.value)}
                />
              </div>
            </div>
            <div
              className="bg-field"
              style={{ marginTop: 12, maxWidth: 160 }}
            >
              <label className="bg-label" htmlFor={birthYearId}>
                {t("birthYearLabel")}
              </label>
              <input
                id={birthYearId}
                className="bg-input"
                value={birthYear}
                onChange={(e) => setBirthYear(e.target.value)}
                placeholder={t("birthYearPlaceholder")}
                inputMode="numeric"
              />
            </div>
          </>
        ) : (
          <>
            <div className="bg-field" style={{ marginBottom: 12 }}>
              <label className="bg-label" htmlFor={claimCodeId}>
                {t("claimCodeLabel")}
              </label>
              <input
                id={claimCodeId}
                className="bg-input"
                value={claimCode}
                onChange={(e) => setClaimCode(e.target.value)}
                maxLength={6}
                inputMode="numeric"
              />
            </div>
            <div className="bg-field">
              <label className="bg-label" htmlFor={emailId}>
                {t("emailLabel")}
              </label>
              <input
                id={emailId}
                type="email"
                className="bg-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
            </div>
          </>
        )}

        <button
          type="button"
          onClick={submit}
          disabled={submitting}
          className="bg-btn acc"
          style={{
            width: "100%",
            marginTop: 18,
            justifyContent: "center",
          }}
        >
          {submitting ? t("submitting") : t("submit")}
        </button>

        {message && (
          <p
            style={{
              color: "var(--bg-muted)",
              fontSize: 12,
              marginTop: 14,
              fontFamily: "var(--bg-mono)",
            }}
            role="status"
            aria-live="polite"
          >
            {message}
          </p>
        )}
      </div>
    </div>
  );
}
