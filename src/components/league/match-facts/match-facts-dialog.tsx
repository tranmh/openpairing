"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { TimeZoneNote } from "./time-zone-note";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import type { MatchFactsJson } from "@/lib/league/match-facts";
import { matchFactsFormSchema, type MatchFactsFormValues } from "@/lib/validations/match-facts";
import { patchMatchFacts, type VenueOption } from "./match-facts-api";
import { factsFormDefaults, factsPatchFromForm } from "./match-facts-logic";

export interface FactsDialogMatch {
  id: string;
  home: string;
  away: string | null;
  facts: MatchFactsJson | null;
  /** Every board between two players has a result: no postponement. */
  decided: boolean;
}

/**
 * Date, venue and remarks of one team match (docs/plans/team-leagues.md,
 * Phase 3). An empty date / venue = the round's match day / the central or
 * home club's venue. "Postponement" keeps the original date and applies the
 * division's rules — an explained block the director may accept.
 */
export function MatchFactsDialog({
  tournamentId,
  match,
  venues,
  onClose,
  onSaved,
}: {
  tournamentId: string;
  match: FactsDialogMatch | null;
  venues: readonly VenueOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={match !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="match-facts-dialog">
        {match && <FactsBody key={match.id} tournamentId={tournamentId} match={match} venues={venues} onClose={onClose} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function FactsBody({
  tournamentId,
  match,
  venues,
  onClose,
  onSaved,
}: {
  tournamentId: string;
  match: FactsDialogMatch;
  venues: readonly VenueOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("matchFacts");
  const tc = useTranslations("common");
  const ids = useId();
  const blocked = useBlockedAction();
  const before = factsFormDefaults(match.facts);
  const {
    register,
    handleSubmit,
    control,
    formState: { isSubmitting },
  } = useForm<MatchFactsFormValues>({ resolver: zodResolver(matchFactsFormSchema), defaultValues: before });
  const postpone = useWatch({ control, name: "postpone" });

  async function onSubmit(values: MatchFactsFormValues) {
    if (values.postpone && !values.date) {
      toast.error(t("postponeNeedsDate"));
      return;
    }
    const body = factsPatchFromForm(values, before);
    await blocked.run((acks) => patchMatchFacts(tournamentId, match.id, body, acks), {
      onSuccess: () => {
        toast.success(t("saved"));
        onSaved();
        onClose();
      },
      onError: (res) => toast.error(res.error || t("saveFailed")),
    });
  }

  return (
    <>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <DialogHeader>
          <DialogTitle>{t("editTitle", { home: match.home, away: match.away ?? "—" })}</DialogTitle>
          <DialogDescription>{t("editDescription")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <label className="block" htmlFor={`${ids}-date`}>
              {t("date")}
              <input id={`${ids}-date`} type="date" className="bg-input" data-testid="facts-date" {...register("date")} />
            </label>
            <label className="block" htmlFor={`${ids}-time`}>
              {t("time")}
              <input id={`${ids}-time`} type="time" className="bg-input" data-testid="facts-time" {...register("time")} />
            </label>
          </div>
          <TimeZoneNote />
          <p className="text-xs text-muted-foreground">{t("dateHelp")}</p>
          {!match.decided && match.away !== null && (
            <label className="flex items-start gap-2" htmlFor={`${ids}-postpone`}>
              <input id={`${ids}-postpone`} type="checkbox" className="mt-1" data-testid="facts-postpone" {...register("postpone")} />
              <span>
                {t("postponeCheckbox")}
                {postpone && <span className="block text-xs text-muted-foreground">{t("postponeHelp")}</span>}
              </span>
            </label>
          )}
          <label className="block" htmlFor={`${ids}-venue`}>
            {t("venue")}
            <select id={`${ids}-venue`} className="bg-input" data-testid="facts-venue" {...register("venueId")}>
              <option value="">{t("venueDefault")}</option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.clubName}: {v.name} ({t("venueNumber", { number: v.number })})
                </option>
              ))}
            </select>
          </label>
          <label className="block" htmlFor={`${ids}-club`}>
            {t("clubRemark")}
            <textarea id={`${ids}-club`} rows={2} className="bg-input" data-testid="facts-club-remark" {...register("clubRemark")} />
          </label>
          <label className="block" htmlFor={`${ids}-director`}>
            {t("directorRemark")}
            <textarea id={`${ids}-director`} rows={2} className="bg-input" data-testid="facts-director-remark" {...register("directorRemark")} />
          </label>
          <p className="text-xs text-muted-foreground" data-testid="facts-remarks-help">{t("remarksPublic")}</p>
        </div>
        <DialogFooter className="mt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={isSubmitting || blocked.working} data-testid="facts-save">
            {tc("save")}
          </Button>
        </DialogFooter>
      </form>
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
