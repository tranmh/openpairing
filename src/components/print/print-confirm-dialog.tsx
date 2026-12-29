"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Copy, Check, Recycle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

export interface PrintConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  liveUrl: string;
  /** Called when the user chooses to print anyway. Defaults to window.print(). */
  onContinue?: () => void;
}

export function PrintConfirmDialog({
  open,
  onOpenChange,
  liveUrl,
  onContinue,
}: PrintConfirmDialogProps) {
  const t = useTranslations("print");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    QRCode.toDataURL(liveUrl, { margin: 1, width: 192 }).then((url) => {
      if (!cancelled) setQrDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [open, liveUrl]);

  function handleOpenChange(next: boolean) {
    if (!next) setCopied(false);
    onOpenChange(next);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(liveUrl);
      setCopied(true);
      toast.success(t("linkCopied"));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable (insecure context, focus issues).
      // Say so (not "Link copied"): the user copies it from the field by hand.
      toast.error(t("linkCopyFailed"));
    }
  }

  function handleContinue() {
    handleOpenChange(false);
    // Defer past the AlertDialog close animation (data-closed:duration-100)
    // so the body scroll-lock applied by the primitive — overflow:hidden +
    // padding-right — is restored before window.print() captures the page.
    // Without this delay the printed output renders blank with content
    // shoved off the right edge.
    const PRINT_AFTER_CLOSE_MS = 200;
    setTimeout(() => {
      if (onContinue) {
        onContinue();
      } else {
        window.print();
      }
    }, PRINT_AFTER_CLOSE_MS);
  }

  function handleCancel() {
    handleOpenChange(false);
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent
        size="default"
        className="print:hidden data-[size=default]:max-w-md data-[size=default]:sm:max-w-md"
      >
        <AlertDialogHeader>
          <AlertDialogMedia className="bg-emerald-100 text-emerald-700">
            <Recycle />
          </AlertDialogMedia>
          <AlertDialogTitle>{t("savePaper")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("savePaperDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-3">
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              {t("liveUrl")}
            </p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1 text-xs">
                {liveUrl}
              </code>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                onClick={handleCopy}
                aria-label={t("copyLink")}
              >
                {copied ? (
                  <Check className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>

          {qrDataUrl && (
            <div className="flex items-center justify-center pt-1">
              {/* QR rendered as data URL — no external request, scannable from screen. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt={t("qrCode")}
                width={160}
                height={160}
                className="rounded border bg-white p-1"
              />
            </div>
          )}
          <p className="text-center text-xs text-muted-foreground">
            {t("scanToOpen")}
          </p>
        </div>

        <AlertDialogFooter>
          <Button variant="outline" onClick={handleCancel}>
            {t("cancel")}
          </Button>
          <Button variant="default" onClick={handleContinue}>
            {t("continuePrint")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
