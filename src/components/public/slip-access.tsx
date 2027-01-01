"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { KeyRound } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

/** The code a slip's QR link carries in its fragment (`#code=ABCD-EFGH`), or null. */
export function codeFromHash(hash: string): string | null {
  const m = /(?:^#|&)code=([^&]+)/.exec(hash);
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * Portal sign-in with an access slip (docs/plans/offline-single-binary.md,
 * Phase 4 D). A scanned QR code brings the code in the URL fragment — never
 * sent to a server, removed from the address bar at once —; a typed code
 * comes from the form. Success → the portal (that one player).
 */
export function SlipAccess({ slugOrId }: { slugOrId: string }) {
  const t = useTranslations("accessSlip");
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tried = useRef(false);

  async function signIn(value: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch(`/api/public/tournaments/${encodeURIComponent(slugOrId)}/portal/slip`, {
        method: "POST",
        body: { code: value },
        parse: "none",
        errorBody: "strict",
      });
      if (!r.ok) {
        setError(r.error || t("invalid"));
        return;
      }
      router.replace(`/public/tournaments/${encodeURIComponent(slugOrId)}/portal`);
    } catch {
      setError(t("failed"));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    // On arrival, and when a link with a new code is opened while this page is already shown
    // (only the fragment changes: no new page load).
    function takeCode() {
      const fromHash = codeFromHash(window.location.hash);
      if (!fromHash) return;
      // Out of the address bar and the history before anything else.
      window.history.replaceState(null, "", window.location.pathname);
      void Promise.resolve().then(() => {
        setCode(fromHash);
        return signIn(fromHash);
      });
    }
    if (!tried.current) {
      tried.current = true;
      takeCode();
    }
    window.addEventListener("hashchange", takeCode);
    return () => window.removeEventListener("hashchange", takeCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  return (
    <form
      className="bg-form-card"
      data-testid="slip-access-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.trim()) void signIn(code);
      }}
    >
      <h3 className="bg-h3 acc" style={{ marginBottom: 10, display: "flex", alignItems: "center", gap: 8 }}>
        <KeyRound className="h-5 w-5" aria-hidden="true" />
        {t("title")}
      </h3>
      <label className="bg-label" htmlFor="slip-code">
        {t("codeLabel")}
      </label>
      <input
        id="slip-code"
        className="bg-input"
        inputMode="text"
        autoCapitalize="characters"
        autoComplete="one-time-code"
        spellCheck={false}
        maxLength={20}
        placeholder="ABCD-EFGH"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        aria-describedby="slip-code-help"
        aria-invalid={error ? true : undefined}
        style={{ fontFamily: "var(--font-mono, monospace)", letterSpacing: "0.12em", textTransform: "uppercase" }}
        dir="ltr"
        required
      />
      <p id="slip-code-help" style={{ color: "var(--bg-muted)", fontSize: "0.75rem", marginTop: 10, marginBottom: 14, lineHeight: 1.55 }}>
        {t("help")}
      </p>
      {error ? (
        <p role="alert" data-testid="slip-access-error" style={{ color: "var(--bg-err, #b42318)", fontSize: "0.8125rem", marginBottom: 12 }}>
          {error}
        </p>
      ) : null}
      <button type="submit" className="bg-btn acc" disabled={busy} data-testid="slip-access-submit">
        {busy ? t("signingIn") : t("signIn")}
      </button>
    </form>
  );
}
