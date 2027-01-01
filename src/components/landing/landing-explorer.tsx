"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { LandingFilterBar, type FilterState } from "./landing-filter-bar";
import { LandingGrid } from "./landing-grid";
import { LandingViewToggle } from "./landing-view-toggle";
import { LandingMap } from "./landing-map";
import {
  PAGE_SIZE,
  isDefaultState,
  parseFilter,
  parsePage,
  parseView,
  serializeQuery,
  type ViewMode,
} from "@/lib/landing/explorer-state";
import type {
  PublicTournament,
  TournamentListResponse,
} from "@/lib/landing/types";
import { apiFetch } from "@/lib/client/api-fetch";

interface LandingExplorerProps {
  initial: TournamentListResponse;
}

export function LandingExplorer({ initial }: LandingExplorerProps) {
  const router = useRouter();
  const tNearby = useTranslations("nearby");
  const searchParams = useSearchParams();

  const filter = useMemo(() => parseFilter(searchParams), [searchParams]);
  const page = parsePage(searchParams);
  const view = parseView(searchParams);

  const isDefault = isDefaultState(filter, page);
  const queryKey = searchParams.toString();
  const [data, setData] = useState<TournamentListResponse>(initial);
  // `initial` is built from the same searchParams on the server, so the SSR
  // HTML is already correct for any URL — start crisp (not dimmed) and let the
  // mount fetch silently re-confirm it.
  const [loading, setLoading] = useState(false);

  // Adjust state while rendering when the query changes (instead of a
  // synchronous setState inside the fetch effect): the default state reuses
  // the server-rendered `initial` data, any other state shows the spinner
  // until the effect below resolves.
  const [prevQueryKey, setPrevQueryKey] = useState(queryKey);
  if (queryKey !== prevQueryKey) {
    setPrevQueryKey(queryKey);
    if (isDefault) {
      setData(initial);
      setLoading(false);
    } else {
      setLoading(true);
    }
  }

  useEffect(() => {
    if (isDefaultState(filter, page)) return;
    let cancelled = false;
    const params = new URLSearchParams();
    if (filter.q) params.set("q", filter.q);
    if (filter.types.length) params.set("type", filter.types.join(","));
    if (filter.statuses.length) params.set("status", filter.statuses.join(","));
    params.set("sort", filter.sort);
    params.set("page", String(page));
    params.set("pageSize", String(PAGE_SIZE));
    apiFetch<TournamentListResponse>(`/api/public/tournaments?${params.toString()}`, { errorBody: "skip" })
      .then((r) => (r.ok ? r.data : null))
      .then((d) => {
        if (!cancelled && d) setData(d);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams.toString()]);

  const navigate = (nextFilter: FilterState, nextPage: number) => {
    const qs = serializeQuery(nextFilter, nextPage, view);
    router.replace(`/${qs}`, { scroll: false });
  };

  const setView = (v: ViewMode) => {
    const qs = serializeQuery(filter, page, v);
    router.replace(`/${qs}`, { scroll: false });
  };

  return (
    <>
      <LandingFilterBar
        value={filter}
        onChange={(next) => navigate(next, 1)}
        facets={data.facets}
        totalFound={data.total}
      />
      <p style={{ margin: "0 0 12px", fontSize: "0.8125rem" }}>
        <Link href="/public/tournaments-nearby" data-testid="nearby-link" style={{ textDecoration: "underline" }}>{tNearby("title")}</Link>
      </p>
      <LandingViewToggle view={view} onChange={setView} />
      {view === "map" ? (
        <LandingMap filter={filter} />
      ) : (
        <LandingGrid
          items={data.items as PublicTournament[]}
          total={data.total}
          page={page}
          pageSize={PAGE_SIZE}
          onPageChange={(p) => navigate(filter, p)}
          loading={loading}
        />
      )}
    </>
  );
}
