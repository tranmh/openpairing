"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errorPage");

  useEffect(() => {
    console.error("Unhandled error:", error);
  }, [error]);

  return (
    <div className="bg">
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "120px 24px 80px",
          gap: 18,
          textAlign: "center",
        }}
      >
        <div
          style={{
            width: 56,
            height: 56,
            border: "2px solid var(--bg-err)",
            background: "var(--bg-surface)",
            color: "var(--bg-err)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <AlertTriangle size={28} aria-hidden="true" />
        </div>
        <h1 className="bg-h1" style={{ fontSize: "2rem" }}>
          {t("title")}
        </h1>
        <p
          style={{
            color: "var(--bg-muted)",
            fontSize: "0.875rem",
            margin: 0,
            maxWidth: 420,
          }}
        >
          {t("description")}
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
          <button type="button" onClick={reset} className="bg-btn acc">
            {t("tryAgain")}
          </button>
          <Link href="/" className="bg-btn ghost" style={{ textDecoration: "none" }}>
            {t("goHome")}
          </Link>
        </div>
        {error.digest && (
          <p
            style={{
              marginTop: 6,
              fontFamily: "var(--bg-mono)",
              fontSize: "0.6875rem",
              color: "var(--bg-muted)",
            }}
          >
            id: {error.digest}
          </p>
        )}
      </div>
    </div>
  );
}
