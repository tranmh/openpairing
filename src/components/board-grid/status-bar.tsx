import { useTranslations } from "next-intl";

export type StatusKind = "SETUP" | "IN_PROGRESS" | "COMPLETED";

interface StatusBarProps {
  status: StatusKind;
  /** Played right now (`src/lib/public/live-status.ts`): "Live now" with a pulsing mark instead of "Running". */
  live?: boolean;
}

/**
 * Status badge; only a live tournament gets the animated mark.
 * Matches the design's `bg-status-bar` modifier (laufend / vorbereitung /
 * abgeschlossen), but renders the localized label so the chrome works in
 * both DE and EN.
 */
export function StatusBar({ status, live = false }: StatusBarProps) {
  const t = useTranslations("tournament");
  const tLanding = useTranslations("landing");
  const cls =
    status === "IN_PROGRESS"
      ? "in-progress"
      : status === "SETUP"
      ? "setup"
      : "completed";
  const label =
    status === "IN_PROGRESS"
      ? live
        ? tLanding("liveNow")
        : t("statusInProgress")
      : status === "SETUP"
      ? t("statusSetup")
      : t("statusCompleted");
  return (
    <span className={`bg-status-bar ${cls}${live ? " live" : ""}`}>
      <span className="sq" />
      {label}
    </span>
  );
}
