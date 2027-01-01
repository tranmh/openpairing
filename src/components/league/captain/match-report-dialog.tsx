"use client";

import { FindingsList } from "@/components/league/lineups/findings-list";
import { resolutionLabel } from "@/lib/league/dispute-resolution";
import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { loadDirectorReport, sendDirectorReport, type DirectorReportJson } from "./captain-api";
import type { SanctionOption } from "@/lib/league/sanctions";
import { RESULT_CHOICES, TONE_CLASS, reportTone } from "./captain-logic";
import { Trail } from "./captain-match";

const officialSchema = z.object({ official: z.record(z.string(), z.string()) });

/**
 * The director's view of a league match's report (docs/plans/team-leagues.md,
 * Phase 5): status, who entered / confirmed / approved, the captains'
 * disputes, the trail; approve the report as it stands, and set or clear the
 * official score of boards (it counts for the table; the result played stays
 * for the DWZ export). Corrections of the results are entered in the match
 * card as always — a director's entry approves the report.
 */
export function MatchReportDialog({
  tournamentId,
  match,
  readOnly,
  onClose,
  onSaved,
}: {
  tournamentId: string;
  match: { id: string; home: string; away: string | null } | null;
  readOnly: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={match !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="match-report-dialog" className="max-h-[90vh] max-w-2xl overflow-y-auto">
        {match && <ReportBody key={match.id} tournamentId={tournamentId} match={match} readOnly={readOnly} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function ReportBody({
  tournamentId,
  match,
  readOnly,
  onSaved,
}: {
  tournamentId: string;
  match: { id: string; home: string; away: string | null };
  readOnly: boolean;
  onSaved: () => void;
}) {
  const t = useTranslations("captain");
  const td = useTranslations("disputes");
  const format = useFormat();
  const ids = useId();
  const blocked = useBlockedAction();
  const [json, setJson] = useState<DirectorReportJson | null>(null);
  const [nonce, setNonce] = useState(0);
  const { control, handleSubmit, reset, formState } = useForm<z.infer<typeof officialSchema>>({ resolver: zodResolver(officialSchema), defaultValues: { official: {} } });

  useEffect(() => {
    let live = true;
    void loadDirectorReport(tournamentId, match.id).then((r) => {
      if (!live) return;
      if (r.ok) {
        setJson(r.data);
        reset({ official: Object.fromEntries(r.data.boards.map((b) => [b.id, b.officialResult ?? ""])) });
      } else toast.error(r.error || t("loadFailed"));
    });
    return () => {
      live = false;
    };
  }, [tournamentId, match.id, nonce, reset, t]);

  async function approve() {
    await blocked.run(() => sendDirectorReport(tournamentId, match.id, { action: "approve" }), {
      onSuccess: () => {
        toast.success(t("approved"));
        setNonce((n) => n + 1);
        onSaved();
      },
      onError: (res) => toast.error(res.error || t("saveFailed")),
    });
  }

  async function sanction(side: "home" | "away", lift: boolean) {
    await blocked.run(() => sendDirectorReport(tournamentId, match.id, { action: "sanction", side, lift }), {
      onSuccess: () => {
        toast.success(lift ? t("sanctionLifted") : t("sanctionApplied"));
        setNonce((n) => n + 1);
        onSaved();
      },
      onError: (res) => toast.error(res.error || t("saveFailed")),
    });
  }

  async function onOfficial(v: z.infer<typeof officialSchema>) {
    if (!json) return;
    const boards = json.boards
      .filter((b) => (v.official[b.id] ?? "") !== (b.officialResult ?? ""))
      .map((b) => ({ boardPairingId: b.id, officialResult: (v.official[b.id] || null) as (typeof RESULT_CHOICES)[number] | null }));
    if (boards.length === 0) return;
    await blocked.run(() => sendDirectorReport(tournamentId, match.id, { action: "official", boards }), {
      onSuccess: () => {
        toast.success(t("officialSaved"));
        setNonce((n) => n + 1);
        onSaved();
      },
      onError: (res) => toast.error(res.error || t("saveFailed")),
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("directorTitle", { home: match.home, away: match.away ?? "—" })}</DialogTitle>
        <DialogDescription>{t("directorDescription")}</DialogDescription>
      </DialogHeader>
      {!json ? (
        <p className="text-sm text-muted-foreground">{t("loading")}</p>
      ) : (
        <div className="space-y-3 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <span className={`rounded border px-2 py-0.5 text-xs ${TONE_CLASS[reportTone(json.report.status)]}`} data-testid="director-report-status">
              {t(`status.${json.report.status}`)}
            </span>
            {json.report.late && <span className="rounded border border-amber-400 px-2 py-0.5 text-xs">{t("late")}</span>}
            {json.report.reportedBy && t("reportedBy", { name: json.report.reportedBy, side: json.report.reportedSide ? t(`side.${json.report.reportedSide}`) : "—", at: json.report.reportedAt ? format.dateTime(json.report.reportedAt) : "" })}
          </p>
          {json.report.status === "DISPUTED" && <p data-testid="director-disputed-note">{t("disputedDirectorNote")}</p>}
          {json.report.confirmedByRule && <p data-testid="director-confirmed-by-rule">{t("confirmedByRuleDirector")}</p>}
          {json.mode === "DIRECTOR" && json.report.status === "ENTERED" && <p data-testid="director-awaits-approval">{t("awaitsYourApproval")}</p>}
          {/* League WTO port, phase 4: the lineups' rule findings; a § 15 (3) sanction is lifted by clearing its official score below. */}
          <FindingsList title={t("findingsHome", { team: match.home })} findings={json.findings?.home} testId="director-findings-home" />
          {!readOnly && json.sanctions?.home && (
            <SanctionControl option={json.sanctions.home} team={match.home} working={blocked.working} onConfirm={(lift) => sanction("home", lift)} testId="director-sanction-home" />
          )}
          <FindingsList title={t("findingsAway", { team: match.away ?? "—" })} findings={json.findings?.away} testId="director-findings-away" />
          {!readOnly && json.sanctions?.away && (
            <SanctionControl option={json.sanctions.away} team={match.away ?? "—"} working={blocked.working} onConfirm={(lift) => sanction("away", lift)} testId="director-sanction-away" />
          )}
          {json.disputes.length > 0 && (
            <ul className="list-disc pl-5" data-testid="director-disputes">
              {json.disputes.map((d) => (
                <li key={d.id}>
                  {t("disputeLine", {
                    board: json.boards.find((b) => b.id === d.boardPairingId)?.boardNumber ?? "?",
                    result: t(`resultValue.${d.claimedResult}`),
                    side: d.raisedBySide ? t(`side.${d.raisedBySide}`) : "—",
                    status: t(`disputeStatus.${d.status}`),
                  })}
                  {d.reason ? ` — ${d.reason}` : ""}
                  {d.resolution ? ` (${td("resolution")}: ${resolutionLabel(d.resolution, td)})` : ""}
                </li>
              ))}
            </ul>
          )}
          {!readOnly && json.report.status !== "APPROVED" && json.boards.length > 0 && (
            <Button type="button" onClick={() => void approve()} disabled={blocked.working} data-testid="director-approve">
              {t("approve")}
            </Button>
          )}
          {json.boards.length > 0 && (
            <form onSubmit={handleSubmit(onOfficial)} className="space-y-2" data-testid="director-official-form">
              <p className="font-medium">{t("officialTitle")}</p>
              <p className="text-xs text-muted-foreground">{t("officialHelp")}</p>
              <table className="w-full">
                <tbody>
                  {json.boards.map((b) => (
                    <tr key={b.id} className="border-t">
                      <td className="w-24 py-1">
                        <label htmlFor={`${ids}-${b.id}`}>{t("boardN", { board: b.boardNumber })}</label>
                      </td>
                      <td className="py-1">{t(`resultValue.${b.result}`)}</td>
                      <td className="py-1">
                        <Controller
                          control={control}
                          name={`official.${b.id}`}
                          render={({ field }) => (
                            <select
                              id={`${ids}-${b.id}`}
                              className="h-8 rounded border bg-background px-2"
                              disabled={readOnly || b.result === "NOT_PLAYED"}
                              value={field.value ?? ""}
                              onChange={field.onChange}
                              data-testid={`director-official-${b.boardNumber}`}
                            >
                              <option value="">{t("noOfficial")}</option>
                              {RESULT_CHOICES.map((r) => (
                                <option key={r} value={r}>
                                  {t(`resultValue.${r}`)}
                                </option>
                              ))}
                            </select>
                          )}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!readOnly && (
                <div className="flex justify-end">
                  <Button type="submit" variant="outline" disabled={formState.isSubmitting || blocked.working} data-testid="director-official-save">
                    {t("saveOfficial")}
                  </Button>
                </div>
              )}
            </form>
          )}
          <Trail view={json} />
        </div>
      )}
      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={() => void blocked.accept()}
        onCancel={blocked.dismiss}
        onWorkaround={blocked.dismiss}
        actionIds={[]}
      />
    </>
  );
}

/**
 * The director's one click on a side's findings (league WTO port, phase 4;
 * SVW WTO § 15 (4) Satz 1 / § 15 (3) Satz 3 "Dies muss von der zuständigen
 * Spielleitung korrigiert werden"): the consequence is spelled out first,
 * then confirmed; a sanction that stands can be lifted the same way.
 */
function SanctionControl({
  option,
  team,
  working,
  onConfirm,
  testId,
}: {
  option: SanctionOption;
  team: string;
  working: boolean;
  onConfirm: (lift: boolean) => Promise<void>;
  testId: string;
}) {
  const t = useTranslations("captain");
  const [asking, setAsking] = useState(false);
  const boards = option.boards.join(", ");
  const consequence = option.applied
    ? t("sanctionLiftConsequence", { team, boards })
    : option.kind === "ineligible"
      ? t("sanctionIneligibleConsequence", { team })
      : t("sanctionOrderConsequence", { team, boards });
  return (
    <div className="rounded border p-2 text-xs" data-testid={testId}>
      {option.applied && <p data-testid={`${testId}-standing`}>{t("sanctionStanding", { team, boards })}</p>}
      {!asking ? (
        <Button type="button" size="sm" variant="outline" onClick={() => setAsking(true)} disabled={working} data-testid={`${testId}-button`}>
          {option.applied ? t("sanctionLift") : t("sanctionApply")}
        </Button>
      ) : (
        <div className="space-y-2" role="group" aria-label={option.applied ? t("sanctionLift") : t("sanctionApply")}>
          <p data-testid={`${testId}-consequence`}>{consequence}</p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => void onConfirm(option.applied).then(() => setAsking(false))}
              disabled={working}
              data-testid={`${testId}-confirm`}
            >
              {t("sanctionConfirm")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)} disabled={working}>
              {t("sanctionCancel")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
