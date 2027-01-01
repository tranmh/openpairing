"use client";

import { resolutionLabel } from "@/lib/league/dispute-resolution";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { CaptainMatchView } from "@/lib/league/captain-view";
import { choicesOf, submitEntries } from "@/components/league/lineups/lineup-logic";
import { FindingsList } from "@/components/league/lineups/findings-list";
import { answerCaptainPostponement, requestCaptainPostponement, sendCaptainReport, submitCaptainLineup } from "./captain-api";
import { RESULT_CHOICES, TONE_CLASS, disputeBody, enterBody, initialResult, reportTone } from "./captain-logic";

/**
 * One match as a team official sees it (docs/plans/team-leagues.md,
 * Phase 5): the report (enter the results, confirm or dispute the other
 * side's entry), the team's lineup, the opponent's lineup as the division
 * releases it, the postponement requests and the trail. Every change reloads
 * the server page (`router.refresh`).
 */
export function CaptainMatch({ teamId, view }: { teamId: string; view: CaptainMatchView }) {
  const t = useTranslations("captain");
  const { match, report } = view;
  const acting = report.role !== "MAIL_RECIPIENT";
  return (
    <div className="space-y-6" data-testid="captain-match">
      <section className="bg-form-card" aria-labelledby="captain-report">
        <h2 id="captain-report" className="flex flex-wrap items-center gap-2">
          {t("reportTitle")}
          <span className={`rounded border px-2 py-0.5 text-xs ${TONE_CLASS[reportTone(report.status)]}`} data-testid="captain-report-status">
            {t(`status.${report.status}`)}
          </span>
          {report.late && (
            <span className="rounded border border-amber-400 px-2 py-0.5 text-xs" data-testid="captain-report-late">
              {t("late")}
            </span>
          )}
        </h2>
        <ReportFacts view={view} />
        {view.boards.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="captain-no-boards">
            {match.away ? t("noBoards") : t("bye")}
          </p>
        ) : report.allowed.includes("enter") ? (
          <EnterForm teamId={teamId} view={view} />
        ) : (
          <BoardsTable view={view} />
        )}
        {(report.allowed.includes("confirm") || report.allowed.includes("dispute")) && <ConfirmOrDispute teamId={teamId} view={view} />}
        {!acting && <p className="text-xs text-muted-foreground">{t("mailRecipientOnly")}</p>}
        <Disputes view={view} />
        <Trail view={view} />
      </section>
      {view.lineup && <LineupSection teamId={teamId} view={view} canEdit={acting} />}
      <Postponements teamId={teamId} view={view} canAct={acting} />
    </div>
  );
}

function ReportFacts({ view }: { view: CaptainMatchView }) {
  const t = useTranslations("captain");
  const format = useFormat();
  const { report } = view;
  const at = (iso: string | null) => (iso ? format.dateTime(iso) : "");
  return (
    <ul className="mb-3 space-y-0.5 text-sm text-muted-foreground">
      {report.reportedAt && (
        <li data-testid="captain-reported">
          {t("reportedBy", { name: report.reportedBy ?? "—", side: report.reportedSide ? t(`side.${report.reportedSide}`) : "—", at: at(report.reportedAt) })}
        </li>
      )}
      {report.confirmedAt &&
        (report.confirmedByRule ? (
          // League WTO port, phase 4 (report mode DIRECT, SVW WTO § 13 (1) e): the entry counts as reported.
          <li data-testid="captain-confirmed-by-rule">{t("confirmedByRule", { at: at(report.confirmedAt) })}</li>
        ) : (
          <li>{t("confirmedBy", { name: report.confirmedBy ?? "—", at: at(report.confirmedAt) })}</li>
        ))}
      {report.approvedAt && <li>{t("approvedBy", { name: report.approvedBy ?? "—", at: at(report.approvedAt) })}</li>}
      {report.windowEndsAt && <li>{t("windowEndsAt", { at: at(report.windowEndsAt) })}</li>}
      {report.status === "DISPUTED" && <li data-testid="captain-disputed-note">{t("disputedNote")}</li>}
      {report.status === "ENTERED" && report.reportedSide === view.match.side && (
        <li>{view.division.reportMode === "DIRECTOR" ? t("awaitsDirector") : t("awaitsOther")}</li>
      )}
    </ul>
  );
}

