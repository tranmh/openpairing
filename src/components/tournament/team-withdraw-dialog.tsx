"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  initialWithdrawalChoice,
  initialWithdrawalRound,
  withdrawalBody,
  withdrawalSubmittable,
  type WithdrawalChoice,
} from "./team-withdraw-logic";

export interface WithdrawDialogTeam {
  id: string;
  name: string;
  /** The stored round (`Team.withdrawnAfterRound`); null = inferred. */
  withdrawnAfterRound?: number | null;
}

/**
 * Withdraw a team, or correct the round of a withdrawn one (Phase 2b, review
 * finding 2). The director chooses whether a round is stored — the results
 * up to it stand (SVW WTO § 8 (2)) — or none, so the tables infer the cutoff
 * from the team's last appearance (the default outside a league). A league
 * division pre-fills the team's last decided round but asks for the choice.
 * Pure decisions in `team-withdraw-logic.ts`.
 */
export function TeamWithdrawDialog({
  team,
  mode,
  league,
  maxRound,
  latestCompletedRound,
  suggestedRound,
  onSubmit,
  onClose,
}: {
  team: WithdrawDialogTeam | null;
  mode: "withdraw" | "correct";
  league: boolean;
  /** The tournament's rounds (planned, or written if more). */
  maxRound: number;
  latestCompletedRound: number;
  /** League: the team's last round with a decided match. */
  suggestedRound?: number | null;
  onSubmit: (body: { active?: false; withdrawnAfterRound?: number | null }) => Promise<boolean>;
  onClose: () => void;
}) {
  return (
    <Dialog open={team !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="team-withdraw-dialog">
        {team && (
          <WithdrawForm
            key={`${team.id}:${mode}`}
            team={team}
            mode={mode}
            league={league}
            maxRound={maxRound}
            latestCompletedRound={latestCompletedRound}
            suggestedRound={suggestedRound}
            onSubmit={onSubmit}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function WithdrawForm({
  team,
  mode,
  league,
  maxRound,
  latestCompletedRound,
  suggestedRound,
  onSubmit,
  onClose,
}: {
  team: WithdrawDialogTeam;
  mode: "withdraw" | "correct";
  league: boolean;
  maxRound: number;
  latestCompletedRound: number;
  suggestedRound?: number | null;
  onSubmit: (body: { active?: false; withdrawnAfterRound?: number | null }) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const ids = useId();
  const stored = team.withdrawnAfterRound;
  const [choice, setChoice] = useState<WithdrawalChoice | null>(initialWithdrawalChoice({ league, stored }));
  const [round, setRound] = useState<string>(
    String(initialWithdrawalRound({ stored, suggested: suggestedRound, latestCompleted: latestCompletedRound })),
  );
  const [busy, setBusy] = useState(false);
  const roundNumber = round.trim() === "" ? Number.NaN : Number(round);
  const ready = withdrawalSubmittable(choice, roundNumber, maxRound);
  const roundInvalid = choice === "round" && !ready;

  async function submit() {
    if (!choice || !ready) return;
    setBusy(true);
    const ok = await onSubmit(withdrawalBody(mode, choice, roundNumber));
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <div className="space-y-3">
      <DialogHeader>
        <DialogTitle>{mode === "withdraw" ? t("withdraw") : t("withdrawalRound.correctTitle", { name: team.name })}</DialogTitle>
        <DialogDescription>
          {mode === "withdraw" ? t("withdrawConfirm", { name: team.name }) : t("withdrawalRound.correctHelp")}
        </DialogDescription>
      </DialogHeader>
      <fieldset className="space-y-2" aria-describedby={`${ids}-help`}>
        <legend className="text-sm font-medium">{t("withdrawalRound.legend")}</legend>
        <p id={`${ids}-help`} className="text-xs text-muted-foreground">
          {league ? t("withdrawalRound.helpLeague") : t("withdrawalRound.help")}
        </p>
        {league && (
          <p className="text-xs text-muted-foreground" data-testid="team-withdraw-treatment-help">
            {t("withdrawalTreatment.help")}
          </p>
        )}
        <label className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            name={`${ids}-choice`}
            value="infer"
            checked={choice === "infer"}
            onChange={() => setChoice("infer")}
            data-testid="team-withdraw-infer"
          />
          <span>
            {t("withdrawalRound.infer")}
            <span className="block text-xs text-muted-foreground">{t("withdrawalRound.inferHelp")}</span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            name={`${ids}-choice`}
            value="round"
            checked={choice === "round"}
            onChange={() => setChoice("round")}
            data-testid="team-withdraw-named"
          />
          <span>
            {t("withdrawalRound.named")}
            <span className="block text-xs text-muted-foreground">{t("withdrawalRound.namedHelp")}</span>
          </span>
        </label>
        <label className="block text-xs" htmlFor={`${ids}-round`}>
          {t("withdrawalRound.roundLabel", { max: maxRound })}
          <input
            id={`${ids}-round`}
            className="bg-input"
            inputMode="numeric"
            value={round}
            disabled={choice !== "round"}
            onChange={(e) => setRound(e.target.value)}
            aria-invalid={roundInvalid ? true : undefined}
            aria-describedby={roundInvalid ? `${ids}-round-error` : undefined}
            data-testid="team-withdraw-round"
          />
        </label>
        {roundInvalid && (
          <small id={`${ids}-round-error`} role="alert" style={{ color: "var(--bg-err)" }}>
            {t("withdrawalRound.roundInvalid", { max: maxRound })}
          </small>
        )}
        {choice === null && (
          <p className="text-xs text-muted-foreground" data-testid="team-withdraw-choose">
            {t("withdrawalRound.chooseRequired")}
          </p>
        )}
      </fieldset>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          {tc("cancel")}
        </Button>
        <Button type="button" onClick={() => void submit()} disabled={!ready || busy} data-testid="team-withdraw-submit">
          {mode === "withdraw" ? t("withdraw") : tc("save")}
        </Button>
      </DialogFooter>
    </div>
  );
}
