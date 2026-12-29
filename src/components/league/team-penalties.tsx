"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "./confirm-dialog";
import type { TeamPenaltyView } from "@/lib/league/penalties";
import { teamPenaltyBody, teamPenaltyFormChecked, type TeamPenaltyFormValues } from "@/lib/validations/league";
import { deleteTeamPenalty, saveTeamPenalty } from "./league-api";

/**
 * The point deductions of a league division's teams (Phase 2b, finding P5):
 * the list with reason and decision date, and — for whoever may change the
 * tournament — add, edit and remove (`/api/tournaments/[id]/team-penalties`).
 * Every table that shows the division's standings takes them off and names
 * them in a footnote.
 */
export function TeamPenaltiesPanel({
  tournamentId,
  teams,
  penalties,
  readOnly,
}: {
  tournamentId: string;
  teams: readonly { id: string; name: string }[];
  penalties: readonly TeamPenaltyView[];
  readOnly: boolean;
}) {
  const t = useTranslations("league.penalties");
  const router = useRouter();
  const [editing, setEditing] = useState<TeamPenaltyView | "new" | null>(null);
  // The deduction a "Remove" asks about (a dialog, not window.confirm: review finding 15).
  const [removing, setRemoving] = useState<TeamPenaltyView | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function remove(p: TeamPenaltyView) {
    setDeleting(true);
    const r = await deleteTeamPenalty(tournamentId, p.id);
    setDeleting(false);
    if (!r.ok) {
      toast.error(r.error || t("failed"));
      return;
    }
    setRemoving(null);
    toast.success(t("deleted"));
    router.refresh();
  }

  return (
    <section className="space-y-2 rounded-md border p-3" data-testid="team-penalties" aria-labelledby="team-penalties-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="team-penalties-title" className="text-sm font-semibold">
          {t("title")}
        </h3>
        {!readOnly && teams.length > 0 && (
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing("new")} data-testid="team-penalty-add">
            + {t("add")}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t("help")}</p>
      {penalties.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="team-penalties-empty">
          {t("empty")}
        </p>
      ) : (
        <ul className="divide-y text-sm">
          {penalties.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid="team-penalty-row">
              <span>
                {t("line", {
                  team: p.teamName,
                  matchPoints: p.matchPoints,
                  boardPoints: p.boardPoints,
                  reason: p.reason,
                  date: isoDay(p.decidedOn),
                  round: p.fromRound ?? 0,
                })}
              </span>
              {!readOnly && (
                <span className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setEditing(p)}>
                    {t("edit")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setRemoving(p)} data-testid="team-penalty-remove">
                    {t("delete")}
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
          <DialogContent data-testid="team-penalty-dialog">
            {editing !== null && (
              <PenaltyForm
                key={editing === "new" ? "new" : editing.id}
                tournamentId={tournamentId}
                teams={teams}
                penalty={editing === "new" ? null : editing}
                onDone={() => {
                  setEditing(null);
                  router.refresh();
                }}
                onCancel={() => setEditing(null)}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
      {!readOnly && removing && (
        <ConfirmDialog
          open
          title={t("removeTitle")}
          description={t("confirmDelete", { team: removing.teamName })}
          confirmLabel={t("delete")}
          busy={deleting}
          destructive
          onConfirm={() => void remove(removing)}
          onCancel={() => setRemoving(null)}
          testId="team-penalty-remove-confirm"
        />
      )}
    </section>
  );
}

function PenaltyForm({
  tournamentId,
  teams,
  penalty,
  onDone,
  onCancel,
}: {
  tournamentId: string;
  teams: readonly { id: string; name: string }[];
  penalty: TeamPenaltyView | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("league.penalties");
  const tc = useTranslations("common");
  const ids = useId();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<TeamPenaltyFormValues, unknown, TeamPenaltyFormValues>({
    resolver: zodResolver(teamPenaltyFormChecked) as never,
    defaultValues: {
      teamId: penalty?.teamId ?? teams[0]?.id ?? "",
      matchPoints: penalty ? String(penalty.matchPoints) : "",
      boardPoints: penalty ? String(penalty.boardPoints) : "",
      reason: penalty?.reason ?? "",
      decidedOn: penalty ? isoDay(penalty.decidedOn) : new Date().toISOString().slice(0, 10),
      fromRound: penalty?.fromRound ? String(penalty.fromRound) : "",
    },
  });

  async function onSubmit(values: TeamPenaltyFormValues) {
    const r = await saveTeamPenalty(tournamentId, penalty?.id ?? null, teamPenaltyBody(values));
    if (!r.ok) {
      toast.error(r.error || t("failed"));
      return;
    }
    toast.success(t("saved"));
    onDone();
  }

  const error = (field: keyof TeamPenaltyFormValues, key: string) =>
    errors[field] ? (
      <small id={`${ids}-${field}-error`} role="alert" style={{ color: "var(--bg-err)" }} data-testid={`team-penalty-${field}-error`}>
        {t(key)}
      </small>
    ) : null;

  const field = (name: keyof TeamPenaltyFormValues, label: string, errorKey: string, props: Record<string, unknown> = {}) => (
    <label className="block text-xs" htmlFor={`${ids}-${name}`}>
      {label}
      <input
        id={`${ids}-${name}`}
        className="bg-input"
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={errors[name] ? `${ids}-${name}-error` : undefined}
        {...props}
        {...register(name)}
      />
      {error(name, errorKey)}
    </label>
  );

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
      <DialogHeader>
        <DialogTitle>{penalty ? t("editTitle") : t("addTitle")}</DialogTitle>
        <DialogDescription>{t("help")}</DialogDescription>
      </DialogHeader>
      <label className="block text-xs" htmlFor={`${ids}-teamId`}>
        {t("team")}
        <select id={`${ids}-teamId`} className="bg-input" {...register("teamId")} data-testid="team-penalty-team">
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {team.name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {field("matchPoints", t("matchPoints"), "invalidPoints", { inputMode: "decimal", "data-testid": "team-penalty-mp" })}
        {field("boardPoints", t("boardPoints"), "invalidPoints", { inputMode: "decimal", "data-testid": "team-penalty-bp" })}
      </div>
      {field("reason", t("reason"), "reasonRequired", { "data-testid": "team-penalty-reason" })}
      <div className="grid gap-3 sm:grid-cols-2">
        {field("decidedOn", t("decidedOn"), "invalidDate", { type: "date" })}
        {field("fromRound", t("fromRound"), "invalidRound", { inputMode: "numeric", placeholder: t("fromRoundAll") })}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
          {tc("cancel")}
        </Button>
        <Button type="submit" disabled={isSubmitting} data-testid="team-penalty-save">
          {isSubmitting ? tc("saving") : tc("save")}
        </Button>
      </DialogFooter>
    </form>
  );
}

function isoDay(d: string | Date): string {
  return typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
}
