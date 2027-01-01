"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Check, X, ChevronDown, ChevronRight } from "lucide-react";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { EntryClosedNotice } from "./late-entry-section";
import { reviewTeamRegistration } from "./registration-api";

interface TeamRegistrationRow {
  id: string;
  email: string;
  status: string;
  teamData: Record<string, unknown>;
  rejectionNote: string | null;
  createdAt: string;
  team: { id: string; name: string; startingRank: number } | null;
}

interface TeamRegistrationTableProps {
  teamRegistrations: TeamRegistrationRow[];
  tournamentId: string;
  /** School tournament: the roster shows each player's grade (F-B1). */
  isSchoolTournament?: boolean;
}

const statusTagVariant: Record<string, string> = {
  PENDING: "warn",
  APPROVED: "ok",
  REJECTED: "err",
};

type RosterPlayer = {
  name?: string;
  ratingNational?: number;
  ratingInternational?: number;
  club?: string;
  klassenstufe?: string;
};

function roster(teamData: Record<string, unknown>): RosterPlayer[] {
  const players = teamData.players;
  if (!Array.isArray(players)) return [];
  return players.filter(
    (p): p is RosterPlayer => !!p && typeof p === "object"
  );
}

export function TeamRegistrationTable({
  teamRegistrations,
  tournamentId,
  isSchoolTournament = false,
}: TeamRegistrationTableProps) {
  const router = useRouter();
  const t = useTranslations("registration");
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  const format = useFormat();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  function toggleExpanded(id: string) {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  }

  // An approval may answer an explained block (a finished tournament:
  // ENTRY_TOURNAMENT_COMPLETED): the BlockedActionDialog shows why and the
  // way out (F-B10), never a bare toast.
  const blocked = useBlockedAction();
  const pending = teamRegistrations.filter((r) => r.status === "PENDING").length;

  async function handleAction(id: string, status: "APPROVED" | "REJECTED") {
    setLoading(true);
    try {
      await blocked.run((acks) => reviewTeamRegistration(tournamentId, id, status, acks), {
        onSuccess: () => {
          toast.success(t("processed", { count: 1, action: status.toLowerCase() }));
          router.refresh();
        },
        onError: (res) => {
          toast.error(res.error || tc("actionFailed"));
        },
      });
    } catch {
      toast.error(tc("actionFailed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* A finished tournament takes no new team: said before an approval (F-B10). */}
      <EntryClosedNotice tournamentId={tournamentId} entity="team" enabled={pending > 0} />
      <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
        <table className="bg-table">
          <thead>
            <tr>
              <th style={{ width: 32 }} className="print:hidden"></th>
              <th>{t("teamName")}</th>
              <th className="hidden md:table-cell print:table-cell">{tc("email")}</th>
              <th className="right">{t("playersCount")}</th>
              <th className="center">{tc("status")}</th>
              <th className="hidden md:table-cell print:table-cell">{tc("date")}</th>
              <th className="right print:hidden">{tc("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {teamRegistrations.map((reg) => {
              const players = roster(reg.teamData);
              const isOpen = expanded.has(reg.id);
              return [
                <tr key={reg.id}>
                  <td className="print:hidden">
                    <button
                      type="button"
                      className="bg-btn ghost sm"
                      onClick={() => toggleExpanded(reg.id)}
                      aria-expanded={isOpen}
                      aria-label={isOpen ? t("collapseRoster") : t("expandRoster")}
                    >
                      {isOpen ? (
                        <ChevronDown className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3 w-3" aria-hidden="true" />
                      )}
                    </button>
                  </td>
                  <td style={{ fontWeight: 500, whiteSpace: "nowrap" }}>
                    {(reg.teamData.name as string) || "—"}
                    {typeof reg.teamData.captainName === "string" &&
                      reg.teamData.captainName && (
                        <span
                          style={{
                            display: "block",
                            fontSize: "0.6875rem",
                            fontWeight: 400,
                            color: "var(--bg-muted)",
                          }}
                        >
                          {t("captain")}: {reg.teamData.captainName}
                        </span>
                      )}
                  </td>
                  <td
                    className="hidden md:table-cell print:table-cell"
                    style={{ color: "var(--bg-muted)" }}
                  >
                    {reg.email}
                  </td>
                  <td className="num right">{players.length}</td>
                  <td className="center">
                    <span className={`bg-tag ${statusTagVariant[reg.status] ?? "muted"}`}>
                      {reg.status}
                    </span>
                  </td>
                  <td
                    className="hidden md:table-cell print:table-cell"
                    style={{ color: "var(--bg-muted)" }}
                  >
                    {format.date(reg.createdAt)}
                  </td>
                  <td className="right print:hidden">
                    {reg.status === "PENDING" && (
                      <div style={{ display: "inline-flex", gap: 4 }}>
                        <button
                          type="button"
                          className="bg-btn acc sm"
                          disabled={loading}
                          onClick={() => handleAction(reg.id, "APPROVED")}
                          aria-label={tc("approve")}
                        >
                          <Check className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          className="bg-btn danger sm"
                          disabled={loading}
                          onClick={() => handleAction(reg.id, "REJECTED")}
                          aria-label={tc("reject")}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>,
                isOpen ? (
                  <tr key={`${reg.id}-roster`}>
                    <td className="print:hidden"></td>
                    <td colSpan={6} style={{ padding: "8px 14px" }}>
                      <table className="bg-table" style={{ fontSize: "0.75rem" }}>
                        <thead>
                          <tr>
                            <th style={{ width: 60 }}>{t("board")}</th>
                            <th>{tc("name")}</th>
                            <th className="right">{tc("rating")}</th>
                            <th className="hidden md:table-cell">
                              {isSchoolTournament ? tp("clubOrSchool") : tc("club")}
                            </th>
                            {isSchoolTournament && <th>{tp("klassenstufe")}</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {players.map((p, i) => (
                            <tr key={i}>
                              <td className="num">{i + 1}</td>
                              <td>{p.name ?? "—"}</td>
                              <td className="num right">
                                {p.ratingNational || p.ratingInternational || "—"}
                              </td>
                              <td className="hidden md:table-cell">{p.club || "—"}</td>
                              {isSchoolTournament && <td>{p.klassenstufe || "—"}</td>}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {reg.status === "REJECTED" && reg.rejectionNote && (
                        <p style={{ margin: "8px 0 0", fontSize: "0.75rem", color: "var(--bg-err)" }}>
                          {reg.rejectionNote}
                        </p>
                      )}
                    </td>
                  </tr>
                ) : null,
              ];
            })}
            {teamRegistrations.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="center"
                  style={{
                    padding: "32px 14px",
                    color: "var(--bg-muted)",
                  }}
                >
                  {t("noTeamRegistrations")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={() => void blocked.accept()}
        onCancel={blocked.dismiss}
        onWorkaround={() => undefined}
        actionIds={[]}
      />
    </div>
  );
}
