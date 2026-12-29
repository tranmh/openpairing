"use client";

import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BlockedActionBody } from "@/components/blocks/blocked-action-dialog";
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import {
  NO_BYE,
  editOptions,
  entryClosedNotice,
  fideNarrowed,
  initialResult,
  parseEditValue,
  resultLabelKey,
  roundEditable,
  showsMissedRounds,
  takesMissedRounds,
  type LateEntryInfo,
  type LateEntryResult,
  type MissedRoundsEdit,
  type MissedRoundsSelection,
  type MissedRoundsState,
} from "./late-entry-logic";
import { useLateEntry } from "./use-late-entry";
import type { LateEntryEntity } from "./late-entry-api";

type Entity = "player" | "team";

/**
 * What adding a participant now means, shown in the add-player / add-team
 * sheet and the move dialog BEFORE the arbiter confirms
 * (docs/plans/arbiter-flexibility.md, Phase 4):
 * - Swiss (`byes` / `team-byes`): "Missed rounds", a labelled Select per
 *   completed round, preset to zero points; FIDE mode explains why only some
 *   values are offered; a round already paired is explained (notice);
 * - `not-paired` (round robin, WAM, knockout and their team forms): the
 *   notice — not paired automatically — with its ways out as links;
 * - `roster` (a player of a team tournament): a one-line hint.
 */
