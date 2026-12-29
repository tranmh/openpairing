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
import { importSwtFile } from "./swt-import-api";
import { refusalOf, type SwtRefusal } from "./swt-overwrite-logic";
import { SwtFileHelp } from "./swt-file-help";
import { SwtRefusalPanel } from "./swt-refusal";

/** The type select's "as in the file" entry: no `typeOverride` is sent. */
const TYPE_FROM_FILE = "FILE";

/**
 * Import a tournament from a SwissChess `.SWT` file. Mirrors
 * `swi-import-dialog.tsx` (same options, same flow); the differences are the
 * endpoint, the accepted extensions, the binary file (sent as the `File`, see
 * swt-import-api.ts) and the type select, which defaults to the type the file
 * declares (a WAM group file is a round robin).
 */
export function SwtImportDialog() {
  const t = useTranslations("swtImport");
  const tc = useTranslations("common");
  const router = useRouter();

  const [file, setFile] = useState<File | null>(null);
  const [typeOverride, setTypeOverride] = useState<"" | "SWISS" | "ROUND_ROBIN">("");
  const [ratedFide, setRatedFide] = useState(false);
  const [ratedNational, setRatedNational] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A refused file, explained (what, where, the file expected, what to do). */
  const [refusal, setRefusal] = useState<SwtRefusal | null>(null);

  function reset() {
    setFile(null);
    setTypeOverride("");
    setRatedFide(false);
    setRatedNational(false);
    setError(null);
    setRefusal(null);
    setLoading(false);
  }

  async function handleImport() {
    if (!file) return;
    setLoading(true);
    setError(null);
    setRefusal(null);
    try {
      const res = await importSwtFile({ file, ratedFide, ratedNational, typeOverride });
      if (res.ok) {
        const body = res.data;
        const warningCount = Array.isArray(body.warnings) ? body.warnings.length : 0;
        toast.success(t("imported"), {
          description: warningCount > 0 ? t("warningsCount", { count: warningCount }) : undefined,
        });
        router.push(`/tournaments/${body.id}`);
        router.refresh();
      } else {
        const explained = refusalOf(res.body, res.error ?? tc("actionFailed"));
        if (explained) setRefusal(explained);
        else setError(res.error ?? tc("actionFailed"));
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
      <AlertDialogContent className="max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("description")}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4 py-4">
          <SwtFileHelp />
          <input
            type="file"
            accept=".swt,.SWT"
            aria-label={t("fileLabel")}
            onChange={(e) => {
              setError(null);
              setRefusal(null);
              setFile(e.target.files?.[0] ?? null);
            }}
            className="text-sm"
          />

          {file && (
            <>
              <div className="space-y-2">
                <Label htmlFor="swt-type-override">{t("typeOverride")}</Label>
                <Select
                  value={typeOverride || TYPE_FROM_FILE}
                  onValueChange={(v) =>
                    setTypeOverride(!v || v === TYPE_FROM_FILE ? "" : (v as "SWISS" | "ROUND_ROBIN"))
                  }
                  items={{
                    [TYPE_FROM_FILE]: t("typeFromFile"),
                    SWISS: t("typeSwiss"),
                    ROUND_ROBIN: t("typeRoundRobin"),
                  }}
                >
                  <SelectTrigger id="swt-type-override">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={TYPE_FROM_FILE}>{t("typeFromFile")}</SelectItem>
                    <SelectItem value="SWISS">{t("typeSwiss")}</SelectItem>
                    <SelectItem value="ROUND_ROBIN">{t("typeRoundRobin")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="swt-rated-fide"
                  checked={ratedFide}
                  onCheckedChange={(c) => setRatedFide(c === true)}
                />
                <Label htmlFor="swt-rated-fide">{t("ratedFide")}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="swt-rated-national"
                  checked={ratedNational}
                  onCheckedChange={(c) => setRatedNational(c === true)}
                />
                <Label htmlFor="swt-rated-national">{t("ratedNational")}</Label>
              </div>
            </>
          )}

          {refusal && <SwtRefusalPanel refusal={refusal} />}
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
