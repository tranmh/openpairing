"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { ALargeSmall, Contrast } from "lucide-react";
import { cn } from "@/lib/utils";
import { isOn, onReadingChange, READING_KEYS, setReading, type ReadingKey } from "@/lib/reading";

const ICON = { text: ALargeSmall, contrast: Contrast } as const;

/** Large text and high contrast, each on its own switch. `compact`: icons only (the top bar). */
export function ReadingSwitches({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex flex-wrap items-center", compact ? "gap-1" : "gap-2", className)}>
      {READING_KEYS.map((key) => <Switch key={key} name={key} compact={compact} />)}
    </span>
  );
}

function Switch({ name, compact }: { name: ReadingKey; compact: boolean }) {
  const t = useTranslations("reading");
  const on = useSyncExternalStore(onReadingChange, () => isOn(name), () => false);
  const Icon = ICON[name];
  return (
    <button type="button" className={cn("reading-switch", compact && "compact")} aria-pressed={on} aria-label={compact ? t(name) : undefined} title={compact ? t(name) : undefined} onClick={() => setReading(name, !on)} data-testid={`reading-${name}`}>
      <Icon aria-hidden className="size-5" />
      {!compact && t(name)}
      {!compact && <span aria-hidden="true">{on ? "✓" : ""}</span>}
    </button>
  );
}