export function LateEntrySection({
  info,
  selection,
  onChoose,
  entity = "player",
  idPrefix,
}: {
  info: LateEntryInfo | null;
  selection: MissedRoundsSelection;
  onChoose: (roundNumber: number, result: LateEntryResult) => void;
  entity?: Entity;
  idPrefix: string;
}) {
  const tl = useTranslations("tournament");
  // A finished tournament takes no entry (F-A2): the explanation and its way
  // out, whatever the kind — before the start too (F-B10).
  const closed = entryClosedNotice(info);
  if (closed) return <LateEntryNotice notice={closed} />;
  if (!info || info.kind === "before-start") return null;

  if (info.kind === "roster") {
    return (
      <p className="rounded-md bg-muted px-3 py-2 text-xs text-foreground" data-testid="late-entry-roster">
        {tl("lateEntry.rosterHint")}
      </p>
    );
  }

  if (info.kind === "not-paired") {
    return info.notice ? <LateEntryNotice notice={info.notice} /> : null;
  }

  const fallback = initialResult(info);
  const items = Object.fromEntries(info.allowedResults.map((r) => [r, tl(resultLabelKey(r, entity))]));

  return (
    <>
      {showsMissedRounds(info) && (
        <fieldset className="space-y-3" data-testid="late-entry-section">
          <legend className="text-xs font-medium uppercase text-muted-foreground">
            {tl("lateEntry.sectionTitle")}
          </legend>
          <p className="text-xs text-muted-foreground">
            {entity === "team" ? tl("lateEntry.teamSectionHelp") : tl("lateEntry.sectionHelp")}
          </p>
          {info.completedRounds.map((roundNumber) => {
            const id = `${idPrefix}-missed-${roundNumber}`;
            return (
              <div key={roundNumber} className="grid grid-cols-[6rem_1fr] items-center gap-2">
                <Label htmlFor={id}>{tl("lateEntry.roundLabel", { round: roundNumber })}</Label>
                <Select
                  value={selection[roundNumber] ?? fallback}
                  onValueChange={(v) => {
                    if (v) onChoose(roundNumber, v as LateEntryResult);
                  }}
                  items={items}
                >
                  <SelectTrigger id={id} className="w-full" data-testid={`missed-round-${roundNumber}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {info.allowedResults.map((r) => (
                      <SelectItem key={r} value={r}>
                        {items[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            );
          })}
          {fideNarrowed(info) && (
            <p className="text-xs text-muted-foreground" data-testid="late-entry-fide-note">
              {tl("lateEntry.fideNote")}
            </p>
          )}
        </fieldset>
      )}
      {info.notice && <LateEntryNotice notice={info.notice} />}
    </>
  );
}

/**
 * The finished-tournament explanation (ENTRY_TOURNAMENT_COMPLETED) for a
 * place that offers an add without the add sheet's late-entry section: the
 * CSV import dialog, the registration approval buttons (F-B10). Loads
 * GET …/late-entry while `enabled`; renders nothing for an open tournament.
 */
export function EntryClosedNotice({
  tournamentId,
  entity,
  enabled,
}: {
  tournamentId: string;
  entity: LateEntryEntity;
  enabled: boolean;
}) {
  const { info } = useLateEntry(tournamentId, entity, enabled);
  const closed = entryClosedNotice(info);
  return closed ? <LateEntryNotice notice={closed} /> : null;
}

/**
 * An explained notice (not a refusal): the reason and the ways out as links.
 * Shown in the form before the add, and in the notice dialog after it.
 */
export function LateEntryNotice({ notice }: { notice: BlockPayload }) {
  const tl = useTranslations("tournament");
  return (
    <div
      role="note"
      className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
      data-testid={`late-entry-notice-${notice.code}`}
    >
      <p style={{ fontWeight: 600 }}>{tl("lateEntry.noticeTitle")}</p>
      <p data-testid="late-entry-notice-reason">{notice.reason}</p>
      <BlockedActionBody block={notice} working={false} onWorkaround={() => undefined} actionIds={[]} />
    </div>
  );
}

/**
 * After a successful add / move that answered a `notice`: what the arbiter
 * must know now (the participant WAS added) — the reason and the ways out as
 * links, closed with "OK". Never a bare toast: the ways out need a click
 * target. A sibling of BlockedActionDialog (same body), without "Cancel" /
 * "Accept" — nothing is refused.
 */
export function LateEntryNoticeDialog({ notice, onClose }: { notice: BlockPayload | null; onClose: () => void }) {
  const tl = useTranslations("tournament");
  if (!notice) return null;
  return (
    <AlertDialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-lg" data-testid="late-entry-notice-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{tl("lateEntry.noticeDialogTitle")}</AlertDialogTitle>
          <AlertDialogDescription data-testid="late-entry-notice-dialog-reason">{notice.reason}</AlertDialogDescription>
        </AlertDialogHeader>
        <BlockedActionBody block={notice} working={false} onWorkaround={() => undefined} actionIds={[]} />
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="late-entry-notice-ok">{tl("lateEntry.noticeOk")}</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * The missed rounds of an existing player / team (edit sheet): a Select per
 * completed round with "no bye" plus the allowed results; a round with a game
 * is shown read-only ("played"); its own save button sends only the changed
 * rounds. Only where the entrant takes missed rounds (Swiss).
 */
export function MissedRoundsEditor({
  state,
  edit,
  onChange,
  onSave,
  saving,
  dirty,
  entity = "player",
  idPrefix,
}: {
  state: MissedRoundsState | null;
  edit: MissedRoundsEdit;
  onChange: (roundNumber: number, result: LateEntryResult | null) => void;
  onSave: () => void;
  saving: boolean;
  dirty: boolean;
  entity?: Entity;
  idPrefix: string;
}) {
  const tl = useTranslations("tournament");
  const tc = useTranslations("common");
  if (!state || !takesMissedRounds(state.kind)) return null;

  return (
    <fieldset className="space-y-3" data-testid="missed-rounds-editor">
      <legend className="text-xs font-medium uppercase text-muted-foreground">{tl("lateEntry.sectionTitle")}</legend>
      {state.rounds.length === 0 ? (
        <p className="text-xs text-muted-foreground">{tl("lateEntry.editEmpty")}</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{tl("lateEntry.editHelp")}</p>
          {state.rounds.map((round) => {
            const id = `${idPrefix}-missed-edit-${round.roundNumber}`;
            if (!roundEditable(state, round)) {
              return (
                <div
                  key={round.roundNumber}
                  className="grid grid-cols-[6rem_1fr] items-center gap-2 text-sm"
                  data-testid={`missed-round-played-${round.roundNumber}`}
                >
                  <span className="font-medium">{tl("lateEntry.roundLabel", { round: round.roundNumber })}</span>
                  <span className="text-muted-foreground">
                    {round.hasGame ? tl("lateEntry.played") : tl(resultLabelKey(round.result, entity))}
                  </span>
                </div>
              );
            }
            const current = round.roundNumber in edit ? edit[round.roundNumber] : round.result;
            const options = editOptions(state, round.result);
            const items = Object.fromEntries(
              options.map((o) => [o ?? NO_BYE, tl(resultLabelKey(o, entity))]),
            );
            return (
              <div key={round.roundNumber} className="grid grid-cols-[6rem_1fr] items-center gap-2">
                <Label htmlFor={id}>{tl("lateEntry.roundLabel", { round: round.roundNumber })}</Label>
                <Select
                  value={current ?? NO_BYE}
                  onValueChange={(v) => onChange(round.roundNumber, parseEditValue(v as string | null))}
                  items={items}
                >
                  <SelectTrigger id={id} className="w-full" data-testid={`missed-round-edit-${round.roundNumber}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((o) => (
                      <SelectItem key={o ?? NO_BYE} value={o ?? NO_BYE}>
                        {items[o ?? NO_BYE]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            );
          })}
          {fideNarrowed(state) && (
            <p className="text-xs text-muted-foreground">{tl("lateEntry.fideNote")}</p>
          )}
          {state.editable && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onSave}
              disabled={saving || !dirty}
              data-testid="missed-rounds-save"
            >
              {saving ? tc("saving") : tl("lateEntry.save")}
            </Button>
          )}
        </>
      )}
    </fieldset>
  );
}
