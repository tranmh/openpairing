"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { apiFetch } from "@/lib/client/api-fetch";

/**
 * Import a tournament from a portal64godwz SWI-XML file. Mirrors
 * `trf-import-dialog.tsx` field-for-field (same options, same flow) — the
 * only differences are the endpoint and accepted file extensions.
 */
export function SwiImportDialog() {
  const t = useTranslations("swiImport");
  const tc = useTranslations("common");
  const router = useRouter();

  const [file, setFile] = useState<File | null>(null);
  const [typeOverride, setTypeOverride] = useState<"" | "SWISS" | "ROUND_ROBIN">("");
  const [ratedFide, setRatedFide] = useState(false);
  const [ratedNational, setRatedNational] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setFile(null);
    setTypeOverride("");
    setRatedFide(false);
    setRatedNational(false);
    setError(null);
    setLoading(false);
  }

  async function handleImport() {
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("ratedFide", ratedFide ? "true" : "false");
      fd.set("ratedNational", ratedNational ? "true" : "false");
      if (typeOverride) fd.set("typeOverride", typeOverride);

      const res = await apiFetch<{ id: string; warnings?: unknown }>("/api/tournaments/swi-import", {
        method: "POST",
        rawBody: fd,
        errorBody: "lenient",
      });
      if (res.ok) {
        const body = res.data;
        const warningCount = Array.isArray(body.warnings) ? body.warnings.length : 0;
        toast.success(t("imported"), {
          description: warningCount > 0 ? t("warningsCount", { count: warningCount }) : undefined,
        });
        router.push(`/tournaments/${body.id}`);
        router.refresh();
      } else {
        setError(res.error ?? tc("actionFailed"));
      }
    } catch {
      setError(t("failedRead"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AlertDialog onOpenChange={(open) => !open && reset()}>
      <AlertDialogTrigger render={<Button variant="outline" />}>
        <Upload className="mr-2 h-4 w-4" />
        {t("button")}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("description")}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4 py-4">
          <input
            type="file"
            accept=".swi,.xml"
            aria-label={t("fileLabel")}
            onChange={(e) => {
              setError(null);
              setFile(e.target.files?.[0] ?? null);
            }}
            className="text-sm"
          />

          {file && (
            <>
              <div className="space-y-2">
                <Label htmlFor="swi-type-override">{t("typeOverride")}</Label>
                <Select
                  value={typeOverride || "SWISS"}
                  onValueChange={(v) => setTypeOverride(v as "SWISS" | "ROUND_ROBIN")}
                >
                  <SelectTrigger id="swi-type-override">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SWISS">{t("typeSwiss")}</SelectItem>
                    <SelectItem value="ROUND_ROBIN">{t("typeRoundRobin")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="swi-rated-fide"
                  checked={ratedFide}
                  onCheckedChange={(c) => setRatedFide(c === true)}
                />
                <Label htmlFor="swi-rated-fide">{t("ratedFide")}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="swi-rated-national"
                  checked={ratedNational}
                  onCheckedChange={(c) => setRatedNational(c === true)}
                />
                <Label htmlFor="swi-rated-national">{t("ratedNational")}</Label>
              </div>
            </>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={handleImport} disabled={!file || loading}>
            {loading ? t("importing") : tc("import")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
