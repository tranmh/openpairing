"use client";

import { useTranslations } from "next-intl";
import { localeFormat } from "@/lib/locale-format";
import { CalendarDays } from "lucide-react";

interface ScheduleEntry {
  roundNumber: number;
  dateTime: string;
  status?: string;
}

interface Props {
  schedule: ScheduleEntry[];
  locale: string;
}

export function PortalSchedule({ schedule, locale }: Props) {
  const t = useTranslations("portal.schedule");
  const format = localeFormat(locale);

  if (!schedule.length) return null;

  return (
    <div className="bg-form-card">
      <h2
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          marginBottom: 12,
        }}
      >
        <CalendarDays className="h-5 w-5" aria-hidden="true" />
        {t("title")}
      </h2>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: "0.8125rem" }}>
        {schedule.map((s, idx) => {
          const d = new Date(s.dateTime);
          return (
            <li
              key={s.roundNumber}
              className="bg-stat-row"
              style={{
                paddingTop: 8,
                paddingBottom: 8,
                borderBottom:
                  idx < schedule.length - 1
                    ? "1px dotted var(--bg-rule)"
                    : "none",
              }}
            >
              <span className="k">
                {t("round")} {s.roundNumber}
              </span>
              <span className="v mono">
                {format.dateTime(d)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
