"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { StageTabItem } from "@/lib/stages/stage-tabs-model";

/**
 * Per-stage tab strip for the read surfaces — public pairings / standings /
 * crosstable and the arbiter's pairings page (docs/plans/multi-stage-pipeline.md
 * §Public/kiosk, §Round labels).
 *
 * Three properties make it safe to drop onto pages that classic tournaments also
 * render:
 *
 * 1. **It returns `null` for fewer than two tabs.** A single-stage tournament
 *    therefore contributes ZERO markup — the same mechanical guarantee
 *    `StageStepper` gives on the arbiter surface. The caller does not have to
 *    remember a `multiStage &&` guard (though the public pages have one anyway, so
 *    they never even build the item list).
 * 2. **It is link-based, not state-based.** `src/components/ui/tabs.tsx` is a
 *    client Base-UI component with internal state and no URL integration; a stage
 *    tab must be deep-linkable (`?stage=<id>`) and must work in a server component
 *    that has already fetched exactly that stage's data. So this follows the
 *    repo's existing *link* tab conventions instead: the `.bg-chip` strip the
 *    public category selector uses, and the Tailwind pill the dashboard's round
 *    selector uses.
 * 3. **`aria-current="page"` on exactly one item**, like every other link tab strip
 *    in the repo (`public-tournament-chrome.tsx`, `CategorySelector`,
 *    `archive/[year]`).
 *
 * The "Endstand" tab is just another item with `key: "final"`; the caller decides
 * whether to offer it (only when the terminal stage is COMPLETED, i.e. when
 * `FinalRanking.status === "FINAL"`).
 */

/**
 * The tab *model* (item shape, `buildStageTabs`, the href builders) lives in
 * `src/lib/stages/stage-tabs-model.ts` — a module with NO `"use client"`
 * directive — because four Server Components call `buildStageTabs()` directly
 * and a client module's exports cannot be invoked from the server. They are
 * re-exported here so client-side importers keep a single import site.
 */
export {
  buildStageTabs,
  stageTabHref,
  categoryChipHref,
  withQuery,
} from "@/lib/stages/stage-tabs-model";
export type { StageTabItem, StageTabSource } from "@/lib/stages/stage-tabs-model";

export interface StageTabsProps {
  items: StageTabItem[];
  activeKey: string | null;
  /**
   * `"chip"` — the public Board-Grid `.bg-chip` strip (globals.css).
   * `"pill"` — the dashboard's Tailwind pill, matching the round selector on
   * `/tournaments/[id]/standings`.
   */
  variant?: "chip" | "pill";
  "data-testid"?: string;
}

const PILL_BASE =
  "inline-flex items-center justify-center rounded-md px-3 py-1.5 text-sm font-medium transition-colors";
const PILL_ON = "bg-primary text-primary-foreground";
const PILL_OFF = "border bg-background hover:bg-accent";

export function StageTabs({
  items,
  activeKey,
  variant = "chip",
  "data-testid": testId = "stage-tabs",
}: StageTabsProps) {
  const t = useTranslations("stages");
  if (items.length < 2) return null;

  return (
    <nav
      aria-label={t("tabs.navLabel")}
      className="print:hidden"
      data-testid={testId}
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 6,
        marginBottom: 16,
        overflowX: "auto",
      }}
    >
      {items.map((item) => {
        const on = item.key === activeKey;
        return (
          <Link
            key={item.key}
            href={item.href}
            data-testid="stage-tab"
            data-stage-key={item.key}
            aria-current={on ? "page" : undefined}
            className={
              variant === "pill"
                ? `${PILL_BASE} ${on ? PILL_ON : PILL_OFF}`
                : `bg-chip ${on ? "on" : ""}`
            }
          >
            {item.label}
            {item.isPlayoff && (
              <span className="n" style={{ marginLeft: 6 }}>
                {t("stepper.playoffBadge")}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
