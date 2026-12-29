"use client";

import { useTranslations } from "next-intl";
import { Copy } from "lucide-react";
import { toast } from "sonner";

export async function copyToClipboard(
  text: string,
  messages: { copied: string; copyFailed: string },
): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(messages.copied);
  } catch {
    toast.error(messages.copyFailed);
  }
}

/**
 * Monospace block with a copy button. Always LTR — tokens, commands and JSON
 * must not be mirrored in RTL locales. Shared by the account API-token UI and
 * the public help page; button text and toasts come from the `copyable`
 * namespace.
 *
 * Accessible name of the button: `copyLabel` when given (e.g. "Copy token"),
 * else "Copy: {snippetTitle}" when a title is given, else plain "Copy". The
 * visible "Copy" text is part of every generated name (label-in-name).
 */
export function CopyableCode({
  value,
  copyLabel,
  snippetTitle,
  testId,
  multiline = false,
  stacked = false,
}: {
  value: string;
  copyLabel?: string;
  /** What the snippet is, used to give each copy button a distinct accessible name. */
  snippetTitle?: string;
  testId?: string;
  /** Keep line breaks; long lines scroll horizontally inside the block. */
  multiline?: boolean;
  /**
   * Copy button on its own row above the block, which then gets the full
   * width; line breaks are kept and long lines wrap (no inner scrolling), so
   * the whole snippet is readable in narrow cards. The clipboard always gets
   * the original `value`, never the visual wrapping.
   */
  stacked?: boolean;
}) {
  const t = useTranslations("copyable");
  const label =
    copyLabel ?? (snippetTitle ? t("copyNamed", { title: snippetTitle }) : t("copy"));
  const button = (
    <button
      type="button"
      className="bg-btn ghost sm"
      aria-label={label}
      title={label}
      onClick={() => copyToClipboard(value, { copied: t("copied"), copyFailed: t("copyFailed") })}
    >
      <Copy className="size-3.5" aria-hidden="true" />
      <span>{t("copy")}</span>
    </button>
  );
  const pre = (
    <pre
      data-testid={testId}
      tabIndex={0}
      style={{
        flex: 1,
        minWidth: 0,
        margin: 0,
        fontFamily: "var(--bg-mono)",
        fontSize: 12,
        background: "var(--bg-bg2)",
        color: "var(--bg-ink)",
        padding: "8px 12px",
        userSelect: "all",
        whiteSpace: stacked ? "pre-wrap" : multiline ? "pre" : "pre-wrap",
        wordBreak: stacked ? "normal" : multiline ? "normal" : "break-all",
        overflowWrap: stacked ? "anywhere" : undefined,
        overflowX: "auto",
      }}
    >
      {value}
    </pre>
  );
  if (stacked) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }} dir="ltr">
        <div style={{ display: "flex", justifyContent: "flex-end" }}>{button}</div>
        {pre}
      </div>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 8, minWidth: 0 }} dir="ltr">
      {pre}
      {button}
    </div>
  );
}
