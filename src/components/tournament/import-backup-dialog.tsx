"use client";

import { useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Upload } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

export function ImportBackupDialog() {
  const tt = useTranslations("tournament");
  const tc = useTranslations("common");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ name: string; players: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);
    setError(null);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target?.result as string);
        setPreview({
          name: data.tournament?.name ?? "Unknown",
          players: data.players?.length ?? 0,
        });
      } catch {
        setError(tt("invalidJsonFile"));
        setPreview(null);
      }
    };
    reader.readAsText(f);
  }

  async function handleImport() {
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      // Strict error body: a non-JSON answer still lands in the catch below.
      const res = await apiFetch<{ id: string }>("/api/tournaments/import", {
        method: "POST",
        body: data,
        errorBody: "strict",
      });
      if (res.ok) {
        const result = res.data;
        router.push(`/tournaments/${result.id}`);
        router.refresh();
      } else {
        setError(res.error || tc("actionFailed"));
      }
    } catch {
      setError(tt("failedToReadFile"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={<Button variant="outline" />}
      >
        <Upload className="mr-2 h-4 w-4" />
        {tt("importBackup")}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tt("importBackupTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {tt("importBackupDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="py-4">
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            aria-label={tt("backupFileLabel")}
            onChange={handleFileChange}
            className="text-sm"
          />
          {preview && (
            <div className="mt-3 rounded-md border p-3 text-sm">
              <p><strong>{tt("importBackupTournament")}</strong> {preview.name}</p>
              <p><strong>{tt("importBackupPlayers")}</strong> {preview.players}</p>
            </div>
          )}
          {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={handleImport} disabled={!file || loading}>
            {loading ? tt("importing") : tc("import")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
