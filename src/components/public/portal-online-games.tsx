"use client";

// The portal's online games (docs/plans/online-play.md): a prominent "play
// now" card for a game that is running, and "My games" — the finished ones,
// to replay and download. Renders nothing when there are none, or when the
// tournament is not played online (404).

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Play, Swords } from "lucide-react";
import { fetchMyGames, playPageUrl, type MyOnlineGame } from "@/components/online/online-api";
import { resultLabel } from "@/components/online/online-logic";

export function PortalOnlineGames({ slugOrId }: { slugOrId: string }) {
  const t = useTranslations("online.portal");
  const [games, setGames] = useState<MyOnlineGame[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchMyGames(slugOrId)
      .then((r) => {
        if (!cancelled && r.ok) setGames(r.data.games);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [slugOrId]);

  const running = games.filter((g) => g.status === "ACTIVE" || g.status === "PAUSED");
  const finished = games.filter((g) => g.status === "FINISHED");
  if (running.length === 0 && finished.length === 0) return null;

  const opponent = (g: MyOnlineGame) => (g.seat === "WHITE" ? g.black : g.white);

  return (
    <>
      {running.map((g) => (
        <div
          key={g.id}
          className="bg-form-card"
          style={{ borderColor: "var(--bg-accent)", borderWidth: 2 }}
          data-testid="portal-online-running"
        >
          <h2 style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <Swords className="h-5 w-5" aria-hidden="true" />
            {g.status === "PAUSED" ? t("pausedTitle") : t("runningTitle")}
          </h2>
          <p style={{ margin: "0 0 12px", fontSize: "0.875rem" }}>
            {t("runningBody", {
              round: g.roundNumber,
              board: g.boardNumber,
              opponent: opponent(g),
              color: g.seat === "WHITE" ? t("white") : t("black"),
            })}
          </p>
          <Link
            href={playPageUrl(slugOrId, g.id)}
            className="bg-btn acc"
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            {t("playNow")}
          </Link>
        </div>
      ))}

      {finished.length > 0 && (
        <div className="bg-form-card" data-testid="portal-online-finished">
          <h2 style={{ marginBottom: 8 }}>{t("myGames")}</h2>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            {finished.map((g) => (
              <li
                key={g.id}
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "6px 10px",
                  background: "var(--bg-surface)",
                  border: "1px solid var(--bg-rule)",
                }}
              >
                <span style={{ minWidth: 0 }}>
                  {t("gameLine", { round: g.roundNumber, opponent: opponent(g) })}{" "}
                  <span className="font-mono" dir="ltr">
                    {resultLabel(g.result)}
                  </span>
                </span>
                <Link href={playPageUrl(slugOrId, g.id)} className="text-sm underline underline-offset-2">
                  {t("replay")}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
