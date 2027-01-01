"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { Trophy } from "lucide-react";

interface Prize {
  place: number;
  amount: number;
}

interface Props {
  prizes: Prize[];
  /** Category prizes (D6.3): 1st, 2nd, … prize of each category. */
  categoryPrizes?: { name: string; amounts: number[] }[];
  currency: string;
  earnedPlace?: number | null;
}

export function PortalPrizes({ prizes, categoryPrizes = [], currency, earnedPlace }: Props) {
  const t = useTranslations("portal.prizes");
  const format = useFormat();
  if (!prizes.length && !categoryPrizes.length) return null;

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
        <Trophy className="h-5 w-5" aria-hidden="true" />
        {t("title")}
      </h2>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: "0.8125rem" }}>
        {prizes.map((p, idx) => {
          const isEarned = earnedPlace === p.place;
          return (
            <li
              key={p.place}
              className="bg-stat-row"
              style={{
                paddingTop: 8,
                paddingBottom: 8,
                borderBottom:
                  idx < prizes.length - 1
                    ? "1px dotted var(--bg-rule)"
                    : "none",
                color: isEarned ? "var(--bg-accent)" : undefined,
                fontWeight: isEarned ? 600 : undefined,
              }}
            >
              <span className="k">
                {t("place")} {p.place}
                {isEarned && ` ★ ${t("yours")}`}
              </span>
              <span className="v mono">
                {format.number(p.amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}
              </span>
            </li>
          );
        })}
        {categoryPrizes.flatMap((category) =>
          category.amounts.map((amount, k) => (
            <li
              key={`${category.name}-${k}`}
              className="bg-stat-row"
              style={{ paddingTop: 8, paddingBottom: 8, borderTop: "1px dotted var(--bg-rule)" }}
            >
              <span className="k">{t("categoryPlace", { category: category.name, place: k + 1 })}</span>
              <span className="v mono">
                {format.number(amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}
              </span>
            </li>
          )),
        )}
      </ul>
    </div>
  );
}
