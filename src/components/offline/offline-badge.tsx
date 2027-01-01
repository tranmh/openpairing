import { useTranslations } from "next-intl";
import { isOfflineProfile } from "@/lib/offline/profile";

/**
 * "Offline" in the dashboard header (docs/plans/offline-single-binary.md,
 * Phase 1 "UI"): decided on the server from the process's profile, so it is
 * in the first HTML (no flash) and absent from every hosted page. A plain
 * server component (no state, no client code); renders nothing outside the
 * offline profile.
 *
 * Zero width in the header row, so the inline-nav thresholds measured for
 * the hosted header (`nav/inline-nav.ts`) hold unchanged: the anchor is a
 * zero-width flex item whose negative margin cancels the row's gap (22 px,
 * 10 px up to 640 px — `.bg-top` in globals.css), placed right after the
 * logo; the label hangs from it into the header's bottom padding, right-
 * aligned under the logo. (Rendered in flow, a localized label such as the
 * Greek one wrapped the row at 375 px; e2e `no-horizontal-overflow.spec.ts`.)
 *
 * White on the header's dark background (`.bg-top`), far above the AA 4.5:1
 * the text needs. The hint is the accessible description and the tooltip.
 */
export function OfflineBadge() {
  const t = useTranslations("offlineProfile");
  if (!isOfflineProfile()) return null;
  return (
    <span className="relative w-0 shrink-0 self-stretch -ml-[22px] max-[641px]:-ml-[10px]" data-offline-badge="">
      <span
        className="absolute right-0 top-full -mt-px whitespace-nowrap rounded-sm border border-white/70 px-1 text-[0.5625rem] font-semibold uppercase leading-[9px] tracking-wide text-white"
        title={t("badgeHint")}
      >
        {t("badge")}
        <span className="sr-only">: {t("badgeHint")}</span>
      </span>
    </span>
  );
}
