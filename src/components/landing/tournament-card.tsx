"use client";

import Link from "next/link";
import { Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { StatusBar } from "@/components/board-grid/status-bar";
import type { PublicTournament } from "@/lib/landing/types";
import { useSavedTournaments } from "@/lib/landing/use-saved-tournaments";

const STATUS_TONE: Record<PublicTournament["status"], string> = {
  SETUP: "warn",
  IN_PROGRESS: "live",
  COMPLETED: "done",
};

interface TournamentCardProps {
  tournament: PublicTournament;
  showStar?: boolean;
}

export function TournamentCard({ tournament, showStar = true }: TournamentCardProps) {
  const t = useTranslations("landing");
  const tType = useTranslations("tournamentType");
  const tEvent = useTranslations("event");
  const { isSaved, toggle, hydrated } = useSavedTournaments();
  const saved = isSaved(tournament.id);

  const dateRange = formatDateRange(tournament.dateFrom, tournament.dateTo);
  const slugOrId = tournament.publicSlug ?? tournament.id;
  const playerLine = `${tournament.playerCount} / ${tournament.rounds} ${t("rounds", { count: tournament.rounds }).replace(/^\d+\s/, "")}`;
  const modeLine = [
    tournament.timeControlType ?? null,
    tournament.federation ?? null,
  ]
    .filter(Boolean)
    .join(" · ") || "—";

  return (
    <div className={`bg-panel ${STATUS_TONE[tournament.status]}`} style={{ position: "relative" }}>
      {showStar && hydrated && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            toggle(tournament.id);
          }}
          aria-label={saved ? t("removeFromSaved") : t("addToSaved")}
          aria-pressed={saved}
          style={{
            position: "absolute",
            right: 10,
            top: 10,
            zIndex: 2,
            background: "rgba(245,241,230,.85)",
            border: 0,
            padding: 6,
            cursor: "pointer",
          }}
        >
          <Star
            className={`size-4 ${saved ? "fill-yellow-400 text-yellow-500" : "text-muted-foreground"}`}
            aria-hidden="true"
          />
        </button>
      )}
      <Link href={`/public/tournaments/${slugOrId}`} className="block" style={{ color: "inherit", textDecoration: "none" }}>
        <div className="bg-panel-pad">
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10, gap: 8 }}>
            <span
              style={{
                fontFamily: "var(--bg-mono)",
                fontSize: 10,
                letterSpacing: ".12em",
                textTransform: "uppercase",
                color: "var(--bg-accent)",
              }}
            >
              {tType(tournament.type as "SWISS")}
            </span>
            <StatusBar status={tournament.status} />
          </div>
          <h3 style={{ margin: "0 0 14px", fontSize: 15, fontWeight: 600, lineHeight: 1.25 }}>
            {tournament.name}
          </h3>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "10px 14px",
              fontFamily: "var(--bg-mono)",
              fontSize: 11,
              marginBottom: 14,
            }}
          >
            <Meta label={t("heroMetaPlayers")} value={playerLine} />
            <Meta label={t("filterType")} value={modeLine} />
            <Meta label={t("heroMetaLocation")} value={tournament.location || "—"} />
            <Meta label={t("heroMetaDate")} value={dateRange || "—"} />
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              paddingTop: 10,
              borderTop: "1px dashed var(--bg-rule)",
              fontFamily: "var(--bg-mono)",
              fontSize: 10,
              color: "var(--bg-muted)",
              letterSpacing: ".06em",
            }}
          >
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                maxWidth: "60%",
              }}
            >
              {tournament.organizer || ""}
            </span>
            <span
              style={{
                color: "var(--bg-accent)",
                textTransform: "uppercase",
                letterSpacing: ".14em",
                fontWeight: 500,
              }}
            >
              {t("view")} →
            </span>
          </div>
        </div>
      </Link>
      {tournament.event && (
        <div
          data-testid="tournament-card-event-badge"
          style={{
            borderTop: "1px solid var(--bg-rule)",
            padding: "8px 24px",
            fontSize: 11,
            fontFamily: "var(--bg-mono)",
            color: "var(--bg-muted)",
          }}
        >
          <Link
            href={`/public/events/${tournament.event.publicSlug ?? tournament.event.id}`}
            style={{ color: "inherit", textDecoration: "none" }}
          >
            {tEvent("public.partOf")}{" "}
            <span style={{ color: "var(--bg-ink)", textDecoration: "underline" }}>
              {tournament.event.name}
            </span>
          </Link>
        </div>
      )}
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    // minWidth:0 lets this grid item shrink below its content so a long,
    // unbreakable value (e.g. a full street address) ellipsizes instead of
    // forcing the 1fr track wider and blowing out the card layout.
    <div style={{ minWidth: 0 }}>
      <div
        style={{
          color: "var(--bg-muted)",
          fontSize: 9,
          letterSpacing: ".14em",
          textTransform: "uppercase",
          marginBottom: 3,
        }}
      >
        {label}
      </div>
      <div
        style={{
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
        title={value}
      >
        {value}
      </div>
    </div>
  );
}

function formatDateRange(fromIso: string | null, toIso: string | null): string {
  if (!fromIso) return "";
  const from = new Date(fromIso);
  const to = toIso ? new Date(toIso) : null;
  const fmt = (d: Date) => d.toLocaleDateString();
  if (!to || fmt(from) === fmt(to)) return fmt(from);
  return `${fmt(from)} – ${fmt(to)}`;
}
