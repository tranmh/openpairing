"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { MagicLinkRequest } from "@/components/public/magic-link-request";
import { RegistrationForm, type TournamentConsentInfo } from "@/components/public/registration-form";
import { TeamRegistrationForm } from "@/components/public/team-registration-form";
import { apiFetch } from "@/lib/client/api-fetch";

interface PortalData {
  registrations: Array<{
    id: string;
    status: string;
    playerData: { name: string };
    createdAt: string;
  }>;
  tournament: { registrationOpen: boolean };
}

interface TeamRegistrationEntry {
  id: string;
  status: string;
  teamName: string;
  players: string[];
  rejectionNote: string | null;
  createdAt: string;
}

interface RegisterClientProps {
  slugOrId: string;
  tournamentName: string;
  inviteToken?: string;
  consentInfo?: TournamentConsentInfo;
  /** Team tournament with allowTeamRegistration: show the team mode switch. */
  teamRegistrationEnabled?: boolean;
  /** School tournament: the forms ask for each player's school grade (F-B1). */
  schoolTournament?: boolean;
}

const statusTagClass: Record<string, string> = {
  PENDING: "bg-tag warn",
  APPROVED: "bg-tag ok",
  REJECTED: "bg-tag err",
};

/** Portal payload, or null when not authenticated or the request fails. */
async function loadPortal(slugOrId: string): Promise<PortalData | null> {
  try {
    const res = await apiFetch<PortalData>(`/api/public/tournaments/${slugOrId}/portal`, { errorBody: "skip" });
    if (!res.ok) return null;
    return res.data;
  } catch {
    // Not authenticated, show magic link request
    return null;
  }
}

/** The caller's team registrations, or null when the request fails. */
async function loadTeamRegistrations(
  slugOrId: string,
): Promise<TeamRegistrationEntry[] | null> {
  try {
    const res = await apiFetch<{ teamRegistrations?: TeamRegistrationEntry[] }>(
      `/api/public/tournaments/${slugOrId}/register-team`,
      { errorBody: "skip" },
    );
    if (!res.ok) return null;
    const data = res.data;
    return data.teamRegistrations ?? [];
  } catch {
    // Not authenticated — the portal gate below already handles it
    return null;
  }
}

export function RegisterClient({
  slugOrId,
  tournamentName,
  inviteToken,
  consentInfo,
  teamRegistrationEnabled = false,
  schoolTournament = false,
}: RegisterClientProps) {
  const treg = useTranslations("registration");
  const tc = useTranslations("common");
  const [portalData, setPortalData] = useState<PortalData | null>(null);
  const [teamRegistrations, setTeamRegistrations] = useState<TeamRegistrationEntry[]>([]);
  const [checking, setChecking] = useState(true);
  const [mode, setMode] = useState<"player" | "team">(
    teamRegistrationEnabled ? "team" : "player"
  );

  const applyPortal = useCallback((data: PortalData | null) => {
    if (data) setPortalData(data);
    setChecking(false);
  }, []);

  // Re-fetch after a successful player registration.
  const fetchPortal = useCallback(async () => {
    applyPortal(await loadPortal(slugOrId));
  }, [slugOrId, applyPortal]);

  // Re-fetch after a successful team registration.
  const fetchTeamRegistrations = useCallback(async () => {
    if (!teamRegistrationEnabled) return;
    const entries = await loadTeamRegistrations(slugOrId);
    if (entries) setTeamRegistrations(entries);
  }, [slugOrId, teamRegistrationEnabled]);

  // Initial portal load (doubles as the auth check).
  useEffect(() => {
    let cancelled = false;
    loadPortal(slugOrId).then((data) => {
      if (!cancelled) applyPortal(data);
    });
    return () => {
      cancelled = true;
    };
  }, [slugOrId, applyPortal]);

  // Team registrations are refreshed whenever the portal payload changes.
  useEffect(() => {
    if (!portalData || !teamRegistrationEnabled) return;
    let cancelled = false;
    loadTeamRegistrations(slugOrId).then((entries) => {
      if (!cancelled && entries) setTeamRegistrations(entries);
    });
    return () => {
      cancelled = true;
    };
  }, [portalData, slugOrId, teamRegistrationEnabled]);

  if (checking) {
    return (
      <div
        style={{
          maxWidth: 560,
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
            fontSize: 24,
            fontWeight: 600,
            letterSpacing: "-0.02em",
            margin: 0,
          }}
        >
          {treg("registerFor")} {tournamentName}
        </h2>
        <p
          style={{
            marginTop: 6,
            color: "var(--bg-muted)",
            fontSize: 14,
          }}
        >
          {portalData ? treg("fillDetails") : treg("enterEmail")}
        </p>
      </div>

      {!portalData ? (
        <MagicLinkRequest slugOrId={slugOrId} />
      ) : (
        <>
          {teamRegistrationEnabled && (
            <div className="bg-toolbar" role="tablist" aria-label={treg("registrationMode")}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "team"}
                className={`bg-chip${mode === "team" ? " on" : ""}`}
                onClick={() => setMode("team")}
              >
                {treg("registerTeamTab")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "player"}
                className={`bg-chip${mode === "player" ? " on" : ""}`}
                onClick={() => setMode("player")}
              >
                {treg("registerPlayerTab")}
              </button>
            </div>
          )}

          {teamRegistrationEnabled && teamRegistrations.length > 0 && (
            <div className="bg-form-card">
              <h4 style={{ marginBottom: 12 }}>{treg("yourTeamRegistrations")}</h4>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {teamRegistrations.map((reg) => (
                  <div
                    key={reg.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                      padding: "8px 12px",
                      background: "var(--bg-surface)",
                      border: "1px solid var(--bg-rule)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <span style={{ fontWeight: 500 }}>{reg.teamName}</span>
                      <span className={statusTagClass[reg.status] || "bg-tag muted"}>
                        {treg(reg.status.toLowerCase() as "pending" | "approved" | "rejected")}
                      </span>
                    </div>
                    <span style={{ fontSize: 12, color: "var(--bg-muted)" }}>
                      {reg.players.join(", ")}
                    </span>
                    {reg.status === "REJECTED" && reg.rejectionNote && (
                      <span style={{ fontSize: 12, color: "var(--bg-err)" }}>
                        {reg.rejectionNote}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {portalData.registrations.length > 0 && (
            <div className="bg-form-card">
              <h4 style={{ marginBottom: 12 }}>{treg("yourRegistrations")}</h4>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {portalData.registrations.map((reg) => (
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
                    <span style={{ fontWeight: 500 }}>{reg.playerData.name}</span>
                    <span className={statusTagClass[reg.status] || "bg-tag muted"}>
                      {treg(reg.status.toLowerCase() as "pending" | "approved" | "rejected")}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {teamRegistrationEnabled && mode === "team" ? (
            <TeamRegistrationForm
              slugOrId={slugOrId}
              onRegistered={fetchTeamRegistrations}
              inviteToken={inviteToken}
              tournament={consentInfo}
              schoolTournament={schoolTournament}
            />
          ) : (
            <RegistrationForm
              slugOrId={slugOrId}
              onRegistered={fetchPortal}
              inviteToken={inviteToken}
              tournament={consentInfo}
              schoolTournament={schoolTournament}
            />
          )}
        </>
      )}
    </div>
  );
}
