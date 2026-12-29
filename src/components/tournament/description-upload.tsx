"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Upload } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

interface DescriptionUploadProps {
  tournamentId: string;
  hasContent: boolean;
  onUploaded: (html: string) => void;
}

const ACCEPT = ".docx,.odt,.pdf,.rtf";

export function DescriptionUpload({
  tournamentId,
  hasContent,
  onUploaded,
}: DescriptionUploadProps) {
  const t = useTranslations("tournament.description");
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (hasContent && !window.confirm(t("replaceConfirm"))) return;

    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      // Body read on both paths before the ok check (was `.catch(() => ({}))`).
      const res = await apiFetch(
        `/api/tournaments/${tournamentId}/description/upload`,
        { method: "POST", rawBody: fd, parse: "lenient", errorBody: "lenient" },
      );
      const data = res.ok ? res.data : res.body;
      if (!res.ok) {
        const code = (data as { code?: string }).code ?? "";
        const messageMap: Record<string, string> = {
          UNSUPPORTED_FORMAT: t("errors.unsupported"),
          FILE_TOO_LARGE: t("errors.tooLarge"),
          OUTPUT_TOO_LARGE: t("errors.outputTooLarge"),
          CONVERSION_FAILED: t("errors.conversion"),
        };
        toast.error(messageMap[code] ?? t("errors.conversion"));
        return;
      }
      const html = (data as { html?: string }).html ?? "";
      onUploaded(html);
      toast.success(t("uploaded"));
    } catch {
      toast.error(t("errors.conversion"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={handleFile}
        data-testid="description-file-input"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => fileRef.current?.click()}
        data-testid="description-upload-button"
      >
        <Upload className="mr-2 h-4 w-4" />
        {busy ? t("uploading") : t("uploadButton")}
      </Button>
      <p className="text-xs text-muted-foreground">{t("uploadHelp")}</p>
    </div>
  );
}
