"use client";

import { useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";

interface FideImportProps {
  onImported: () => void;
}

export function FideImport({ onImported }: FideImportProps) {
  const t = useTranslations("ratingList");
  const tc = useTranslations("common");
  const [importing, setImporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fileType, setFileType] = useState("FIDE_STANDARD");
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFideImport(type: string) {
    setImporting(type);
    setError(null);
    try {
      const res = await apiFetch("/api/rating-lists", {
        method: "POST",
        body: { type },
        parse: "none",
        errorBody: "strict",
      });
      if (!res.ok) {
        throw new Error(res.error || t("failedImport"));
      }
      onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("failedImportFide"));
    } finally {
      setImporting(null);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting("file");
    setError(null);
    try {
      const formData = new FormData();
      formData.append("type", fileType);
      formData.append("file", file);
      const res = await apiFetch("/api/rating-lists", {
        method: "POST",
        rawBody: formData,
        parse: "none",
        errorBody: "strict",
      });
      if (!res.ok) {
        throw new Error(res.error || t("failedImportFile"));
      }
      onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("failedImportFile"));
    } finally {
      setImporting(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const isImporting = importing !== null;

  const listLabels: Record<string, string> = {
    FIDE_STANDARD: t("standardList"),
    FIDE_RAPID: t("rapidList"),
    FIDE_BLITZ: t("blitzList"),
  };

  return (
    <div>
      <div
        style={{
          display: "flex",
          gap: 10,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        {(["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as const).map((type) => (
          <button
            key={type}
            type="button"
            className="bg-btn"
            disabled={isImporting}
            onClick={() => handleFideImport(type)}
          >
            {importing === type ? tc("loading") : `⬇ ${listLabels[type]}`}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            color: "var(--bg-muted)",
            fontSize: "0.8125rem",
            flexWrap: "wrap",
          }}
        >
          {t("orUpload")}
          <select
            className="bg-select"
            aria-label={t("fideFileType")}
            style={{ width: 130 }}
            value={fileType}
            onChange={(e) => setFileType(e.target.value)}
          >
            <option value="FIDE_STANDARD">{t("standard")}</option>
            <option value="FIDE_RAPID">{t("rapid")}</option>
            <option value="FIDE_BLITZ">{t("blitz")}</option>
          </select>
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={isImporting}
          >
            {t("browse")}
          </button>
        </span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".zip,.xml"
        style={{ display: "none" }}
        onChange={handleFileUpload}
      />

      {error && (
        <p style={{ color: "var(--bg-err)", marginTop: 10, fontSize: "0.8125rem" }}>
          {error}
        </p>
      )}
    </div>
  );
}
