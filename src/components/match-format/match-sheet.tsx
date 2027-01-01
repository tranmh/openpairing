"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

/** The print-out of a 1-against-1 match: one sheet with the score and every game. */
export function MatchSheet({ tournamentName, children }: { tournamentName: string; children: ReactNode }) {
  const t = useTranslations("print");
  return (
    <div className="flex-1 pb-8 print:p-0" style={{ background: "var(--bg-rule)" }}>
      <style>{"@page { size: A4 landscape; margin: 12mm; }"}</style>
      <div className="sticky top-0 z-10 mb-6 border-b p-3 print:hidden" style={{ background: "var(--bg-surface)" }} data-testid="print-toolbar">
        <button type="button" className="bg-btn" onClick={() => window.print()} data-testid="print-now">
          {t("printShortLabel")}
        </button>
      </div>
      <section className="match-sheet" data-testid="match-sheet">
        <h1>{tournamentName}</h1>
        {children}
      </section>
    </div>
  );
}
