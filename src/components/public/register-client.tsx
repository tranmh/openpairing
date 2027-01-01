"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { MagicLinkRequest } from "@/components/public/magic-link-request";
import { RegistrationForm, type TournamentConsentInfo } from "@/components/public/registration-form";
import { TeamRegistrationForm } from "@/components/public/team-registration-form";
import { apiFetch } from "@/lib/client/api-fetch";
import type { RegistrationVisitor } from "@/lib/registration/manage";
import type { FeeSettings } from "@/lib/fees/tiers";
import type { RegistrationField } from "@/lib/registration/requirements";
import { OwnRegistrations } from "./own-registrations";

interface TeamRegistrationEntry {
  id: string;
  status: string;
  teamName: string;
  players: string[];
  rejectionNote: string | null;
  createdAt: string;
}

const statusTagClass: Record<string, string> = { PENDING: "bg-tag warn", APPROVED: "bg-tag ok", REJECTED: "bg-tag err" };

/** The caller's team registrations, or null when the request fails. */
async function loadTeamRegistrations(slugOrId: string): Promise<TeamRegistrationEntry[] | null> {
  try {
    const res = await apiFetch<{ teamRegistrations?: TeamRegistrationEntry[] }>(`/api/public/tournaments/${slugOrId}/register-team`, { errorBody: "skip" });
    return res.ok ? (res.data.teamRegistrations ?? []) : null;
  } catch {
    return null;
  }
}

export interface RegisterClientProps {
  slugOrId: string;
  loginHref: string;
  /** New registrations are taken. */
  open: boolean;
  canChange: boolean;
  /** The tournament has not started: whoever waits may still step back. */
  beforeStart: boolean;
  /** Full: a new registration goes on the waiting list. */
  waitlist: boolean;
  fees: FeeSettings;
  currency: string;
  required: readonly RegistrationField[];
  inviteToken?: string;
  consentInfo: TournamentConsentInfo;
  /** Team tournament with allowTeamRegistration: show the team mode switch. */
  teamRegistrationEnabled: boolean;
  /** School tournament: the forms ask for each player's school grade (F-B1). */
  schoolTournament: boolean;
}

/** Who is looking; nobody known when the request fails: the form then asks for the address. */
async function loadVisitor(slugOrId: string): Promise<RegistrationVisitor> {
  try {
    const res = await apiFetch<RegistrationVisitor>(`/api/public/tournaments/${slugOrId}/registrations/mine`, { errorBody: "skip", cache: "no-store" });
    if (res.ok) return res.data;
  } catch {
    // Below.
  }
  return { contact: null, own: [], prefill: null };
}

