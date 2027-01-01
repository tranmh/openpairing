"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Globe } from "lucide-react";
import {
  type Locale,
  locales,
  localeLabels,
  localeNativeNames,
} from "@/i18n/config";
import { cn } from "@/lib/utils";

interface LanguageSwitcherProps {
  /**
   * Color context. "dark" (default) targets the dark `.bg-top` header and
   * forces white text inline — the shadcn foreground tokens render
   * near-black-on-near-black there (contrast ~1.08:1, a WCAG 2 AA serious
   * violation). "panel" targets token-based surfaces (e.g. the mobile nav
   * Sheet on `bg-background`) where the forced white was invisible; it uses
   * theme tokens instead so light and dark mode both stay readable.
   */
  tone?: "dark" | "panel";
}

// We support the chess-results.com language set (31 locales), which is
// far too many for inline buttons in the top bar. A compact native <select>
// scales cleanly, stays keyboard-accessible, and renders a usable picker on
// mobile without bespoke menu code.
export function LanguageSwitcher({ tone = "dark" }: LanguageSwitcherProps) {
  const t = useTranslations("a11y");
  const locale = useLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function switchLocale(newLocale: Locale) {
    document.cookie = `NEXT_LOCALE=${newLocale};path=/;max-age=31536000`;
    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <label className="flex items-center gap-1 text-sm" title={localeNativeNames[locale as Locale]}>
      <Globe
        aria-hidden
        className={cn("h-4 w-4", tone === "panel" && "text-muted-foreground")}
        style={tone === "dark" ? { color: "var(--bg-soft-on-dark)" } : undefined}
      />
      <span className="sr-only">{t("language")}</span>
      <select
        value={locale}
        disabled={isPending}
        onChange={(e) => switchLocale(e.target.value as Locale)}
        aria-label={t("language")}
        // Inline colors (dark tone only) so the switcher stays readable inside
        // the dark top bar (`.bg-top`). The shadcn foreground tokens render
        // near-black-on-near-black (contrast ~1.08:1, a WCAG 2 AA serious
        // violation) against it. Panel tone inherits theme tokens instead.
        className={cn(
          "rounded bg-transparent px-1 py-0.5 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
          tone === "panel" && "text-foreground"
        )}
        style={tone === "dark" ? { color: "#fff" } : undefined}
      >
        {locales.map((l) => (
          <option
            key={l}
            value={l}
            // Native option popups paint their own light background regardless
            // of the dark header, so force readable dark text there. Panel tone
            // leaves the platform default, which follows the theme.
            style={tone === "dark" ? { color: "#000" } : undefined}
          >
            {localeLabels[l]} — {localeNativeNames[l]}
          </option>
        ))}
      </select>
    </label>
  );
}
