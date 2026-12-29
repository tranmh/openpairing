"use client";

import { useTranslations } from "next-intl";
import { TournamentCard } from "./tournament-card";
import { PaginationControls } from "@/components/ui/pagination-controls";
import type { PublicTournament } from "@/lib/landing/types";

interface LandingGridProps {
  items: PublicTournament[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  loading?: boolean;
}

export function LandingGrid({ items, total, page, pageSize, onPageChange, loading }: LandingGridProps) {
  const t = useTranslations("landing");

  if (!loading && items.length === 0) {
    return (
      <div className="bg-empty">
        <h3>{t("noResults")}</h3>
        <div>{t("filterReset")}</div>
      </div>
    );
  }

  return (
    <>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
          gap: 14,
          opacity: loading ? 0.6 : 1,
          pointerEvents: loading ? "none" : "auto",
        }}
        aria-busy={loading}
      >
        {items.map((tournament) => (
          <TournamentCard key={tournament.id} tournament={tournament} />
        ))}
      </div>
      {total > pageSize && (
        <div className="mt-6 flex justify-center">
          <PaginationControls
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={onPageChange}
          />
        </div>
      )}
    </>
  );
}