/** A board's two players, white first, each with the team they play for. */
function boardNames(view: CaptainMatchView, b: CaptainMatchView["boards"][number]) {
  const home = view.match.home.name;
  const away = view.match.away?.name ?? "";
  const whiteTeam = b.whiteIsHome === false ? away : home;
  const blackTeam = b.whiteIsHome === false ? home : away;
  return { white: `${b.white ?? "—"} (${whiteTeam})`, black: `${b.black ?? "—"} (${blackTeam})` };
}

function BoardsTable({ view }: { view: CaptainMatchView }) {
  const t = useTranslations("captain");
  return (
    <table className="w-full text-sm" data-testid="captain-boards">
      <thead>
        <tr className="text-left text-muted-foreground">
          <th className="w-12 py-1">{t("board")}</th>
          <th className="py-1">{t("white")}</th>
          <th className="py-1">{t("black")}</th>
          <th className="py-1">{t("result")}</th>
        </tr>
      </thead>
      <tbody>
        {view.boards.map((b) => {
          const n = boardNames(view, b);
          return (
            <tr key={b.id} className="border-t">
              <td className="py-1 font-mono">{b.boardNumber}</td>
              <td className="py-1">{n.white}</td>
              <td className="py-1">{n.black}</td>
              <td className="py-1">
                {t(`resultValue.${b.result}`)}
                {b.officialResult && <span className="ml-2 text-xs">({t("official", { result: t(`resultValue.${b.officialResult}`) })})</span>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const resultsSchema = z.object({ results: z.record(z.string(), z.string()) });

function EnterForm({ teamId, view }: { teamId: string; view: CaptainMatchView }) {
  const t = useTranslations("captain");
  const router = useRouter();
  const ids = useId();
  const { control, handleSubmit, formState } = useForm<z.infer<typeof resultsSchema>>({
    resolver: zodResolver(resultsSchema),
    defaultValues: { results: Object.fromEntries(view.boards.map((b) => [b.id, initialResult(b.result)])) },
  });

  async function onSubmit(v: z.infer<typeof resultsSchema>) {
    const body = enterBody(view.boards, v.results);
    if (!body) {
      toast.error(t("everyBoard"));
      return;
    }
    const r = await sendCaptainReport(teamId, view.match.id, body);
    if (!r.ok) {
      toast.error(r.error || t("saveFailed"));
      return;
    }
    toast.success(r.data.late ? t("enteredLate") : t("entered"));
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-2" data-testid="captain-enter-form">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="w-12 py-1">{t("board")}</th>
            <th className="py-1">{t("white")}</th>
            <th className="py-1">{t("black")}</th>
            <th className="py-1">{t("result")}</th>
          </tr>
        </thead>
        <tbody>
          {view.boards.map((b) => {
            const n = boardNames(view, b);
            return (
              <tr key={b.id} className="border-t">
                <td className="py-1 font-mono">
                  <label htmlFor={`${ids}-${b.id}`}>{b.boardNumber}</label>
                </td>
                <td className="py-1">{n.white}</td>
                <td className="py-1">{n.black}</td>
                <td className="py-1">
                  <Controller
                    control={control}
                    name={`results.${b.id}`}
                    render={({ field }) => (
                      <select
                        id={`${ids}-${b.id}`}
                        className="h-8 rounded border bg-background px-2"
                        value={field.value ?? ""}
                        onChange={field.onChange}
                        data-testid={`captain-result-${b.boardNumber}`}
                      >
                        <option value="">{t("chooseResult")}</option>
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
            );
          })}
        </tbody>
      </table>
      <div className="flex justify-end">
        <Button type="submit" disabled={formState.isSubmitting} data-testid="captain-enter">
          {view.report.status === "ENTERED" ? t("correctEntry") : t("enterResults")}
        </Button>
      </div>
    </form>
  );
}

const disputeSchema = z.object({ reason: z.string().trim().min(1).max(2000), claims: z.record(z.string(), z.string()) });

function ConfirmOrDispute({ teamId, view }: { teamId: string; view: CaptainMatchView }) {
  const t = useTranslations("captain");
  const router = useRouter();
  const ids = useId();
  const [disputing, setDisputing] = useState(false);
  const [busy, setBusy] = useState(false);
  const canConfirm = view.report.allowed.includes("confirm");
  const { control, register, handleSubmit, formState } = useForm<z.infer<typeof disputeSchema>>({
    resolver: zodResolver(disputeSchema),
    defaultValues: { reason: "", claims: Object.fromEntries(view.boards.map((b) => [b.id, initialResult(b.result)])) },
  });

  async function confirm() {
    setBusy(true);
    const r = await sendCaptainReport(teamId, view.match.id, { action: "confirm" });
    setBusy(false);
    if (!r.ok) {
      toast.error(r.error || t("saveFailed"));
      return;
    }
    toast.success(t("confirmed"));
    router.refresh();
  }

  async function onDispute(v: z.infer<typeof disputeSchema>) {
    const body = disputeBody(view.boards, v.claims, v.reason);
    if (!body) {
      toast.error(t("disputeNeedsChange"));
      return;
    }
    const r = await sendCaptainReport(teamId, view.match.id, body);
    if (!r.ok) {
      toast.error(r.error || t("saveFailed"));
      return;
    }
    toast.success(t("disputed"));
    router.refresh();
  }

  return (
    <div className="mt-3 space-y-2" data-testid="captain-confirm-panel">
      {/* League WTO port, phase 4: DIRECT / DIRECTOR — nothing to confirm, a dispute stays possible. */}
      <p className="text-sm">{canConfirm ? t("confirmQuestion") : t(view.division.reportMode === "DIRECTOR" ? "disputeQuestionDirector" : "disputeQuestion")}</p>
      <div className="flex flex-wrap gap-2">
        {canConfirm && (
          <Button type="button" disabled={busy} onClick={() => void confirm()} data-testid="captain-confirm">
            {t("confirm")}
          </Button>
        )}
        <Button type="button" variant="outline" onClick={() => setDisputing((d) => !d)} data-testid="captain-dispute-open">
          {t("dispute")}
        </Button>
      </div>
      {disputing && (
        <form onSubmit={handleSubmit(onDispute)} className="space-y-2 rounded border p-3" data-testid="captain-dispute-form">
          <p className="text-xs text-muted-foreground">{t("disputeHelp")}</p>
          {view.boards.map((b) => (
            <div key={b.id} className="flex items-center gap-2 text-sm">
              <label htmlFor={`${ids}-c-${b.id}`} className="w-24">
                {t("boardN", { board: b.boardNumber })}
              </label>
              <Controller
                control={control}
                name={`claims.${b.id}`}
                render={({ field }) => (
                  <select id={`${ids}-c-${b.id}`} className="h-8 rounded border bg-background px-2" value={field.value ?? ""} onChange={field.onChange} data-testid={`captain-claim-${b.boardNumber}`}>
                    {RESULT_CHOICES.map((r) => (
                      <option key={r} value={r}>
                        {t(`resultValue.${r}`)}
                      </option>
                    ))}
                  </select>
                )}
              />
            </div>
          ))}
          <label htmlFor={`${ids}-reason`} className="block text-sm font-medium">
            {t("disputeReason")}
          </label>
          <textarea id={`${ids}-reason`} className="w-full rounded border bg-background p-2 text-sm" rows={3} {...register("reason")} data-testid="captain-dispute-reason" />
          {formState.errors.reason && <p className="text-xs text-red-700">{t("disputeReasonRequired")}</p>}
          <div className="flex justify-end">
            <Button type="submit" variant="destructive" disabled={formState.isSubmitting} data-testid="captain-dispute-send">
              {t("sendDispute")}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

function Disputes({ view }: { view: CaptainMatchView }) {
  const t = useTranslations("captain");
  const td = useTranslations("disputes");
  if (view.disputes.length === 0) return null;
  const boardOf = (id: string | null) => view.boards.find((b) => b.id === id)?.boardNumber ?? "?";
  return (
    <div className="mt-3" data-testid="captain-disputes">
      <p className="text-sm font-medium">{t("disputesTitle")}</p>
      <ul className="list-disc pl-5 text-sm">
        {view.disputes.map((d) => (
          <li key={d.id}>
            {t("disputeLine", {
              board: boardOf(d.boardPairingId),
              result: t(`resultValue.${d.claimedResult}`),
              side: d.raisedBySide ? t(`side.${d.raisedBySide}`) : "—",
              status: t(`disputeStatus.${d.status}`),
            })}
            {d.reason ? ` — ${d.reason}` : ""}
            {d.resolution ? ` (${td("resolution")}: ${resolutionLabel(d.resolution, td)})` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The trail of the match report: who entered, confirmed, disputed, approved, corrected, set an official score. */
export function Trail({ view }: { view: Pick<CaptainMatchView, "trail"> }) {
  const t = useTranslations("captain");
  const format = useFormat();
  if (view.trail.length === 0) return null;
  return (
    <div className="mt-3" data-testid="report-trail">
      <p className="text-sm font-medium">{t("trailTitle")}</p>
      <ol className="space-y-0.5 text-xs text-muted-foreground">
        {view.trail.map((e, i) => (
          <li key={i}>
            {format.dateTime(e.at)} — {t(`trail.${e.step}`, { name: e.by ?? "—" })}
            {e.side ? ` (${t(`side.${e.side}`)})` : ""}
            {e.late ? ` · ${t("late")}` : ""}
            {e.byRule ? ` · ${t("trailByRule")}` : ""}
          </li>
        ))}
      </ol>
    </div>
  );
}

const lineupSchema = z.object({ boards: z.array(z.string().max(80)).max(30) });

function LineupSection({ teamId, view, canEdit }: { teamId: string; view: CaptainMatchView; canEdit: boolean }) {
  const t = useTranslations("captain");
  const tl = useTranslations("lineups");
  const router = useRouter();
  const ids = useId();
  const lineup = view.lineup!;
  const own = lineup.own;
  // Review M4: once the other side's lineup is in, only the director changes this one.
  const editable =
    canEdit && !lineup.bye && !lineup.tiebreakRound && !lineup.lockedForCaptain && lineup.lockedBoard === null && view.match.roundStatus !== "COMPLETED";
  const { control, handleSubmit, formState } = useForm<z.infer<typeof lineupSchema>>({
    resolver: zodResolver(lineupSchema),
    defaultValues: { boards: choicesOf(own, lineup.boardCount) },
  });

  async function onSubmit(v: z.infer<typeof lineupSchema>) {
    const r = await submitCaptainLineup(teamId, view.match.id, submitEntries(v.boards as Parameters<typeof submitEntries>[0]));
    if (!r.ok) {
      toast.error(r.error || t("saveFailed"));
      return;
    }
    if (r.data.openBlocks.length > 0) toast.warning(t("lineupOpenBlocks"));
    // League WTO port, phase 4 (violation mode WARN): saved, the boards built, the director told.
    else if ((r.data.findings ?? []).length > 0) toast.warning(t("lineupFindings"));
    else toast.success(r.data.boardsBuilt ? tl("savedBoards") : tl("saved"));
    router.refresh();
  }

  const openBlocks = own.lineup?.openBlocks ?? [];
  return (
    <section className="bg-form-card" aria-labelledby="captain-lineup">
      <h2 id="captain-lineup">{t("lineupTitle")}</h2>
      <p className="text-sm text-muted-foreground" data-testid="captain-boards-state">
        {lineup.boardsBuilt ? tl("boardsBuilt") : tl("boardsPending")}
      </p>
      {canEdit && lineup.lockedForCaptain && (
        <p className="text-sm text-muted-foreground" data-testid="captain-lineup-locked">
          {t("lineupLockedNote")}
        </p>
      )}
      {openBlocks.length > 0 && (
        <p className="rounded border border-amber-300 p-2 text-sm" data-testid="captain-open-blocks">
          {t("openBlocksNote", { rules: openBlocks.join(", ") })}
        </p>
      )}
      <FindingsList title={t("findingsOwn")} findings={own.lineup?.findings} testId="captain-findings-own" />
      <FindingsList title={t("findingsOpponent")} findings={lineup.opponent?.findings} testId="captain-findings-opponent" />
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-2" data-testid="captain-lineup-form">
        <table className="w-full text-sm">
          <tbody>
            {Array.from({ length: lineup.boardCount }, (_, i) => (
              <tr key={i} className="border-t">
                <td className="w-12 py-1 font-mono">
                  <label htmlFor={`${ids}-b${i}`}>{i + 1}</label>
                </td>
                <td className="py-1">
                  <Controller
                    control={control}
                    name={`boards.${i}`}
                    render={({ field }) => (
                      <select
                        id={`${ids}-b${i}`}
                        className="h-8 w-full rounded border bg-background px-2"
                        disabled={!editable}
                        value={field.value ?? ""}
                        onChange={field.onChange}
                        data-testid={`captain-lineup-board-${i + 1}`}
                      >
                        <option value="">{tl("empty")}</option>
                        {own.squad.map((e) => (
                          <option key={e.id} value={`s:${e.id}`}>
                            {`${e.rank}. ${e.name}`}
                          </option>
                        ))}
                        {own.players.map((p) => (
                          <option key={p.id} value={`p:${p.id}`}>
                            {p.name}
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
        {editable && (
          <div className="flex justify-end">
            <Button type="submit" disabled={formState.isSubmitting} data-testid="captain-lineup-save">
              {tl("save")}
            </Button>
          </div>
        )}
      </form>
      {lineup.opponent && (
        <div className="mt-3" data-testid="captain-opponent-lineup">
          <p className="text-sm font-medium">{t("opponentLineup", { team: lineup.opponent.team.name })}</p>
          {lineup.opponent.entries ? (
            <ol className="list-decimal pl-5 text-sm">
              {lineup.opponent.entries.map((e) => (
                <li key={e.board} value={e.board}>
                  {e.name}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground" data-testid="captain-opponent-hidden">
              {lineup.opponent.submitted ? t("opponentHidden") : t("opponentNotYet")}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

const postponeSchema = z.object({ proposedAt: z.string().min(1), reason: z.string().max(500) });

function Postponements({ teamId, view, canAct }: { teamId: string; view: CaptainMatchView; canAct: boolean }) {
  const t = useTranslations("captain");
  const format = useFormat();
  const router = useRouter();
  const ids = useId();
  const { register, handleSubmit, formState, reset } = useForm<z.infer<typeof postponeSchema>>({
    resolver: zodResolver(postponeSchema),
    defaultValues: { proposedAt: "", reason: "" },
  });
  if (!view.match.away) return null;
  const ownTeam = view.match.side === "HOME" ? view.match.home.id : view.match.away.id;

  async function onRequest(v: z.infer<typeof postponeSchema>) {
    const r = await requestCaptainPostponement(teamId, view.match.id, { proposedAt: new Date(v.proposedAt).toISOString(), reason: v.reason || undefined });
    if (!r.ok) {
      toast.error(r.error || t("saveFailed"));
      return;
    }
    toast.success(t("postponementRequested"));
    reset();
    router.refresh();
  }

  async function answer(requestId: string, action: "consent" | "decline" | "withdraw") {
    const r = await answerCaptainPostponement(teamId, view.match.id, requestId, { action });
    if (!r.ok) {
      toast.error(r.error || t("saveFailed"));
      return;
    }
    toast.success(t(`postponementAnswered.${action}`));
    router.refresh();
  }

  const open = view.postponements.some((p) => p.status === "REQUESTED" || p.status === "CONSENTED" || p.status === "DECLINED");
  return (
    <section className="bg-form-card" aria-labelledby="captain-postpone">
      <h2 id="captain-postpone">{t("postponementsTitle")}</h2>
      {view.postponements.length === 0 && <p className="text-sm text-muted-foreground">{t("noPostponements")}</p>}
      <ul className="space-y-1 text-sm" data-testid="captain-postponements">
        {view.postponements.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2">
            <span>
              {t("postponementLine", { at: format.dateTime(p.proposedAt), status: t(`postponementStatus.${p.status}`) })}
            </span>
            {canAct && p.status === "REQUESTED" && p.requestedByTeamId !== ownTeam && (
              <>
                <Button type="button" size="sm" onClick={() => void answer(p.id, "consent")} data-testid="captain-postpone-consent">
                  {t("consent")}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => void answer(p.id, "decline")}>
                  {t("decline")}
                </Button>
              </>
            )}
            {canAct && p.requestedByTeamId === ownTeam && (p.status === "REQUESTED" || p.status === "CONSENTED" || p.status === "DECLINED") && (
              <Button type="button" size="sm" variant="ghost" onClick={() => void answer(p.id, "withdraw")}>
                {t("withdraw")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {canAct && !open && view.match.roundStatus !== "COMPLETED" && (
        <form onSubmit={handleSubmit(onRequest)} className="mt-2 flex flex-wrap items-end gap-2" data-testid="captain-postpone-form">
          <div>
            <label htmlFor={`${ids}-at`} className="block text-xs">
              {t("proposedAt")}
            </label>
            <input id={`${ids}-at`} type="datetime-local" className="h-8 rounded border bg-background px-2 text-sm" {...register("proposedAt")} />
          </div>
          <div className="flex-1">
            <label htmlFor={`${ids}-reason`} className="block text-xs">
              {t("postponeReason")}
            </label>
            <input id={`${ids}-reason`} className="h-8 w-full rounded border bg-background px-2 text-sm" {...register("reason")} />
          </div>
          <Button type="submit" size="sm" disabled={formState.isSubmitting}>
            {t("requestPostponement")}
          </Button>
        </form>
      )}
    </section>
  );
}
