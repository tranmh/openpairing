import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

interface SectionHelpProps {
  /** Short explanation of what this tab / section is for. */
  text: string;
  className?: string;
}

/**
 * A quiet one-line intro shown under a tab heading so an arbiter can tell at a
 * glance what the section does. Presentational only (no hooks) so it works in
 * both server and client components. Pair with <HelpHint> for control-level
 * help on individual buttons and fields.
 */
export function SectionHelp({ text, className }: SectionHelpProps) {
  return (
    <p
      className={cn(
        "mt-1 mb-3 flex items-start gap-1.5 text-[0.8125rem] leading-relaxed text-[var(--bg-muted)] max-w-prose print:hidden",
        className,
      )}
      data-testid="section-help"
    >
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}
