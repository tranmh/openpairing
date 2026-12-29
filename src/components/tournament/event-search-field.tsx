"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { Search, X } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

interface EventSummary {
  id: string;
  name: string;
  location: string | null;
  dateFrom: string | null;
  dateTo: string | null;
}

interface EventSearchFieldProps {
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
}

const PAGE_SIZE = 10;
const MIN_QUERY = 2;
const DEBOUNCE_MS = 300;

export function EventSearchField({ value, onChange, disabled }: EventSearchFieldProps) {
  const t = useTranslations("event");
  const tc = useTranslations("common");

  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<EventSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searching, setSearching] = useState(false);

  // Drop the label as soon as the selection is cleared (adjusting state
  // during render instead of a synchronous setState in the hydration effect).
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    if (!value) setSelectedLabel(null);
  }

  // Every query change resets to page 1; a query too short to search clears
  // the previous results (the search effect below then does nothing).
  function changeSearchQuery(next: string) {
    setSearchQuery(next);
    setPage(1);
    if (next.length < MIN_QUERY) {
      setSearchResults([]);
      setTotal(0);
    }
  }

  useEffect(() => {
    if (!value) return;
    let cancelled = false;
    apiFetch<{ name?: string }>(`/api/events/${value}`, { errorBody: "skip" })
      .then((r) => (r.ok ? r.data : null))
      .then((data) => {
        if (cancelled) return;
        setSelectedLabel(data?.name ?? `#${value.slice(0, 8)}`);
      })
      .catch(() => {
        if (!cancelled) setSelectedLabel(`#${value.slice(0, 8)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [value]);

  useEffect(() => {
    if (value) return;
    if (searchQuery.length < MIN_QUERY) return;

    let cancelled = false;
    const timeout = setTimeout(async () => {
      if (cancelled) return;
      setSearching(true);
      try {
        const params = new URLSearchParams({
          q: searchQuery,
          page: String(page),
          pageSize: String(PAGE_SIZE),
        });
        const res = await apiFetch<{ items: EventSummary[]; total: number }>(
          `/api/events?${params.toString()}`,
          { errorBody: "skip" },
        );
        if (cancelled) return;
        if (res.ok) {
          const data: { items: EventSummary[]; total: number } = res.data;
          if (cancelled) return;
          setSearchResults(data.items);
          setTotal(data.total);
        } else {
          setSearchResults([]);
          setTotal(0);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [searchQuery, page, value]);

  function pickEvent(evt: EventSummary) {
    setSelectedLabel(evt.name);
    changeSearchQuery("");
    onChange(evt.id);
  }

  function clearSelection() {
    setSelectedLabel(null);
    onChange(null);
  }

  function formatRange(evt: EventSummary): string | null {
    const from = evt.dateFrom ? new Date(evt.dateFrom).toLocaleDateString() : null;
    const to = evt.dateTo ? new Date(evt.dateTo).toLocaleDateString() : null;
    if (from && to && from !== to) return `${from} – ${to}`;
    if (from) return from;
    if (to) return to;
    return null;
  }

  if (value) {
    return (
      <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2">
        <span className="flex-1 text-sm font-medium">
          {selectedLabel ?? tc("loading")}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={clearSelection}
          disabled={disabled}
          aria-label={t("clearSelection")}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPlaceholder")}
          value={searchQuery}
          onChange={(e) => changeSearchQuery(e.target.value)}
          disabled={disabled}
          className="pl-9"
        />
      </div>

      {searchQuery.length >= MIN_QUERY && (
        <div className="space-y-2">
          <div className="rounded-md border">
            {searching ? (
              <p className="p-3 text-sm text-muted-foreground">{tc("loading")}</p>
            ) : searchResults.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground">{t("noResults")}</p>
            ) : (
              searchResults.map((evt) => {
                const range = formatRange(evt);
                return (
                  <button
                    key={evt.id}
                    type="button"
                    className="flex w-full flex-col items-start gap-0.5 p-3 text-left hover:bg-muted/50"
                    onClick={() => pickEvent(evt)}
                    disabled={disabled}
                  >
                    <span className="text-sm font-medium">{evt.name}</span>
                    {(range || evt.location) && (
                      <span className="text-xs text-muted-foreground">
                        {[range, evt.location].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
          {total > PAGE_SIZE && (
            <PaginationControls
              page={page}
              pageSize={PAGE_SIZE}
              total={total}
              onPageChange={setPage}
            />
          )}
        </div>
      )}
    </div>
  );
}
