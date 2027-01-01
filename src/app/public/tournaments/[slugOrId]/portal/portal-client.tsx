"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useTranslations, useLocale } from "next-intl";
import { MagicLinkRequest } from "@/components/public/magic-link-request";
import { PortalCheckIn } from "@/components/public/portal-check-in";
import { PortalGames } from "@/components/public/portal-games";
import { PortalOnlineGames } from "@/components/public/portal-online-games";
import { PortalPlayerSwitcher } from "@/components/public/portal-player-switcher";
import { PortalDwzStrip } from "@/components/public/portal-dwz-strip";
import { PortalSchedule } from "@/components/public/portal-schedule";
import { PortalPrizes } from "@/components/public/portal-prizes";
import type { ReceiptLink } from "@/lib/fees/load";
import type { FeeQuote } from "@/lib/fees/tiers";
import { PortalFeeStatus } from "@/components/public/portal-fee-status";
import { PortalOnboarding } from "@/components/public/portal-onboarding";
import { PortalRulesReaccept } from "@/components/public/portal-rules-reaccept";
import { PortalByes } from "@/components/public/portal-byes";
import { MyRound } from "@/components/player-reports/my-round";
import { PortalPhotoUpload } from "@/components/public/portal-photo-upload";
import { PortalHighlightToast } from "@/components/public/portal-highlight-toast";
import { PortalReportCard, type PortalReport } from "@/components/public/portal-report-card";
import Link from "next/link";
import { UserCircle, ClipboardCheck, Gamepad2 } from "lucide-react";
import type { FeeStatus, HighlightType } from "@/generated/prisma/client";
import { isSystem } from "@/lib/tournament-types";
import { apiFetch } from "@/lib/client/api-fetch";

interface DwzSummary {
  ratingOld: number;
  ratingNew: number;
  delta: number;
  isProvisional: boolean;
  roundsRemaining: number;
}

interface Prize {
  id: string;
  place: number;
  amount: number;
}

interface PortalData {
  /** null when signed in with an access slip. */
  email: string | null;
  /** How this session signed in (Phase 4 D): an access slip speaks for one player only. */
  access?: "email" | "slip";
  tournament: {
    id: string;
    name: string;
    type: string;
    registrationOpen: boolean;
    checkInEnabled: boolean;
    resultEntryMode: string;
    /** Online play: results come from the games; no submission controls. */
    onlinePlay?: boolean;
    status: string;
    rounds: number;
    rulesText: string | null;
    rulesUrl: string | null;
    rulesVersion: string | null;
    privacyVersion: string;
    entryFeeAmount: number | null;
    prizeCurrency: string;
  };
  registrations: Array<{
    id: string;
    status: string;
    playerData: { name: string };
  }>;
  players: Array<{
    id: string;
    name: string;
    checkIn: { id: string; method: string; checkedAt: string } | null;
    entryFeeStatus: FeeStatus;
    fee?: FeeQuote | null;
    receipts?: ReceiptLink[];
    acceptedRulesVersion: string | null;
    firstPortalVisitAt: string | null;
    withdrawnAt: string | null;
  }>;
  currentRound: { id: string; roundNumber: number; status: string; encounters?: boolean } | null;
  pairings: Array<{
    id: string;
    boardNumber: number;
    result: string;
    encounterResults?: unknown;
    whitePlayer: { id: string; name: string };
    blackPlayer: { id: string; name: string } | null;
    resultSubmissions: Array<{
      id: string;
      claimedResult: string;
      status: string;
      submittedForPlayerId: string;
    }>;
  }>;
  schedule: Array<{ roundNumber: number; dateTime: string }>;
  prizes: Prize[];
  /** Category prizes (D6.3); absent from an older response. */
  categoryPrizes?: Array<{ name: string; amounts: number[] }>;
  dwz: Record<string, DwzSummary | null>;
  // id is null for synthetic FUTURE rounds (no Round row generated yet)
  rounds: Array<{ id: string | null; roundNumber: number; status: string; scheduledFor: string | null }>;
  excludedRounds: Array<{ roundId: string; status: "AUTO" | "PENDING" | "APPROVED" | "REJECTED"; playerId: string }>;
  highlights: Array<{ id: string; playerId: string; type: HighlightType; payload: Record<string, unknown>; createdAt: string }>;
  byeRequestCutoffHours: number;
  /** Personal reports; empty until the tournament is COMPLETED. */
  reports: PortalReport[];
}

interface PortalClientProps {
  slugOrId: string;
  tournamentName: string;
}

