import { useTranslations } from "next-intl";

export type StatusKind = "SETUP" | "IN_PROGRESS" | "COMPLETED";

interface StatusBarProps {
  status: StatusKind;
}

/**
 * Status badge with animated dot for live tournaments.
 * Matches the design's `bg-status-bar` modifier (laufend / vorbereitung /
 * abgeschlossen), but renders the localized label so the chrome works in
 * both DE and EN.
 */
export function StatusBar({ status }: StatusBarProps) {
  const t = useTranslations("tournament");
  const cls =
    status === "IN_PROGRESS"
      ? "in-progress"
      : status === "SETUP"
      ? "setup"
      : "completed";
  const label =
    status === "IN_PROGRESS"
      ? t("statusInProgress")
      : status === "SETUP"
      ? t("statusSetup")
      : t("statusCompleted");
  return (
    <span className={`bg-status-bar ${cls}`}>
      <span className="sq" />
      {label}
    </span>
  );
}
