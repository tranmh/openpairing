"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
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

export function ImportUrlDialog() {
  const tt = useTranslations("tournament");
  const tc = useTranslations("common");
  const router = useRouter();

  const [url, setUrl] = useState("");
  const [typeOverride, setTypeOverride] = useState<"" | "SWISS" | "ROUND_ROBIN">("");
  const [ratedFide, setRatedFide] = useState(false);
  const [ratedNational, setRatedNational] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setUrl("");
    setTypeOverride("");
    setRatedFide(false);
    setRatedNational(false);
    setError(null);
    setLoading(false);
  }

  async function handleImport() {
    if (!url.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ id: string; warnings?: unknown }>("/api/tournaments/import-url", {
        method: "POST",
        body: {
          url: url.trim(),
          ratedFide,
          ratedNational,
          ...(typeOverride ? { typeOverride } : {}),
        },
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
      setError(tt("importUrl.fetchFailed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AlertDialog onOpenChange={(open) => !open && reset()}>
      <AlertDialogTrigger render={<Button variant="outline" />}>
        <Link2 className="mr-2 h-4 w-4" />
        {tt("importUrl.button")}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tt("importUrl.title")}</AlertDialogTitle>
          <AlertDialogDescription>{tt("importUrl.description")}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="import-url">{tt("importUrl.urlLabel")}</Label>
            <Input
              id="import-url"
              type="url"
              inputMode="url"
              placeholder={tt("importUrl.urlPlaceholder")}
              value={url}
              onChange={(e) => {
                setError(null);
                setUrl(e.target.value);
              }}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="import-url-type-override">{tt("trfImport.typeOverride")}</Label>
            <Select
              value={typeOverride || "SWISS"}
              onValueChange={(v) => setTypeOverride(v as "SWISS" | "ROUND_ROBIN")}
            >
              <SelectTrigger id="import-url-type-override">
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
              id="import-url-rated-fide"
              checked={ratedFide}
              onCheckedChange={(c) => setRatedFide(c === true)}
            />
            <Label htmlFor="import-url-rated-fide">{tt("trfImport.ratedFide")}</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="import-url-rated-national"
              checked={ratedNational}
              onCheckedChange={(c) => setRatedNational(c === true)}
            />
            <Label htmlFor="import-url-rated-national">{tt("trfImport.ratedNational")}</Label>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={handleImport} disabled={!url.trim() || loading}>
            {loading ? tt("importUrl.importing") : tc("import")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
