"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { TimeZoneNote } from "./time-zone-note";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { LEAGUE_TIME_ZONE } from "@/lib/league/match-facts";
import { isOpenPostponement, type PostponementAction } from "@/lib/league/postponement";
import { postponementFormSchema, type PostponementFormValues } from "@/lib/validations/match-facts";
import { actOnPostponement, loadPostponements, requestPostponement, type PostponementJson } from "./match-facts-api";
import { isoFromLocal } from "./match-facts-logic";

/** The actions a director takes on a request, by its status. */
function actionsFor(status: PostponementJson["status"]): PostponementAction[] {
  if (status === "REQUESTED") return ["consent", "decline", "approve", "refuse", "withdraw"];
  if (status === "CONSENTED" || status === "DECLINED") return ["approve", "refuse", "withdraw"];
  return [];
}

/**
 * The postponement requests of one team match (docs/plans/team-leagues.md,
 * Phase 3): the requests with their status, the director's answers
 * (record the opponent's consent, approve / refuse, withdraw) and a new
 * request. Approving moves the match; the explained blocks (no consent, the
 * division's rules) ask for the director's acceptance. Online only.
 */
export function PostponementDialog({
  tournamentId,
  match,
  onClose,
  onChanged,
}: {
  tournamentId: string;
  match: { id: string; home: string; away: string | null } | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <Dialog open={match !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="postponement-dialog" className="max-w-xl">
        {match && <PostponementBody key={match.id} tournamentId={tournamentId} match={match} onChanged={onChanged} />}
      </DialogContent>
    </Dialog>
  );
}

function PostponementBody({
  tournamentId,
  match,
  onChanged,
}: {
  tournamentId: string;
  match: { id: string; home: string; away: string | null };
  onChanged: () => void;
}) {
  const t = useTranslations("postponement");
  const format = useFormatter();
  const ids = useId();
  const blocked = useBlockedAction();
  const [requests, setRequests] = useState<PostponementJson[] | null>(null);
  const [note, setNote] = useState("");
  const when = (iso: string | null) =>
    iso ? format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short", timeZone: LEAGUE_TIME_ZONE }) : "—";

  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    void loadPostponements(tournamentId, match.id).then((r) => {
      if (!live) return;
      if (r.ok) setRequests(r.data);
      else toast.error(r.error || t("loadFailed"));
    });
    return () => {
      live = false;
    };
  }, [tournamentId, match.id, t, nonce]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { isSubmitting, errors },
  } = useForm<PostponementFormValues>({ resolver: zodResolver(postponementFormSchema), defaultValues: { date: "", time: "", reason: "" } });

  async function onRequest(values: PostponementFormValues) {
    const proposedAt = isoFromLocal(values.date, values.time);
    if (!proposedAt) return;
    const r = await requestPostponement(tournamentId, match.id, { proposedAt, reason: values.reason || null });
    if (!r.ok) {
      toast.error(r.error || t("failed"));
      return;
    }
    toast.success(t("submitted"));
    if (r.data.ruleBlocks.length > 0) toast.info(t("ruleWarning"));
    reset();
    reload();
    onChanged();
  }

  async function act(request: PostponementJson, action: PostponementAction) {
    await blocked.run((acks) => actOnPostponement(tournamentId, request.id, action, note || null, acks), {
      onSuccess: async () => {
        toast.success(t(`done.${action}`));
        setNote("");
        reload();
        onChanged();
      },
      onError: (res) => toast.error(res.error || t("failed")),
    });
  }

  const open = requests?.some((r) => isOpenPostponement(r.status)) ?? false;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("title", { home: match.home, away: match.away ?? "—" })}</DialogTitle>
        <DialogDescription>{t("description")}</DialogDescription>
      </DialogHeader>
      <div className="space-y-4 text-sm">
        {requests === null ? null : requests.length === 0 ? (
          <p className="text-muted-foreground">{t("none")}</p>
        ) : (
          <ul className="space-y-3" data-testid="postponement-list">
            {requests.map((r) => (
              <li key={r.id} className="rounded border p-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{t("fromTo", { from: when(r.previousAt), to: when(r.proposedAt) })}</span>
                  <span className="font-medium" data-testid="postponement-status">
                    {t(`status.${r.status}`)}
                  </span>
                </div>
                {r.reason && <p className="text-muted-foreground">{t("reasonShown", { reason: r.reason })}</p>}
                {actionsFor(r.status).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {actionsFor(r.status).map((action) => (
                      <Button
                        key={action}
                        size="sm"
                        variant={action === "approve" ? "default" : "outline"}
                        disabled={blocked.working}
                        onClick={() => void act(r, action)}
                        data-testid={`postponement-${action}`}
                      >
                        {t(`action.${action}`)}
                      </Button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {open && (
          <label className="block" htmlFor={`${ids}-note`}>
            {t("note")}
            <input id={`${ids}-note`} className="bg-input" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        )}
        {!open && match.away !== null && (
          <form onSubmit={handleSubmit(onRequest)} noValidate className="space-y-2 border-t pt-3">
            <p className="font-medium">{t("newRequest")}</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="block" htmlFor={`${ids}-date`}>
                {t("proposedDate")}
                <input id={`${ids}-date`} type="date" className="bg-input" aria-invalid={!!errors.date} data-testid="postponement-date" {...register("date")} />
              </label>
              <label className="block" htmlFor={`${ids}-time`}>
                {t("proposedTime")}
                <input id={`${ids}-time`} type="time" className="bg-input" {...register("time")} />
              </label>
            </div>
            <TimeZoneNote />
            {errors.date && <p className="text-xs text-destructive">{t("dateRequired")}</p>}
            <label className="block" htmlFor={`${ids}-reason`}>
              {t("reason")}
              <textarea id={`${ids}-reason`} rows={2} className="bg-input" {...register("reason")} />
            </label>
            <Button type="submit" disabled={isSubmitting} data-testid="postponement-submit">
              {t("submit")}
            </Button>
          </form>
        )}
      </div>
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