export function RegisterClient({ slugOrId, loginHref, open, canChange, beforeStart, waitlist, fees, currency, required, inviteToken, consentInfo, teamRegistrationEnabled, schoolTournament }: RegisterClientProps) {
  const t = useTranslations("registration");
  const tc = useTranslations("common");
  const router = useRouter();
  const [visitor, setVisitor] = useState<RegistrationVisitor | null>(null);
  const refresh = useCallback(() => {
    void loadVisitor(slugOrId).then(setVisitor);
    // The places left and the player list beside it.
    router.refresh();
  }, [slugOrId, router]);
  useEffect(() => {
    let cancelled = false;
    void loadVisitor(slugOrId).then((v) => {
      if (!cancelled) setVisitor(v);
    });
    return () => {
      cancelled = true;
    };
  }, [slugOrId]);
  const { contact, own, prefill } = visitor ?? { contact: null, own: [], prefill: null };
  const [mode, setMode] = useState<"player" | "team">(teamRegistrationEnabled ? "team" : "player");
  const [teams, setTeams] = useState<TeamRegistrationEntry[]>([]);
  // The entry just made: `count` gives every new form a fresh start.
  const [done, setDone] = useState<{ count: number; email: string; place: number | null } | null>(null);
  // An account's further player; its own entry comes first.
  const [other, setOther] = useState(false);

  const account = contact?.kind === "account";
  const entered = own.some((r) => r.status === "PENDING" || r.status === "APPROVED" || r.status === "WAITLISTED") || (account && done !== null);
  const showForm = open && (!account || !entered || other);

  const refreshTeams = useCallback(async () => {
    const entries = await loadTeamRegistrations(slugOrId);
    if (entries) setTeams(entries);
  }, [slugOrId]);

  const signedIn = contact !== null;
  useEffect(() => {
    if (!teamRegistrationEnabled || !signedIn) return;
    let cancelled = false;
    void loadTeamRegistrations(slugOrId).then((entries) => {
      if (!cancelled && entries) setTeams(entries);
    });
    return () => {
      cancelled = true;
    };
  }, [slugOrId, teamRegistrationEnabled, signedIn]);

  if (!visitor) return open ? <p style={{ margin: 0, color: "var(--bg-muted)" }}>{tc("loading")}</p> : null;

  return (
    <>
      {open && !contact && (
        <p style={{ margin: 0, fontSize: "0.8125rem" }}>
          <Link href={loginHref} style={{ textDecoration: "underline" }}>
            {t("signInInstead")}
          </Link>
        </p>
      )}

      {done && (
        <p role="status" className="bg-panel" data-testid="registration-done" style={{ margin: 0, padding: "10px 14px", fontSize: "0.8125rem" }}>
          {done.place ? `${t("waitlistPlace", { place: done.place })} ` : ""}{t("checkMail", { email: done.email })} {done.place ? "" : t("reviewNote")}
        </p>
      )}

      {own.length > 0 && (
        <OwnRegistrations slugOrId={slugOrId} registrations={own} canChange={canChange} beforeStart={beforeStart} currency={currency} required={required} schoolTournament={schoolTournament} onChanged={refresh} />
      )}

      {teamRegistrationEnabled && teams.length > 0 && (
        <div className="bg-form-card">
          <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{t("yourTeamRegistrations")}</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {teams.map((reg) => (
              <div key={reg.id} style={{ display: "flex", flexDirection: "column", gap: 4, padding: "8px 12px", background: "var(--bg-surface)", border: "1px solid var(--bg-rule)" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  <span style={{ fontWeight: 500 }}>{reg.teamName}</span>
                  <span className={statusTagClass[reg.status] || "bg-tag muted"}>{t(reg.status.toLowerCase() as "pending" | "approved" | "rejected")}</span>
                </div>
                <span style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>{reg.players.join(", ")}</span>
                {reg.status === "REJECTED" && reg.rejectionNote && <span style={{ fontSize: "0.75rem", color: "var(--bg-err)" }}>{reg.rejectionNote}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {open && teamRegistrationEnabled && (
        <div className="bg-toolbar" role="tablist" aria-label={t("registrationMode")} style={{ marginBottom: 0 }}>
          {(["team", "player"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} className={`bg-chip${mode === m ? " on" : ""}`} onClick={() => setMode(m)}>
              {t(m === "team" ? "registerTeamTab" : "registerPlayerTab")}
            </button>
          ))}
        </div>
      )}

      {open && mode === "team" ? (
        contact ? (
          <TeamRegistrationForm slugOrId={slugOrId} onRegistered={() => void refreshTeams()} inviteToken={inviteToken} tournament={consentInfo} schoolTournament={schoolTournament} required={required} fees={fees} currency={currency} />
        ) : (
          <MagicLinkRequest slugOrId={slugOrId} />
        )
      ) : (
        <>
          {open && account && entered && !other && (
            <button type="button" className="bg-btn acc" data-testid="register-another" style={{ alignSelf: "flex-start" }} onClick={() => setOther(true)}>
              {t("registerAnother")}
            </button>
          )}
          {open && account && !entered && (
            <button type="button" className="bg-btn ghost sm" data-testid="register-another" style={{ alignSelf: "flex-start" }} onClick={() => setOther(!other)}>
              {t(other ? "registerSelf" : "registerAnother")}
            </button>
          )}
          {showForm && (
            <RegistrationForm
              key={`${other}-${done?.count ?? 0}`}
              slugOrId={slugOrId}
              contact={contact}
              initial={other ? undefined : (prefill ?? undefined)}
              forOther={other}
              required={required}
              inviteToken={inviteToken}
              tournament={consentInfo}
              schoolTournament={schoolTournament}
              waitlist={waitlist}
              fees={fees}
              currency={currency}
              onFull={() => router.refresh()}
              onDone={(email, place) => {
                setDone({ count: (done?.count ?? 0) + 1, email, place });
                setOther(false);
                refresh();
              }}
            />
          )}
        </>
      )}
    </>
  );
}
