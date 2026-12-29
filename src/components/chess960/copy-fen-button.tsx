"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CopyFenButton({ fen }: { fen: string }) {
  const t = useTranslations("chess960");
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-6 w-6 shrink-0 print:hidden"
      aria-label={t("copyFen")}
      title={t("copyFen")}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(fen);
          toast.success(t("fenCopied"));
        } catch {
          toast.error(t("fenCopyFailed"));
        }
      }}
    >
      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
    </Button>
  );
}
