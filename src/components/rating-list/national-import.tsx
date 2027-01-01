"use client";

import { useState, useRef } from "react";
import { MAPPABLE_FIELDS } from "@/lib/rating-lists/constants";
import { previewNationalFile } from "@/lib/rating-lists/national-parser";
import { parseBsb281, type Bsb281ParseResult } from "@/lib/parsers/bsb281";
import type { MappableField } from "@/lib/rating-lists/constants";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { apiFetch } from "@/lib/client/api-fetch";

interface NationalImportProps {
  onImported: () => void;
}

type Step = "upload" | "mapping" | "bsb281-preview" | "importing";
type Format = "csv" | "bsb281";

/** Auto-guess a mapping based on the header name */
export function guessField(header: string): MappableField {
  const h = header.toLowerCase().trim();
  if (h === "name" || h === "player" || h === "player name") return "name";
  if (h === "rating" || h === "elo" || h === "rtg") return "rating";
  if (h === "id" || h === "national id" || h === "nationalid" || h === "nat_id")
    return "nationalId";
  if (h === "fide id" || h === "fideid" || h === "fide_id" || h === "fide")
    return "fideId";
  if (h === "title") return "title";
  if (h === "federation" || h === "fed") return "federation";
  if (h === "club") return "club";
  if (h === "birth" || h === "birthdate" || h === "birth date" || h === "dob" || h === "born")
    return "birthDate";
  if (h === "sex" || h === "gender") return "sex";
  if (h === "k" || h === "kfactor" || h === "k-factor" || h === "k factor")
    return "kFactor";
  return "skip";
}

