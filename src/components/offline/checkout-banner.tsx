import { getFormatter, getTranslations } from "next-intl/server";
import { Laptop } from "lucide-react";
import { CheckoutReleaseButton } from "./checkout-release-button";

export interface CheckoutBannerProps {
  tournamentId: string;
  holderName: string | null;
  device: string | null;
  since: Date;
  lastPushAt: Date | null;
  /** The tournament's owner, an admin, or the holder: may release the checkout. */
  canRelease: boolean;
}

/**
 * The banner on every dashboard page of a tournament checked out to the
 * offline app (docs/plans/offline-single-binary.md, Phase 3a), rendered by
 * the tournament layout like the test-copy banner: who runs it, on which
 * device, since when, the last push; "Release" for the owner / an admin.
 * Info colours with a text label, never colour alone.
 */
export async function CheckoutBanner(props: CheckoutBannerProps) {
  const t = await getTranslations("offlineSync");
  const format = await getFormatter();
  const when = (d: Date) => format.dateTime(d, { dateStyle: "medium", timeStyle: "short" });
  return (
    <div
      role="note"
      aria-label={t("banner.label")}
      data-testid="checkout-banner"
      className="print:hidden"
      style={{
        background: "var(--bg-info, #1e3a8a)",
        color: "var(--bg-inv, #fff)",
        padding: "10px 16px",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "6px 12px",
        fontSize: "0.8125rem",
        lineHeight: 1.4,
      }}
    >
      <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, letterSpacing: "0.04em" }}>
        <Laptop aria-hidden="true" size={16} />
        {t("banner.title")}
      </strong>
      <span style={{ flex: "1 1 280px", minWidth: 0, overflowWrap: "anywhere" }}>
        {t("banner.text", {
          holder: props.holderName ?? t("banner.unknownHolder"),
          device: props.device ?? "?",
          since: when(props.since),
        })}{" "}
        {props.lastPushAt ? t("banner.lastPush", { at: when(props.lastPushAt) }) : t("banner.noPushYet")}
      </span>
      {props.canRelease ? <CheckoutReleaseButton tournamentId={props.tournamentId} /> : null}
    </div>
  );
}
