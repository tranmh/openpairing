"use client";

import { Tooltip } from "@base-ui/react/tooltip";
import { CircleHelp } from "lucide-react";
import { cn } from "@/lib/utils";

interface HelpHintProps {
  /** The help text shown in the tooltip. */
  text: string;
  /**
   * Accessible label for the trigger button. Defaults to the help text so
   * screen-reader users hear the explanation when they reach the icon.
   */
  label?: string;
  /** Extra classes for the trigger button. */
  className?: string;
  /** Which side the tooltip prefers. */
  side?: "top" | "right" | "bottom" | "left";
}

/**
 * Inline help affordance — a small "?" icon that reveals a short explanation
 * on hover, keyboard focus and touch. Used throughout the arbiter screens so
 * every non-obvious control can describe itself without cluttering the layout.
 *
 * Built on the project-standard Base UI Tooltip (accessible on hover + focus)
 * with a native `title` fallback so the text is still reachable without JS.
 */
export function HelpHint({ text, label, className, side = "top" }: HelpHintProps) {
  return (
    <Tooltip.Provider delay={150}>
      <Tooltip.Root>
        <Tooltip.Trigger
          render={<button type="button" />}
          aria-label={label ?? text}
          title={text}
          className={cn(
            "-mx-1 -my-[5px] inline-flex size-6 shrink-0 items-center justify-center align-middle text-[var(--bg-muted)] hover:text-[var(--bg-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--bg-accent)] rounded-full transition-colors cursor-help",
            className,
          )}
          data-testid="help-hint"
        >
          <CircleHelp className="size-3.5" aria-hidden="true" />
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Positioner side={side} sideOffset={6}>
            <Tooltip.Popup
              className="z-50 max-w-xs rounded-md bg-[var(--bg-dark)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--bg-bg)] shadow-lg"
              style={{ fontFamily: "var(--bg-sans)" }}
            >
              {text}
            </Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
