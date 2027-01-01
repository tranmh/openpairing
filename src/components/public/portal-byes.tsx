"use client";

import { useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { CalendarOff } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

interface BasicRound {
  // null for synthetic FUTURE rounds the portal GET pads in — no Round row
  // exists yet, so requests for them go by roundNumber.
  id: string | null;
  roundNumber: number;
  status: string;
  scheduledFor?: string | null;
}

interface ExcludedEntry {
  roundId: string;
  status: "AUTO" | "PENDING" | "APPROVED" | "REJECTED";
}

interface Props {
  slugOrId: string;
  playerId: string;
  rounds: BasicRound[];
  excluded: ExcludedEntry[];
  cutoffHours: number;
  onChange: () => void;
}

const byeStatusClass: Record<ExcludedEntry["status"], string> = {
  AUTO: "bg-tag muted",
  PENDING: "bg-tag warn",
  APPROVED: "bg-tag ok",
  REJECTED: "bg-tag err",
};

// Wall clock for the bye cutoff, read through useSyncExternalStore so render
// stays pure (no Date.now() during render). The snapshot is quantized to
// CLOCK_TICK_MS so it is stable between reads, and the subscription fires on
// each wall-clock boundary — the cutoff now also flips while the page sits
// open, at most CLOCK_TICK_MS late. Only the button label depends on it; the
// server enforces the real cutoff.
const CLOCK_TICK_MS = 30_000;
const readClock = () => Math.floor(Date.now() / CLOCK_TICK_MS) * CLOCK_TICK_MS;
const subscribeClock = (onTick: () => void) => {
  // Re-armed timeouts aligned to the quantization boundary (a plain interval
  // phased from mount time could lag almost a full extra tick).
  let id: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    id = setTimeout(() => {
      onTick();
      arm();
    }, CLOCK_TICK_MS - (Date.now() % CLOCK_TICK_MS));
  };
  arm();
  return () => {
    if (id !== undefined) clearTimeout(id);
  };
};

export function PortalByes({ slugOrId, playerId, rounds, excluded, cutoffHours, onChange }: Props) {
  const t = useTranslations("portal.byes");
  const [busy, setBusy] = useState<number | null>(null);
  const now = useSyncExternalStore(subscribeClock, readClock, readClock);

  const requestBye = async (round: BasicRound) => {
    setBusy(round.roundNumber);
    try {
      const res = await apiFetch(`/api/public/tournaments/${slugOrId}/byes`, {
        method: "POST",
        body:
          round.id
            ? { playerId, roundId: round.id }
            : { playerId, roundNumber: round.roundNumber },
        parse: "none",
        errorBody: "skip",
      });
      if (res.ok) onChange();
    } finally {
      setBusy(null);
    }
  };

  const cancelBye = async (round: BasicRound) => {
    if (!round.id) return;
    setBusy(round.roundNumber);
    try {
      const res = await apiFetch(`/api/public/tournaments/${slugOrId}/byes?playerId=${playerId}&roundId=${round.id}`, {
        method: "DELETE",
        parse: "none",
        errorBody: "skip",
      });
      if (res.ok) onChange();
    } finally {
      setBusy(null);
    }
  };

  const isWithinCutoff = (scheduledFor: string | null | undefined) =>
    scheduledFor ? new Date(scheduledFor).getTime() - now < cutoffHours * 60 * 60 * 1000 : false;

  const upcoming = rounds.filter(
    (r) => r.status === "PENDING" || r.status === "PAIRED" || r.status === "FUTURE",
  );

  if (upcoming.length === 0) return null;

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
        <CalendarOff className="h-4 w-4" aria-hidden="true" />
        {t("title")}
      </h2>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: "0.8125rem" }}>
        {upcoming.map((r, idx) => {
          const ex = r.id ? excluded.find((e) => e.roundId === r.id) : undefined;
          const cutoffPassed = isWithinCutoff(r.scheduledFor);
          // An already-PAIRED round can only be honored if the arbiter
          // regenerates — the request goes to arbiter review, so the
          // button must say so instead of promising an instant bye.
          const needsReview = r.status === "PAIRED";
          return (
            <li
              key={r.id ?? `future-${r.roundNumber}`}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                padding: "10px 0",
                borderBottom:
                  idx < upcoming.length - 1
                    ? "1px dotted var(--bg-rule)"
                    : "none",
              }}
            >
              <span>
                {t("round")} {r.roundNumber}
              </span>
              {ex ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className={byeStatusClass[ex.status]}>{ex.status}</span>
                  {/* An APPROVED bye on an already-PAIRED round is part of
                      the published pairings — DELETE 409s, only the arbiter
                      can undo it. PENDING requests stay cancellable. */}
                  {ex.status === "PENDING" ||
                  (ex.status === "APPROVED" && r.status !== "PAIRED") ? (
                    <button
                      type="button"
                      className="bg-btn ghost sm"
                      onClick={() => cancelBye(r)}
                      disabled={busy === r.roundNumber}
                    >
                      {t("cancel")}
                    </button>
                  ) : null}
                </div>
              ) : (
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  onClick={() => requestBye(r)}
                  disabled={busy === r.roundNumber}
                >
                  {needsReview
                    ? t("requestReview")
                    : cutoffPassed
                      ? t("requestLate")
                      : t("request")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
