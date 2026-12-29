"use client";

import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/**
 * Single-file JSON export button for the public directory pages (club
 * directory, player lookup). Unlike the tournament `PublicExportMenu` (a
 * dropdown over several section files), each directory has exactly one export,
 * so this is a plain download link styled as a ghost button.
 *
 * Disabled state renders a non-interactive button — used when there is nothing
 * to export yet (e.g. the player lookup before a search term is entered).
 */
export function PublicJsonExportButton({
  href,
  label,
  disabled = false,
}: {
  href: string;
  label?: string;
  disabled?: boolean;
}) {
  const t = useTranslations("publicExport");
  const text = label ?? t("export");

  if (disabled) {
    return (
      <Button variant="ghost" size="sm" disabled className="print:hidden gap-1.5">
        <Download className="h-4 w-4" aria-hidden="true" />
        {text}
      </Button>
    );
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      // Rendered as an <a download> link, not a native <button> — tell Base UI
      // so it keeps anchor semantics instead of warning about lost button a11y.
      nativeButton={false}
      className="print:hidden gap-1.5"
      render={<a href={href} download data-testid="export-json" />}
    >
      <Download className="h-4 w-4" aria-hidden="true" />
      {text}
    </Button>
  );
}
