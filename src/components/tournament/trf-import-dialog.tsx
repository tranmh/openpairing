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

export function TrfImportDialog() {
  const tt = useTranslations("tournament");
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

      const res = await apiFetch<{ id: string; warnings?: unknown }>("/api/tournaments/trf-import", {
        method: "POST",
        rawBody: fd,
        errorBody: "lenient",
      });
      if (res.ok) {
        const body = res.data;
        const warningCount = Array.isArray(body.warnings) ? body.warnings.length : 0;
        toast.success(tt("trfImport.imported"), {
          description:
            warningCount > 0 ? tt("trfImport.warningsCount", { count: warningCount }) : undefined,
        });
        router.push(`/tournaments/${body.id}`);
        router.refresh();
      } else {
        setError(res.error ?? tc("actionFailed"));
      }
    } catch {
      setError(tt("trfImport.failedRead"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AlertDialog onOpenChange={(open) => !open && reset()}>
      <AlertDialogTrigger render={<Button variant="outline" />}>
        <Upload className="mr-2 h-4 w-4" />
        {tt("trfImport.button")}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tt("trfImport.title")}</AlertDialogTitle>
          <AlertDialogDescription>{tt("trfImport.description")}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4 py-4">
          <input
            type="file"
            accept=".trf,.txt,.input"
            aria-label={tt("trfImport.fileLabel")}
            onChange={(e) => {
              setError(null);
              setFile(e.target.files?.[0] ?? null);
            }}
            className="text-sm"
          />

          {file && (
            <>
              <div className="space-y-2">
                <Label htmlFor="trf-type-override">{tt("trfImport.typeOverride")}</Label>
                <Select
                  value={typeOverride || "SWISS"}
                  onValueChange={(v) => setTypeOverride(v as "SWISS" | "ROUND_ROBIN")}
                >
                  <SelectTrigger id="trf-type-override">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SWISS">{tt("trfImport.typeSwiss")}</SelectItem>
                    <SelectItem value="ROUND_ROBIN">{tt("trfImport.typeRoundRobin")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="trf-rated-fide"
                  checked={ratedFide}
                  onCheckedChange={(c) => setRatedFide(c === true)}
                />
                <Label htmlFor="trf-rated-fide">{tt("trfImport.ratedFide")}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="trf-rated-national"
                  checked={ratedNational}
                  onCheckedChange={(c) => setRatedNational(c === true)}
                />
                <Label htmlFor="trf-rated-national">{tt("trfImport.ratedNational")}</Label>
              </div>
            </>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={handleImport} disabled={!file || loading}>
            {loading ? tt("trfImport.importing") : tc("import")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
