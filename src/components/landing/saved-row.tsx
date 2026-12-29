"use client";

import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { TournamentCard } from "./tournament-card";
import { useSavedTournaments } from "@/lib/landing/use-saved-tournaments";
import type { PublicTournament } from "@/lib/landing/types";
import { apiFetch } from "@/lib/client/api-fetch";

export function SavedRow() {
  const t = useTranslations("landing");
  const { saved, hydrated } = useSavedTournaments();
  const [items, setItems] = useState<PublicTournament[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!hydrated || saved.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset list when saved-cookie state empties out
      setItems([]);
      return;
    }
    setLoading(true);
    const params = new URLSearchParams();
    params.set("pageSize", "60");
    // No ok check (as before): the JSON body of any status is read.
    apiFetch<{ items: PublicTournament[] }, { items: PublicTournament[] }>(
      `/api/public/tournaments?${params.toString()}`,
      { errorBody: "strict" },
    )
      .then((r) => (r.ok ? r.data : r.body))
      .then((data: { items: PublicTournament[] }) => {
        const set = new Set(saved);
        setItems(data.items.filter((t) => set.has(t.id)));
      })
      .finally(() => setLoading(false));
  }, [saved, hydrated]);

  if (!hydrated || saved.length === 0 || items.length === 0) return null;

  return (
    <section style={{ marginBottom: 28 }} aria-label={t("savedTitle")}>
      <h2
        className="bg-h2"
        style={{ marginBottom: 14, display: "flex", alignItems: "center", gap: 8 }}
      >
        <Star className="size-4 fill-yellow-400 text-yellow-500" aria-hidden="true" />
        {t("savedTitle")}
      </h2>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
          gap: 14,
          opacity: loading ? 0.6 : 1,
        }}
      >
        {items.map((tournament) => (
          <TournamentCard key={tournament.id} tournament={tournament} />
        ))}
      </div>
    </section>
  );
}
