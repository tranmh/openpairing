"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { Rival } from "@/lib/public/rivals";

interface RivalsSectionProps {
  clubMates: Rival[];
  cohortRivals: Rival[];
  /** Birth year the "Rivalen (Jahrgang X)" subsection heading interpolates —
   *  only needed when cohortRivals is non-empty. */
  cohortBirthYear?: number | null;
}

/**
 * "Rivals" section for the public player profile: two compact rival lists
 * (club-mates, birth-year cohort) that each link deeper into the site,
 * creating an internal click-through loop. Presentational only — the caller
 * loads the data via `loadRivals()` and passes it in. Renders nothing when
 * both lists are empty; each subsection hides individually when its list is
 * empty.
 */
export function RivalsSection({ clubMates, cohortRivals, cohortBirthYear }: RivalsSectionProps) {
  const t = useTranslations("playerProfile.rivals");

  if (clubMates.length === 0 && cohortRivals.length === 0) return null;

  return (
    <section style={{ padding: "0 32px 32px" }}>
      <h2 className="bg-h2" style={{ marginBottom: 14 }}>
        {t("sectionTitle")}
      </h2>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
          gap: 24,
        }}
      >
        {clubMates.length > 0 && (
          <RivalList title={t("clubMatesTitle")} rivals={clubMates} deltaHint={t("deltaVsYou")} />
        )}
        {cohortRivals.length > 0 && (
          <RivalList
            title={t("cohortRivalsTitle", { year: cohortBirthYear ?? "" })}
            rivals={cohortRivals}
            deltaHint={t("deltaVsYou")}
          />
        )}
      </div>
    </section>
  );
}

function RivalList({
  title,
  rivals,
  deltaHint,
}: {
  title: string;
  rivals: Rival[];
  deltaHint: string;
}) {
  return (
    <div className="bg-form-card" style={{ margin: 0, minWidth: 0 }}>
      <h3 className="bg-h3" style={{ marginBottom: 10 }}>
        {title}
      </h3>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {rivals.map((rival) => (
          <li key={rival.href} className="bg-stat-row">
            <Link
              href={rival.href}
              style={{ color: "inherit", textDecoration: "none", borderBottom: "1px dotted var(--bg-rule2)" }}
            >
              {rival.name}
            </Link>
            <span
              className="mono"
              style={{ fontFamily: "var(--bg-mono)", fontSize: "0.75rem", display: "flex", gap: 8, alignItems: "center" }}
            >
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{rival.rating}</span>
              <span
                title={deltaHint}
                style={{
                  color: rival.delta > 0 ? "var(--bg-accent)" : rival.delta < 0 ? "var(--bg-muted)" : "inherit",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {rival.delta > 0 ? `+${rival.delta}` : rival.delta}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
