"use client";

import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getPaginationState } from "@/lib/pagination/pagination-state";

interface PaginationControlsProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

export function PaginationControls({
  page,
  pageSize,
  total,
  onPageChange,
}: PaginationControlsProps) {
  const t = useTranslations("pagination");

  const state = getPaginationState(page, pageSize, total);

  if (state.totalPages === 0) return null;

  // Single-page results: show just the count, no Prev/Next (they'd be
  // permanently disabled and give the false impression of more pages).
  if (state.totalPages === 1) {
    return (
      <div className="text-sm text-muted-foreground">
        {t("results", { total })}
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
      <span>
        {t("pageOf", { page: state.page, totalPages: state.totalPages })}{" "}
        · {t("results", { total })}
      </span>
      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          size="sm"
          disabled={!state.canPrev}
          onClick={() => onPageChange(state.page - 1)}
          aria-label={t("previous")}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          {t("previous")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!state.canNext}
          onClick={() => onPageChange(state.page + 1)}
          aria-label={t("next")}
        >
          {t("next")}
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
