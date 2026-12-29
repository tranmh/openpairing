"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LandingFilterBar, type FilterState } from "@/components/landing/landing-filter-bar";
import { LandingGrid } from "@/components/landing/landing-grid";
import {
  PAGE_SIZE,
  isDefaultState,
  parseFilter,
  parsePage,
  serializeQuery,
} from "@/lib/landing/explorer-state";
import type {
  PublicTournament,
  TournamentListResponse,
} from "@/lib/landing/types";
import { apiFetch } from "@/lib/client/api-fetch";

interface ArbiterTournamentGridProps {
  slugOrId: string;
  initial: TournamentListResponse;
  basePath: string;
}

export function ArbiterTournamentGrid({
  slugOrId,
  initial,
  basePath,
}: ArbiterTournamentGridProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const filter = useMemo(() => parseFilter(searchParams), [searchParams]);
  const page = parsePage(searchParams);

  const isDefault = isDefaultState(filter, page);
  const queryKey = `${slugOrId}?${searchParams.toString()}`;
  const [data, setData] = useState<TournamentListResponse>(initial);
  const [loading, setLoading] = useState(!isDefault);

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
    apiFetch<TournamentListResponse>(
      `/api/public/arbiters/${encodeURIComponent(slugOrId)}/tournaments?${params.toString()}`,
      { errorBody: "skip" },
    )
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
  }, [searchParams.toString(), slugOrId]);

  const navigate = (nextFilter: FilterState, nextPage: number) => {
    const qs = serializeQuery(nextFilter, nextPage);
    router.replace(`${basePath}${qs}`, { scroll: false });
  };

  return (
    <>
      <LandingFilterBar
        value={filter}
        onChange={(next) => navigate(next, 1)}
        facets={data.facets}
      />
      <LandingGrid
        items={data.items as PublicTournament[]}
        total={data.total}
        page={page}
        pageSize={PAGE_SIZE}
        onPageChange={(p) => navigate(filter, p)}
        loading={loading}
      />
    </>
  );
}
