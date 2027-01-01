"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import type { MatchLineupsJson } from "@/lib/league/lineup-route";
import { lineupRuleOfBlock, type LineupSideKey, type LineupViolation } from "@/lib/league/lineup-rules";
import { officialFindingsJson, readFindings } from "@/lib/league/lineup-findings";
import { FindingsList } from "./findings-list";
import { loadLineups, submitLineup, withdrawLineup } from "./lineup-api";
import { choicesOf, draftViolations, openCrossTeamViolations, submitEntries, violationBoards, type LineupSideJson } from "./lineup-logic";

const formSchema = z.object({ boards: z.array(z.string().max(80)).max(30) });
type FormValues = z.infer<typeof formSchema>;

/**
 * The lineups of one league match (docs/plans/team-leagues.md, Phase 4):
 * per side one choice per board — a squad entry of the club (rank, team,
 * guest, approval, appearances this season) or a player of the team — with
 * the division's single-team rules checked while choosing; saving runs every
 * rule on the server, whose explained blocks the director accepts. When both
 * sides are in, the match's boards are built from them. Offline (the
 * binary) the cross-team rules wait for the server: a notice says so.
 */
export function LineupDialog({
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
  /** A lineup was saved or withdrawn: the round's boards may have changed. */
  onSaved: () => void;
}) {
  return (
    <Dialog open={match !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="lineup-dialog" className="max-w-3xl max-h-[90vh] overflow-y-auto">
        {match && <LineupBody key={match.id} tournamentId={tournamentId} match={match} readOnly={readOnly} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function LineupBody({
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
  const t = useTranslations("lineups");
  const [json, setJson] = useState<MatchLineupsJson | null>(null);
  const [side, setSide] = useState<LineupSideKey>("home");

  useEffect(() => {
    let live = true;
    void loadLineups(tournamentId, match.id).then((r) => {
      if (!live) return;
      if (r.ok) setJson(r.data);
      else toast.error(r.error || t("loadFailed"));
    });
    return () => {
      live = false;
    };
  }, [tournamentId, match.id, t]);

  const current = json?.[side] ?? null;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("title", { home: match.home, away: match.away ?? "—" })}</DialogTitle>
        <DialogDescription>{t("description")}</DialogDescription>
      </DialogHeader>
      {json === null ? (
        <p className="text-sm text-muted-foreground">{t("loading")}</p>
      ) : (
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("sides")}>
            {(["home", "away"] as const).map((s) =>
              json[s] ? (
                <Button
                  key={s}
                  type="button"
                  size="sm"
                  role="tab"
                  aria-selected={side === s}
                  variant={side === s ? "default" : "outline"}
                  onClick={() => setSide(s)}
                  data-testid={`lineup-side-${s}`}
                >
                  {json[s]!.team.name}
                  {json[s]!.lineup ? ` ✓` : ""}
                </Button>
              ) : null,
            )}
          </div>
          {json.crossTeamScope === "division" && (
            <p className="rounded border border-amber-300 bg-amber-50 p-2 text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="lineup-offline-notice">
              {t("crossTeamOffline")}
            </p>
          )}
          {json.lockedBoard !== null && <p className="text-muted-foreground">{t("locked", { board: json.lockedBoard })}</p>}
          <p className="text-muted-foreground" data-testid="lineup-boards-state">
            {json.boardsBuilt ? t("boardsBuilt") : t("boardsPending")}
          </p>
          {current && (
            <SideForm
              key={`${side}:${current.lineup?.submittedAt ?? "new"}`}
              tournamentId={tournamentId}
              matchId={match.id}
              json={json}
              side={side}
              data={current}
              readOnly={readOnly || json.lockedBoard !== null || json.roundStatus === "COMPLETED"}
              onSaved={(next) => {
                setJson(next);
                onSaved();
              }}
            />
          )}
        </div>
      )}
    </>
  );
}

function SideForm({
  tournamentId,
  matchId,
  json,
  side,
  data,
  readOnly,
  onSaved,
}: {
  tournamentId: string;
  matchId: string;
  json: MatchLineupsJson;
  side: LineupSideKey;
  data: LineupSideJson;
  readOnly: boolean;
  onSaved: (next: MatchLineupsJson) => void;
}) {
  const t = useTranslations("lineups");
  const format = useFormat();
  const ids = useId();
  const blocked = useBlockedAction();
  const { control, handleSubmit, formState } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { boards: choicesOf(data, json.boardCount) },
  });
  const choices = useWatch({ control, name: "boards" }) ?? [];
  const draft = draftViolations(json, side, choices);
  const cross = openCrossTeamViolations(data);

  async function onSubmit(values: FormValues) {
    await blocked.run((acks) => submitLineup(tournamentId, matchId, side, submitEntries(values.boards), acks), {
      onSuccess: (next) => {
        toast.success(next.boardsBuilt ? t("savedBoards") : t("saved"));
        onSaved(next);
      },
      onError: (res) => toast.error(res.error || t("saveFailed")),
    });
  }

  async function onWithdraw() {
    const r = await withdrawLineup(tournamentId, matchId, side);
    if (r.ok) {
      toast.success(t("withdrawn"));
      onSaved(r.data);
    } else toast.error(r.error || t("saveFailed"));
  }

  const appearances = (e: LineupSideJson["squad"][number]) =>
    e.appearances.total > 0 ? t("appearances", { count: e.appearances.total }) : "";

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-3" data-testid={`lineup-form-${side}`}>
      {data.squadSource === "none" && <p className="text-muted-foreground">{t("noSquad")}</p>}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="w-16 py-1">{t("board")}</th>
            <th className="py-1">{t("player")}</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: json.boardCount }, (_, i) => (
            <tr key={i} className="border-t">
              <td className="py-1 font-mono">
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
                      disabled={readOnly}
                      value={field.value ?? ""}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      data-testid={`lineup-board-${i + 1}`}
                    >
                      <option value="">{t("empty")}</option>
                      {data.squad.length > 0 && (
                        <optgroup label={t("squadGroup")}>
                          {data.squad.map((e) => (
                            <option key={e.id} value={`s:${e.id}`}>
                              {[
                                `${e.rank}. ${e.name}`,
                                e.teamNumber !== null ? t("regularOf", { team: e.teamNumber }) : "",
                                e.reserveTeamNumber !== null ? t("reserveOf", { team: e.reserveTeamNumber }) : "",
                                e.teamNumber === null && e.reserveTeamNumber === null ? t("onNoTeam") : "",
                                e.isGuest ? t("guest") : "",
                                e.status !== "APPROVED" ? t(`status.${e.status}`) : "",
                                appearances(e),
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {data.players.length > 0 && (
                        <optgroup label={t("playersGroup")}>
                          {data.players.map((p) => (
                            <option key={p.id} value={`p:${p.id}`}>
                              {p.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  )}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ViolationList title={t("violationsDraft")} violations={draft} testId="lineup-violations" />
      {cross.length > 0 && <ViolationList title={t("violationsCross")} violations={cross} testId="lineup-cross-violations" />}
      {data.lineup && (
        <p className="text-xs text-muted-foreground">
          {t("submittedAt", { at: format.dateTime(data.lineup.submittedAt) })}
          {data.lineup.acceptedRules.length > 0 && ` · ${t("accepted", { rules: data.lineup.acceptedRules.map((r) => t(`rule.${r}`)).join(", ") })}`}
        </p>
      )}
      {data.lineup && (
        // League WTO port, phase 4: what the lineup broke (WARN: stored with the lineup, the boards built).
        <FindingsList title={t("findings.title")} findings={officialFindingsJson(readFindings(data.lineup.findings))} testId="lineup-findings" />
      )}
      {data.lineup && data.lineup.openBlocks.length > 0 && (
        // A captain's lineup that breaks a rule waits for the director (Phase 5): saving it here accepts the blocks.
        <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="lineup-open-blocks">
          {t("openBlocks", {
            rules: data.lineup.openBlocks.map((code) => { const rule = lineupRuleOfBlock(code); return rule ? t(`rule.${rule}`) : code; }).join(", "),
          })}
        </p>
      )}
      {!readOnly && (
        <div className="flex flex-wrap justify-end gap-2">
          {data.lineup && (
            <Button type="button" variant="outline" onClick={() => void onWithdraw()} data-testid="lineup-withdraw">
              {t("withdraw")}
            </Button>
          )}
          <Button type="submit" disabled={formState.isSubmitting || blocked.working} data-testid="lineup-save">
            {t("save")}
          </Button>
        </div>
      )}
      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={() => void blocked.accept()}
        onCancel={blocked.dismiss}
        onWorkaround={blocked.dismiss}
        actionIds={["changeLineup"]}
      />
    </form>
  );
}

function ViolationList({ title, violations, testId }: { title: string; violations: LineupViolation[]; testId: string }) {
  const t = useTranslations("lineups");
  if (violations.length === 0) return <p className="text-xs text-muted-foreground" data-testid={testId}>{t("noViolations")}</p>;
  return (
    <div className="rounded border border-amber-300 p-2" data-testid={testId}>
      <p className="font-medium">{title}</p>
      <ul className="list-disc pl-5">
        {violations.map((v, i) => {
          const boards = violationBoards(v);
          return (
            <li key={i}>
              {t(`rule.${v.rule}`)}
              {boards.length > 0 && ` — ${t("boards", { boards: boards.join(", ") })}`}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
