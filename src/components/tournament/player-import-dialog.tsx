// src/components/tournament/player-import-dialog.tsx
"use client";

import { useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  previewCsv,
  parseCsvPlayers,
  guessPlayerField,
  PLAYER_MAPPABLE_FIELDS,
} from "@/lib/parsers/csv-parser";
import type { PlayerMappableField } from "@/lib/parsers/csv-parser";
import { apiFetch } from "@/lib/client/api-fetch";
import { EntryClosedNotice } from "./late-entry-section";

interface PlayerImportDialogProps {
  tournamentId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}

type Step = "upload" | "mapping" | "importing";

export function PlayerImportDialog({
  tournamentId,
  open,
  onOpenChange,
  onImported,
}: PlayerImportDialogProps) {
  const t = useTranslations("playerImport");
  const tc = useTranslations("common");
  const format = useFormat();
  const [step, setStep] = useState<Step>("upload");
  const [error, setError] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string>("");
  const [fileName, setFileName] = useState<string>("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [preview, setPreview] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<string, PlayerMappableField>>({});
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Target labels in the user's language (altbach-day FINDING-35).
  const fieldLabel = (field: PlayerMappableField) => t(`fields.${field}`);

  function resetState() {
    setStep("upload");
    setError(null);
    setFileContent("");
    setFileName("");
    setHeaders([]);
    setPreview([]);
    setMapping({});
  }

  function handleOpenChange(open: boolean) {
    if (!open) resetState();
    onOpenChange(open);
  }

  function handleFile(file: File) {
    setError(null);
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      try {
        const result = previewCsv(content);
        setFileContent(content);
        setFileName(file.name);
        setHeaders(result.headers);
        setPreview(result.preview);
        // Auto-guess mappings
        const guessed: Record<string, PlayerMappableField> = {};
        for (const h of result.headers) {
          guessed[h] = guessPlayerField(h);
        }
        setMapping(guessed);
        setStep("mapping");
      } catch (err) {
        setError(err instanceof Error ? err.message : t("failedToParse"));
      }
    };
    reader.onerror = () => setError(t("failedToRead"));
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

  function updateMapping(header: string, field: PlayerMappableField) {
    setMapping((prev) => ({ ...prev, [header]: field }));
  }

  const hasName = Object.values(mapping).includes("name");

  // Count data rows
  const entryCount = fileContent
    ? fileContent.split(/\r?\n/).filter((l) => l.trim() !== "").length - 1
    : 0;

  async function handleImport() {
    setStep("importing");
    setError(null);
    try {
      const players = parseCsvPlayers(fileContent, mapping);
      if (players.length === 0) {
        throw new Error(t("noValidPlayers"));
      }

      const res = await apiFetch<{ imported: number }>(
        `/api/tournaments/${tournamentId}/players/bulk`,
        {
          method: "POST",
          body: { players },
          errorBody: "strict",
        }
      );

      if (!res.ok) {
        throw new Error(res.error || t("failedToImport"));
      }

      const { imported } = res.data;
      toast.success(t("successImported", { count: imported }));
      resetState();
      onOpenChange(false);
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("failedToImport"));
      setStep("mapping");
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>
            {step === "upload" && t("description")}
            {step === "mapping" && t("mapColumns", { fileName })}
            {step === "importing" && t("importingPlayers")}
          </DialogDescription>
        </DialogHeader>

        {/* A finished tournament takes no new player: said before the upload (F-B10). */}
        <EntryClosedNotice tournamentId={tournamentId} entity="player" enabled={open} />

        {/* Step 1: Upload */}
        {step === "upload" && (
          <div className="space-y-4">
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
                dragging
                  ? "border-primary bg-primary/5"
                  : "border-muted-foreground/25 hover:border-primary/50"
              }`}
            >
              <p className="text-sm font-medium">
                {t("dragDrop")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("orBrowse")}
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt"
              className="hidden"
              onChange={handleFileInput}
            />
          </div>
        )}

        {/* Step 2: Column Mapping */}
        {step === "mapping" && (
          <div className="space-y-4">
            <div className="max-h-48 space-y-2 overflow-y-auto">
              {headers.map((header) => (
                <div key={header} className="flex min-w-0 items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium sm:w-36 sm:flex-none" title={header}>
                    {header}
                  </span>
                  <Select
                    value={mapping[header] ?? "skip"}
                    onValueChange={(v) => updateMapping(header, v as PlayerMappableField)}
                    items={Object.fromEntries(PLAYER_MAPPABLE_FIELDS.map((field) => [field, fieldLabel(field)]))}
                  >
                    <SelectTrigger className="w-[180px] shrink-0" aria-label={t("columnTarget", { column: header })}>
                      <SelectValue placeholder={t("skip")} />
                    </SelectTrigger>
                    <SelectContent>
                      {PLAYER_MAPPABLE_FIELDS.map((field) => (
                        <SelectItem key={field} value={field}>
                          {fieldLabel(field)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>

            {preview.length > 0 && (
              <div className="overflow-x-auto rounded border">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      {headers.map((h) => (
                        <th key={h} className="px-2 py-1 text-left font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((row, i) => (
                      <tr key={i} className="border-b last:border-b-0">
                        {headers.map((_, j) => (
                          <td key={j} className="px-2 py-1">
                            {row[j] ?? ""}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!hasName && (
              <p className="text-xs text-amber-600">
                {t("nameMustBeMapped")}
              </p>
            )}
          </div>
        )}

        {/* Step 3: Importing */}
        {step === "importing" && (
          <div className="flex items-center gap-2 py-8 justify-center">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <span className="text-sm text-muted-foreground">
              {t("importingCount", { count: format.number(entryCount) })}
            </span>
          </div>
        )}

        {error && <p className="text-sm text-red-500">{error}</p>}

        {/* Footer */}
        {step === "mapping" && (
          <DialogFooter>
            <Button variant="outline" onClick={() => handleOpenChange(false)}>
              {tc("cancel")}
            </Button>
            <Button disabled={!hasName} onClick={handleImport}>
              {t("importCount", { count: format.number(entryCount) })}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
