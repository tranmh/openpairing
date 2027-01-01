import { useTranslations } from "next-intl";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StepperStep {
  /** Stable key for the step. */
  key: string;
  /** Short visible label. */
  label: string;
}

interface StepperProps {
  steps: StepperStep[];
  /** Zero-based index of the active step. */
  current: number;
  /**
   * Optional handler for jumping to an already-visited step. Only steps with
   * index < current (completed) are clickable; future steps stay disabled so
   * the arbiter can't skip required input.
   */
  onStepClick?: (index: number) => void;
  className?: string;
}

/**
 * Horizontal, numbered progress indicator for multi-step flows (e.g. the
 * create-tournament wizard). Presentational + a single optional callback —
 * the parent owns step state and validation gating.
 *
 * Accessibility: rendered as an ordered list; the active step carries
 * `aria-current="step"`; completed steps show a check and remain keyboard
 * reachable when `onStepClick` is provided.
 */
export function Stepper({ steps, current, onStepClick, className }: StepperProps) {
  const t = useTranslations("a11y");
  return (
    <ol
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-2 print:hidden",
        className,
      )}
      aria-label={t("progress")}
    >
      {steps.map((step, i) => {
        const isComplete = i < current;
        const isActive = i === current;
        const isClickable = isComplete && !!onStepClick;
        const indicator = (
          <span
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-full border text-[0.75rem] font-semibold transition-colors",
              isActive
                ? "border-[var(--bg-accent)] bg-[var(--bg-accent)] text-white"
                : isComplete
                  ? "border-[var(--bg-accent)] text-[var(--bg-accent)]"
                  : "border-[var(--bg-rule)] text-[var(--bg-muted)]",
            )}
            aria-hidden="true"
          >
            {isComplete ? <Check className="size-3.5" /> : i + 1}
          </span>
        );
        const label = (
          <span
            className={cn(
              "text-[0.8125rem] whitespace-nowrap",
              isActive
                ? "font-semibold text-[var(--bg-ink)]"
                : "text-[var(--bg-muted)]",
            )}
          >
            {step.label}
          </span>
        );
        return (
          <li key={step.key} className="flex items-center gap-2">
            {isClickable ? (
              <button
                type="button"
                onClick={() => onStepClick(i)}
                aria-current={isActive ? "step" : undefined}
                className="flex items-center gap-1.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--bg-accent)]"
              >
                {indicator}
                {label}
              </button>
            ) : (
              <span
                className="flex items-center gap-1.5"
                aria-current={isActive ? "step" : undefined}
              >
                {indicator}
                {label}
              </span>
            )}
            {i < steps.length - 1 && (
              <span
                className="h-px w-4 bg-[var(--bg-rule)] sm:w-8"
                aria-hidden="true"
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