const statusTagClass: Record<string, string> = {
  PENDING: "bg-tag warn",
  APPROVED: "bg-tag ok",
  REJECTED: "bg-tag err",
};

function getActivePlayerFromHash(): string | null {
  if (typeof window === "undefined") return null;
  const m = window.location.hash.match(/#p=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

/** Portal payload, or null when not authenticated or the request fails. */
async function loadPortal(slugOrId: string): Promise<PortalData | null> {
  try {
    const res = await apiFetch<PortalData>(`/api/public/tournaments/${slugOrId}/portal`, { errorBody: "skip" });
    if (!res.ok) return null;
    return res.data;
  } catch {
    // Not authenticated
    return null;
  }
}

export function PortalClient({ slugOrId, tournamentName }: PortalClientProps) {
  const tp = useTranslations("portal");
  const tc = useTranslations("common");
  const treg = useTranslations("registration");
  const tci = useTranslations("checkIn");
  const tround = useTranslations("myRound");
  const tslip = useTranslations("accessSlip");
  const locale = useLocale();
  const [portalData, setPortalData] = useState<PortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null);

  const applyPortal = useCallback((data: PortalData | null) => {
    if (data) {
      setPortalData(data);
      const fromHash = getActivePlayerFromHash();
      const validHash = fromHash && data.players.some((p) => p.id === fromHash);
      const initial = validHash ? fromHash : data.players[0]?.id ?? null;
      setActivePlayerId(initial);
    }
    setLoading(false);
  }, []);

  // Re-fetch after a child mutation (check-in, bye request, withdrawal, …).
  const fetchPortal = useCallback(async () => {
    applyPortal(await loadPortal(slugOrId));
  }, [slugOrId, applyPortal]);

  // Initial load; the cancel flag drops a stale response if slugOrId changes.
  useEffect(() => {
    let cancelled = false;
    loadPortal(slugOrId).then((data) => {
      if (!cancelled) applyPortal(data);
    });
    return () => {
      cancelled = true;
    };
  }, [slugOrId, applyPortal]);

  const setActiveAndPersist = useCallback((id: string) => {
    setActivePlayerId(id);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#p=${encodeURIComponent(id)}`);
    }
  }, []);

  const activePlayer = useMemo(
    () => portalData?.players.find((p) => p.id === activePlayerId) ?? null,
    [portalData, activePlayerId]
  );

  const filteredPairings = useMemo(() => {
    if (!portalData || !activePlayerId) return [];
    if (portalData.players.length < 2) return portalData.pairings;
    return portalData.pairings.filter(
      (p) => p.whitePlayer.id === activePlayerId || p.blackPlayer?.id === activePlayerId
    );
  }, [portalData, activePlayerId]);

  if (loading) {
    return (
      <div
        style={{
          maxWidth: 720,
          margin: "0 auto",
          padding: "48px 16px",
          textAlign: "center",
          color: "var(--bg-muted)",
        }}
      >
        {tc("loading")}
      </div>
    );
  }

  if (!portalData) {
    return (
      <div
        style={{
          maxWidth: 560,
          margin: "0 auto",
          padding: "32px 16px",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        <div>
          <h2
            style={{
              fontSize: "1.5rem",
              fontWeight: 600,
              letterSpacing: "-0.02em",
              margin: 0,
            }}
          >
            {tournamentName}
          </h2>
          <p
            style={{
              marginTop: 6,
              color: "var(--bg-muted)",
              fontSize: "0.875rem",
            }}
          >
            {tp("enterEmail")}
          </p>
        </div>
        <MagicLinkRequest slugOrId={slugOrId} />
        <p style={{ fontSize: "0.8125rem", color: "var(--bg-ink2)", margin: 0 }}>
          {tslip("haveSlip")}{" "}
          <Link href={`/public/tournaments/${slugOrId}/portal/access`} className="underline" data-testid="portal-slip-link">
            {tslip("enterCode")}
          </Link>
        </p>
      </div>
    );
  }

  const { tournament, registrations, players, currentRound } = portalData;
  // An access slip's session: that one player's games, results, check-in and
  // online seat — nothing that changes who they are or what they registered.
  const bySlip = portalData.access === "slip";
  const dwz = activePlayerId ? portalData.dwz[activePlayerId] : null;

  // Rules re-acceptance: required when version exists and player accepted a different (or no) version
  const needsRulesReaccept =
    !!activePlayer &&
    !!tournament.rulesVersion &&
    activePlayer.acceptedRulesVersion !== tournament.rulesVersion;

  const earnedPlace: number | null = null; // Phase 4 will compute this from final standings

  return (
    <div
      style={{
        maxWidth: 720,
        margin: "0 auto",
        padding: "32px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 16,
      }}
    >
      <div>
        <h2
          style={{
            fontSize: "1.5rem",
            fontWeight: 600,
            letterSpacing: "-0.02em",
            margin: 0,
          }}
        >
          {tournamentName}
        </h2>
        <p
          style={{
            color: "var(--bg-muted)",
            fontSize: "0.8125rem",
            marginTop: 4,
          }}
        >
          {bySlip ? tslip("signedInAs", { name: players[0]?.name ?? "" }) : `${tp("loggedInAs")} ${portalData.email ?? ""}`}
        </p>
        {bySlip && (
          <button
            type="button"
            className="bg-btn ghost sm"
            style={{ marginTop: 8 }}
            data-testid="portal-slip-sign-out"
            onClick={async () => {
              await apiFetch(`/api/public/tournaments/${slugOrId}/portal/slip`, { method: "DELETE", parse: "none", errorBody: "skip" }).catch(() => undefined);
              setPortalData(null);
            }}
          >
            {tslip("signOut")}
          </button>
        )}
      </div>

      {/* Onboarding walkthrough on first visit */}
      {!bySlip && activePlayer && !activePlayer.firstPortalVisitAt && (
        <PortalOnboarding
          tournamentId={tournament.id}
          showWalkthrough
          onComplete={() => undefined}
        />
      )}

      {/* Rules re-acceptance gate */}
      {!bySlip && needsRulesReaccept && activePlayer && tournament.rulesVersion && (
        <PortalRulesReaccept
          slugOrId={slugOrId}
          playerId={activePlayer.id}
          rulesText={tournament.rulesText}
          rulesUrl={tournament.rulesUrl}
          rulesVersion={tournament.rulesVersion}
          onAccepted={fetchPortal}
        />
      )}

      {/* Player switcher when ≥2 players */}
      {players.length >= 2 && activePlayerId && (
        <PortalPlayerSwitcher
          players={players.map((p) => ({ id: p.id, name: p.name }))}
          activePlayerId={activePlayerId}
          onChange={setActiveAndPersist}
        />
      )}

      {/* The current round: board, delay, cancelling the game, leaving — none once the tournament is finished */}
      {tournament.status !== "COMPLETED" && <MyRound slugOrId={slugOrId} only={activePlayerId} onWithdrawn={fetchPortal} />}

      {tournament.status === "COMPLETED" && players.length > 0 && <Link href={`/public/tournaments/${slugOrId}/score-sheet`} className="bg-btn ghost" style={{ alignSelf: "flex-start" }}>{tround("scoreSheet")}</Link>}

      {/* Online play: the running game ("play now") and the stored games */}
      <PortalOnlineGames slugOrId={slugOrId} />

      {/* Registrations (per-email, not per-player) */}
      {registrations.length > 0 && (
        <div className="bg-form-card">
          <h2
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginBottom: 12,
            }}
          >
            <UserCircle className="h-5 w-5" aria-hidden="true" />
            {tp("myRegistrations")}
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {registrations.map((reg) => (
              <div
                key={reg.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: "8px 12px",
                  background: "var(--bg-surface)",
                  border: "1px solid var(--bg-rule)",
                }}
              >
                <span>{reg.playerData.name}</span>
                <span className={statusTagClass[reg.status] || "bg-tag muted"}>
                  {treg(reg.status.toLowerCase() as "pending" | "approved" | "rejected")}
                </span>
              </div>
            ))}
          </div>
          {tournament.registrationOpen && (
            <Link
              href={`/public/tournaments/${slugOrId}/register`}
              className="bg-btn link"
              style={{ marginTop: 12, display: "inline-block" }}
            >
              {tp("registerAnother")}
            </Link>
          )}
        </div>
      )}

      {/* Live DWZ delta */}
      {dwz && (
        <PortalDwzStrip
          ratingOld={dwz.ratingOld}
          ratingNew={dwz.ratingNew}
          delta={dwz.delta}
          isProvisional={dwz.isProvisional}
          roundsRemaining={dwz.roundsRemaining}
        />
      )}

      {/* Fee status (per active player) */}
      {activePlayer && (
        <PortalFeeStatus
          status={activePlayer.entryFeeStatus}
          amount={activePlayer.fee ? activePlayer.fee.amount : tournament.entryFeeAmount}
          receipts={(activePlayer.receipts ?? []).map((r) => ({ ...r, href: `/api/public/tournaments/${slugOrId}/receipts/${r.id}` }))}
          currency={tournament.prizeCurrency}
        />
      )}

      {/* Schedule */}
      <PortalSchedule schedule={portalData.schedule} locale={locale} />

      {/* Prizes */}
      <PortalPrizes prizes={portalData.prizes} categoryPrizes={portalData.categoryPrizes} currency={tournament.prizeCurrency} earnedPlace={earnedPlace} />

      {/* Check-in */}
      {tournament.checkInEnabled && activePlayer && (
        <div className="bg-form-card">
          <h2
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginBottom: 12,
            }}
          >
            <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
            {tci("checkIn")}
          </h2>
          <PortalCheckIn
            slugOrId={slugOrId}
            players={players.length >= 2 ? [activePlayer] : players}
            tournamentId={tournament.id}
            onCheckIn={fetchPortal}
          />
        </div>
      )}

      {/* Games & Results */}
      {currentRound && filteredPairings.length > 0 && activePlayer && (
        <div className="bg-form-card">
          <h2
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginBottom: 12,
            }}
          >
            <Gamepad2 className="h-5 w-5" aria-hidden="true" />
            {tc("round")} {currentRound.roundNumber} {tp("myGames")}
          </h2>
          <PortalGames
            slugOrId={slugOrId}
            pairings={filteredPairings}
            playerIds={players.length >= 2 ? [activePlayer.id] : players.map((p) => p.id)}
            resultEntryMode={tournament.resultEntryMode}
            onlinePlay={tournament.onlinePlay ?? false}
            encounters={currentRound.encounters ?? false}
            roundStatus={currentRound.status}
            onUpdate={fetchPortal}
          />
        </div>
      )}

      {/* Bye requests for the active player — SWISS only: no other
          generation path consumes ExcludedRound entries, so a request
          would silently never be honored. */}
      {!bySlip && activePlayer && isSystem(tournament.type, "SWISS") && (
        <PortalByes
          slugOrId={slugOrId}
          playerId={activePlayer.id}
          rounds={portalData.rounds}
          excluded={portalData.excludedRounds.filter((e) => e.playerId === activePlayer.id)}
          cutoffHours={portalData.byeRequestCutoffHours}
          onChange={fetchPortal}
        />
      )}

      {/* Personal reports of a finished tournament (the completion mail links here) */}
      <PortalReportCard reports={portalData.reports ?? []} />

      {/* Photo contribution — any authenticated portal player may add photos
          (held for arbiter approval before appearing publicly). */}
      {!bySlip && <PortalPhotoUpload slugOrId={slugOrId} />}

      {/* Highlight toasts (best-effort fire-and-forget) */}
      {!bySlip && activePlayer && portalData.highlights.length > 0 && (
        <PortalHighlightToast
          highlights={portalData.highlights
            .filter((h) => h.playerId === activePlayer.id)
            .map((h) => ({ id: h.id, type: h.type, payload: h.payload }))}
          onDismiss={async (id) => {
            await apiFetch(`/api/public/tournaments/${slugOrId}/highlights/${id}`, {
              method: "PATCH",
              parse: "none",
              errorBody: "skip",
            });
            fetchPortal();
          }}
          onShare={(id) => {
            const url = `${window.location.origin}/api/og/highlight/${id}`;
            if (navigator.share) {
              navigator.share({ url }).catch(() => undefined);
            } else {
              navigator.clipboard.writeText(url);
            }
          }}
        />
      )}

      {/* Standings link */}
      <div className="bg-form-card">
        <Link
          href={`/public/tournaments/${slugOrId}/crosstable`}
          className="bg-btn link"
        >
          {tp("viewStandings")}
        </Link>
      </div>

      {/* Phase A: cross-tournament profile claim CTA — surfaced on every
          portal so returning players discover the long-term identity. */}
      {!bySlip && activePlayer && (
        <div className="bg-form-card">
          <h2 style={{ marginBottom: 8 }}>{tp("claimCta.title")}</h2>
          <p
            style={{
              fontSize: "0.8125rem",
              color: "var(--bg-muted)",
              lineHeight: 1.55,
              margin: 0,
            }}
          >
            {tp("claimCta.body")}
          </p>
          <Link
            href="/public/profile/claim"
            className="bg-btn link"
            style={{ marginTop: 8, display: "inline-block" }}
          >
            {tp("claimCta.cta")}
          </Link>
        </div>
      )}

      {players.length === 0 && registrations.length === 0 && (
        <div className="bg-empty">
          <p>{tp("noPlayers")}</p>
          {tournament.registrationOpen && (
            <Link
              href={`/public/tournaments/${slugOrId}/register`}
              className="bg-btn link"
              style={{ marginTop: 8, display: "inline-block" }}
            >
              {tp("registerNow")}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