export function NationalImport({ onImported }: NationalImportProps) {
  const t = useTranslations("ratingList");
  const tc = useTranslations("common");
  const tcsv = useTranslations("csvParser");
  const local = useFormat();

  const FIELD_LABELS: Record<MappableField, string> = {
    name: tcsv("name"),
    rating: tcsv("rtgNational"),
    nationalId: tcsv("nationalId"),
    fideId: tcsv("fideId"),
    title: tcsv("title"),
    federation: tcsv("federation"),
    club: tcsv("club"),
    birthDate: tcsv("birthDate"),
    sex: tcsv("sex"),
    kFactor: tcsv("kFactor"),
    skip: tcsv("skip"),
  };

  const [step, setStep] = useState<Step>("upload");
  const [format, setFormat] = useState<Format>("csv");
  const [error, setError] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string>("");
  const [fileName, setFileName] = useState<string>("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [preview, setPreview] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<string, MappableField>>({});
  const [bsb281Result, setBsb281Result] = useState<Bsb281ParseResult | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<File | null>(null);

  function handleFile(file: File) {
    setError(null);
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;

      if (format === "bsb281") {
        try {
          const result = parseBsb281(content);
          setFileContent(content);
          setFileName(file.name);
          setBsb281Result(result);
          fileRef.current = file;
          setStep("bsb281-preview");
        } catch (err) {
          setError(err instanceof Error ? err.message : t("failedParse"));
        }
        return;
      }

      try {
        const result = previewNationalFile(content);
        setFileContent(content);
        setFileName(file.name);
        setHeaders(result.headers);
        setPreview(result.preview);
        fileRef.current = file;
        const guessed: Record<string, MappableField> = {};
        for (const h of result.headers) {
          guessed[h] = guessField(h);
        }
        setMapping(guessed);
        setStep("mapping");
      } catch (err) {
        setError(err instanceof Error ? err.message : t("failedParse"));
      }
    };
    reader.onerror = () => setError(t("failedRead"));
    reader.readAsText(file);
  }

  function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    setDragging(true);
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }

  function updateMapping(header: string, field: MappableField) {
    setMapping((prev) => ({ ...prev, [header]: field }));
  }

  const mappedFields = Object.values(mapping).filter((f) => f !== "skip");
  const hasName = mappedFields.includes("name");
  const hasRating = mappedFields.includes("rating");
  const isValid = hasName && hasRating;

  const entryCount = fileContent
    ? fileContent.split(/\r?\n/).filter((l) => l.trim() !== "").length - 1
    : 0;

  async function handleImport() {
    if (!fileRef.current) return;
    const returnStep = format === "bsb281" ? "bsb281-preview" : "mapping";
    setStep("importing");
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", fileRef.current);
      formData.append("type", "NATIONAL");
      if (format === "bsb281") {
        formData.append("format", "bsb281");
      } else {
        formData.append("mapping", JSON.stringify(mapping));
      }

      const res = await apiFetch("/api/rating-lists", {
        method: "POST",
        rawBody: formData,
        parse: "none",
        errorBody: "strict",
      });
      if (!res.ok) {
        throw new Error(res.error || t("failedImport"));
      }
      resetState();
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("failedImport"));
      setStep(returnStep);
    }
  }

  function resetState() {
    setStep("upload");
    setError(null);
    setFileContent("");
    setFileName("");
    setHeaders([]);
    setPreview([]);
    setMapping({});
    setBsb281Result(null);
    fileRef.current = null;
  }

  if (step === "upload") {
    return (
      <div>
        <div
          role="radiogroup"
          aria-label={t("formatLabel")}
          style={{ display: "flex", gap: 8, marginBottom: 12 }}
        >
          <button
            type="button"
            role="radio"
            aria-checked={format === "csv"}
            className={`bg-btn ${format === "csv" ? "acc" : "ghost"}`}
            onClick={() => setFormat("csv")}
          >
            {t("formatCsv")}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={format === "bsb281"}
            className={`bg-btn ${format === "bsb281" ? "acc" : "ghost"}`}
            onClick={() => setFormat("bsb281")}
          >
            {t("formatBsb281")}
          </button>
        </div>

        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: 32,
            textAlign: "center",
            border: dragging
              ? "2px dashed var(--bg-accent)"
              : "2px dashed var(--bg-rule2)",
            background: dragging ? "var(--bg-accent-lo)" : "var(--bg-surface)",
            cursor: "pointer",
          }}
        >
          <p style={{ fontSize: "0.8125rem", fontWeight: 500, margin: 0 }}>
            {t("dragDrop")}
          </p>
          <p
            style={{
              fontSize: "0.75rem",
              color: "var(--bg-muted)",
              margin: "4px 0 0",
            }}
          >
            {t("orBrowse")}
          </p>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept={format === "bsb281" ? ".bsb,.txt" : ".csv,.txt"}
          style={{ display: "none" }}
          onChange={handleFileInput}
        />
        {error && (
          <p style={{ color: "var(--bg-err)", marginTop: 10, fontSize: "0.8125rem" }}>
            {error}
          </p>
        )}
      </div>
    );
  }

  if (step === "importing") {
    return (
      <div style={{ padding: "24px 0", textAlign: "center" }}>
        <span style={{ color: "var(--bg-muted)", fontSize: "0.8125rem" }}>
          {t("importingFile", { fileName })}
        </span>
      </div>
    );
  }

  if (step === "bsb281-preview" && bsb281Result) {
    const sample = bsb281Result.entries.slice(0, 10);
    return (
      <div className="bg-form-card">
        <h2>{t("bsb281PreviewTitle", { fileName })}</h2>

        {bsb281Result.recordsSkipped > 0 && (
          <p style={{ color: "var(--bg-warn)", fontSize: "0.75rem", marginBottom: 10 }}>
            {t("bsb281Skipped", { count: bsb281Result.recordsSkipped })}
          </p>
        )}

        {sample.length > 0 && (
          <div
            style={{
              border: "1px solid var(--bg-rule)",
              marginBottom: 14,
              overflowX: "auto",
            }}
          >
            <table className="bg-table">
              <thead>
                <tr>
                  <th>{tcsv("name")}</th>
                  <th>{tcsv("rtgNational")}</th>
                  <th>{tcsv("nationalId")}</th>
                  <th>{tcsv("federation")}</th>
                </tr>
              </thead>
              <tbody>
                {sample.map((entry, i) => (
                  <tr key={i}>
                    <td>{entry.name}</td>
                    <td>{entry.rating || ""}</td>
                    <td>{entry.nationalId ?? ""}</td>
                    <td>{entry.federation ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {error && (
          <p style={{ color: "var(--bg-err)", fontSize: "0.8125rem", marginBottom: 10 }}>
            {error}
          </p>
        )}

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button type="button" className="bg-btn ghost" onClick={resetState}>
            {tc("cancel")}
          </button>
          <button
            type="button"
            className="bg-btn acc"
            disabled={bsb281Result.entries.length === 0}
            onClick={handleImport}
          >
            {t("importEntries", { count: local.number(bsb281Result.entries.length) })}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-form-card">
      <h2>{t("mapColumns", { fileName })}</h2>

      <div style={{ display: "grid", gap: 10, marginBottom: 14 }}>
        {headers.map((header) => (
          <div
            key={header}
            style={{ display: "flex", alignItems: "center", gap: 12 }}
          >
            <span
              style={{
                width: 180,
                fontSize: "0.8125rem",
                fontWeight: 500,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              title={header}
            >
              {header}
            </span>
            <select
              className="bg-select"
              aria-label={header}
              style={{ width: 200 }}
              value={mapping[header] ?? "skip"}
              onChange={(e) =>
                updateMapping(header, e.target.value as MappableField)
              }
            >
              {MAPPABLE_FIELDS.map((field) => (
                <option key={field} value={field}>
                  {FIELD_LABELS[field]}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>

      {preview.length > 0 && (
        <div
          style={{
            border: "1px solid var(--bg-rule)",
            marginBottom: 14,
            overflowX: "auto",
          }}
        >
          <table className="bg-table">
            <thead>
              <tr>
                {headers.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.map((row, i) => (
                <tr key={i}>
                  {headers.map((_, j) => (
                    <td key={j}>{row[j] ?? ""}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!isValid && (
        <p style={{ color: "var(--bg-warn)", fontSize: "0.75rem", marginBottom: 10 }}>
          {t("nameAndRatingRequired")}
        </p>
      )}

      {error && (
        <p style={{ color: "var(--bg-err)", fontSize: "0.8125rem", marginBottom: 10 }}>
          {error}
        </p>
      )}

      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <button type="button" className="bg-btn ghost" onClick={resetState}>
          {tc("cancel")}
        </button>
        <button
          type="button"
          className="bg-btn acc"
          disabled={!isValid}
          onClick={handleImport}
        >
          {t("importEntries", { count: local.number(entryCount) })}
        </button>
      </div>
    </div>
  );
}
