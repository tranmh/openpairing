"use client";

import { useTranslations } from "next-intl";
import type { FieldErrors } from "react-hook-form";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import type { WizardIssue } from "@/lib/wizard/stage-plan";

/** What contradicts itself: first what must change, then what is probably not meant. */
export function WizardIssues({ issues }: { issues: readonly WizardIssue[] }) {
  const t = useTranslations("wizard");
  if (issues.length === 0) return null;
  return (
    <ul className="bg-panel warn" role="status" data-testid="wizard-issues" style={{ padding: "10px 14px 10px 30px", margin: "16px 0 0", fontSize: "0.875rem", listStyle: "disc" }}>
      {[...issues].sort((a, b) => Number(b.blocking) - Number(a.blocking)).map((issue) => (
        <li key={`${issue.key}-${JSON.stringify(issue.params ?? {})}`} style={issue.blocking ? { color: "var(--bg-err)" } : undefined}>
          {t(`issue.${issue.key}`, issue.params)}
        </li>
      ))}
    </ul>
  );
}

const FIELD_TEXT: Partial<Record<keyof TournamentFormValues, string>> = {
  name: "name",
  dateTo: "dateTo",
  rounds: "rounds",
  boardCount: "boardCount",
  federation: "federation",
  registrationDeadline: "registrationDeadline",
  registrationMaxPlayers: "registrationMaxPlayers",
  pointsForBye: "points",
  pointsForRequestedBye: "points",
};

/** The schema's messages are English and technical: each field says in the reader's language what to enter. */
export function useFieldErrors(errors: FieldErrors<TournamentFormValues>): FieldErrors<TournamentFormValues> {
  const t = useTranslations("wizard");
  return Object.fromEntries(
    Object.entries(errors).map(([field, error]) => [field, { ...error, message: t(`error.${FIELD_TEXT[field as keyof TournamentFormValues] ?? "other"}`) }]),
  ) as FieldErrors<TournamentFormValues>;
}
