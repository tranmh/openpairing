"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowLeftRight } from "lucide-react";
import type { FideModeStatus } from "@/generated/prisma/client";
import {
  allowedConversionTargets,
  classifyConversionRounds,
  conversionTargets,
  defaultConversionTarget,
  formatRoundList,
  repairTarget,
} from "@/lib/tournament-conversion";
import {
  isKnockoutSystem,
  isRoundRobinSystem,
  isSwissSystem,
  isSystem,
} from "@/lib/tournament-types";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import {
  convertRequestBody,
  knockoutCutBounds,
  previewConversion,
  type ConvertRoundSummary,
} from "./convert-type-logic";
import { convertTournamentType } from "./convert-type-api";

interface ConvertTypeButtonProps {
  tournamentId: string;
  currentType: string;
  /** The tournament's rounds that left PENDING (status, and the WAM phase). */
  rounds?: ConvertRoundSummary[];
  /** Active players (teams for the team family). */
  activeEntrants?: number;
  fideMode?: FideModeStatus | null;
  /** `Tournament.rounds` today. */
  currentRounds?: number;
  /** WAM: players per group who are active or played (CONVERT_WAM_GROUPS_UNEVEN). */
  wamGroupSizes?: number[];
  /** WAM: the active players of each cut group, in group order (`loadWamCutGroups`). */
  wamCutGroups?: number[];
  /** An authored multi-stage pipeline. */
  multiStage?: boolean;
  /** Tooltip for the trigger (arbiter help text). */
  title?: string;
  /**
   * The system the single implicit stage paired the rounds with, when it
   * differs from the type (final review, the "Saturday state";
   * `implicitStageTypeMismatch`). The dialog then offers the stage family's
   * types: the tournament's own type repairs the stage, the stage's system
   * keeps every round and corrects the type.
   */
  pairedAs?: string | null;
  /** Open the dialog on the repair right away (`?convert=repair`, the STAGE_TYPE_MISMATCH workaround). */
  openRepair?: boolean;
}

/**
 * Converts the tournament into another type of its own family (individual:
 * Swiss / round-robin / WAM / knockout; team: Swiss / round-robin / knockout).
 * The arbiter picks the target in the confirmation dialog.
 *
 * After rounds were played (docs/plans/arbiter-flexibility.md, Phase 3) the
 * dialog states plainly, before confirming, which rounds are kept, which are
 * deleted, the new round count or knockout cut, and that a backup is taken
 * — or, when the change is not possible now, why and the ways out. The
 * request carries the acknowledgements of what the dialog showed; a block
 * the server meets anyway (the rounds changed meanwhile) opens the
 * BlockedActionDialog.
 */
export function ConvertTypeButton({
  tournamentId,
  currentType,
  rounds = [],
  activeEntrants = 0,
  fideMode = null,
  currentRounds = 0,
  wamGroupSizes = [],
  wamCutGroups,
  multiStage = false,
  title,
  pairedAs = null,
  openRepair = false,
}: ConvertTypeButtonProps) {
  const targets = pairedAs ? conversionTargets(currentType, pairedAs) : allowedConversionTargets(currentType);
  const [open, setOpen] = useState(openRepair && targets.length > 0);
  const [loading, setLoading] = useState(false);
  const [applyRecommendedTiebreaks, setApplyRecommendedTiebreaks] = useState(false);
  const [targetType, setTargetType] = useState<string>(
    () => repairTarget(currentType, pairedAs) ?? defaultConversionTarget(currentType) ?? targets[0] ?? "",
  );
  // Null: untouched — the planner's suggestion (total) / the default cut.
  const [totalInput, setTotalInput] = useState<string | null>(null);
  const [cutInput, setCutInput] = useState<string | null>(null);
  const selectId = useId();
  const totalId = useId();
  const cutId = useId();
  const tt = useTranslations("tournament");
  const tc2 = useTranslations("tournament.convert");
  const tType = useTranslations("tournamentType");
  const tBlocks = useTranslations("blocks");
  const tc = useTranslations("common");
  const router = useRouter();
  const blocked = useBlockedAction();

  const { started, kept, deleted } = classifyConversionRounds(rounds);
  // A pipeline before round 1 converts too: the server explains that its
  // stage plan is replaced (CONVERT_REPLACES_STAGE_PLAN) and asks to accept it.
  if (targets.length === 0) return null;
  const startedRounds = started.length > 0;
  const played = kept.length;

  const targetLabel = tType(targetType);
  const isKnockoutTarget = isKnockoutSystem(targetType);
  // The type takes the stage's system: every round stays, nothing is asked.
  const adopt = startedRounds && pairedAs !== null && targetType === pairedAs;
  const askTotal = !adopt && played > 0 && (isSwissSystem(targetType) || isRoundRobinSystem(targetType));
  const askCut = !adopt && played > 0 && isKnockoutTarget;
  const keptShown = adopt ? started : kept;
  const deletedShown = adopt ? [] : deleted;
  const parsedNumber = (value: string | null) => {
    if (value === null || value.trim() === "") return undefined;
    const n = Number(value);
    return Number.isFinite(n) ? n : Number.NaN;
  };
  // A WAM of several groups is cut per group: a multiple of the group count.
  const cutBounds = knockoutCutBounds(pairedAs ?? currentType, activeEntrants, wamCutGroups);
  const cutSize = askCut ? (parsedNumber(cutInput) ?? cutBounds.defaultCut) : undefined;

  const preview = previewConversion({
    tournamentId,
    currentType,
    target: targetType,
    rounds,
    activeEntrants,
    fideMode,
    stageCount: multiStage ? 2 : 1,
    currentRounds,
    totalRounds: askTotal ? parsedNumber(totalInput) : undefined,
    cutSize,
    wamGroupSizes,
    wamCutGroups,
    pairedAs,
  });
  const totalShown =
    totalInput ?? (preview.kind === "ready" && preview.totalRounds !== null ? String(preview.totalRounds) : "");
  const cutShown = cutInput ?? (cutSize !== undefined ? String(cutSize) : "");
  const canConfirm = preview.kind === "before-start" || preview.kind === "ready";

  async function handleConvert() {
    setLoading(true);
    try {
      const body = convertRequestBody(targetType, preview, { applyRecommendedTiebreaks });
      await blocked.run(
        (acks) => convertTournamentType(tournamentId, body, acks),
        {
          onSuccess: (data) => {
            if (data?.conversion?.transitionPending) toast.info(tc2("transitionPending"));
            else if (data?.conversion) toast.success(tc2("done"));
            router.refresh();
          },
          onError: (res) => {
            toast.error(res.body.error || tt("saveFailed"));
          },
        },
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogTrigger
          render={<Button variant="outline" disabled={loading} title={title} data-testid="convert-type-trigger" />}
        >
          <ArrowLeftRight className="mr-2 h-4 w-4" />
          {tt("convertType")}
        </AlertDialogTrigger>
        <AlertDialogContent className="data-[size=default]:sm:max-w-lg" data-testid="convert-type-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{tt("convertType")}</AlertDialogTitle>
            {pairedAs && startedRounds && (
              <p
                role="note"
                data-testid="convert-type-mismatch"
                className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3"
                style={{ fontSize: "0.8125rem" }}
              >
                {tBlocks("reason.STAGE_TYPE_MISMATCH", { type: currentType, system: pairedAs })}
              </p>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={selectId}>{tt("convertTargetLabel")}</Label>
              <Select
                value={targetType}
                onValueChange={(v) => {
                  if (v) setTargetType(v);
                }}
                items={Object.fromEntries(targets.map((type) => [type, tType(type)]))}
              >
                <SelectTrigger id={selectId} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((type) => (
                    <SelectItem key={type} value={type}>
                      {tType(type)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <AlertDialogDescription>
              {startedRounds
                ? tc2("afterRoundsTitle")
                : tt("convertDescription", { target: targetLabel })}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {preview.kind === "blocked" && (
            <div data-testid="convert-blocked" role="alert" className="flex flex-col gap-2" style={{ fontSize: "0.8125rem" }}>
              <p style={{ fontWeight: 600 }}>{tc2("blockedTitle")}</p>
              {preview.blocks.map((b) => (
                <p key={b.code} data-testid="convert-blocked-reason">
                  {tBlocks(`reason.${b.code}`, b.params)}
                </p>
              ))}
              <p style={{ fontWeight: 600 }}>{tc2("waysOut")}</p>
              <ul className="flex flex-col gap-1" style={{ paddingLeft: 16, listStyle: "disc" }}>
                {preview.blocks.flatMap((b) =>
                  b.workarounds.map((w) => (
                    <li key={`${b.code}-${w.id}`}>
                      <Link href={w.href} className="underline" data-testid={`convert-workaround-${w.id}`}>
                        {tBlocks(`workaround.${w.id}`, w.params ?? {})}
                      </Link>
                    </li>
                  )),
                )}
              </ul>
            </div>
          )}

          {startedRounds && preview.kind !== "blocked" && (
            <div data-testid="convert-after-rounds" className="flex flex-col gap-2" style={{ fontSize: "0.8125rem" }}>
              <dl className="grid gap-x-3 gap-y-1" style={{ gridTemplateColumns: "auto 1fr" }}>
                <dt style={{ fontWeight: 600 }}>{tc2("keptTitle")}</dt>
                <dd data-testid="convert-kept">
                  {tc2("kept", { count: keptShown.length, list: formatRoundList(keptShown.map((r) => r.roundNumber)) })}
                </dd>
                <dt style={{ fontWeight: 600 }}>{tc2("deletedTitle")}</dt>
                <dd data-testid="convert-deleted">
                  {tc2("deleted", {
                    count: deletedShown.length,
                    list: formatRoundList(deletedShown.map((r) => r.roundNumber)),
                  })}
                </dd>
              </dl>
              {preview.kind === "ready" && preview.handMadeList !== "" && (
                <p>{tc2("handMade", { list: preview.handMadeList })}</p>
              )}
              {askTotal && (
                <div className="flex flex-col gap-1">
                  <Label htmlFor={totalId}>{tc2("totalRoundsLabel")}</Label>
                  <Input
                    id={totalId}
                    type="number"
                    inputMode="numeric"
                    min={played + 1}
                    max={99}
                    value={totalShown}
                    onChange={(e) => setTotalInput(e.target.value)}
                    aria-describedby={`${totalId}-hint`}
                    data-testid="convert-total-rounds"
                  />
                  <p id={`${totalId}-hint`} style={{ color: "var(--bg-muted)" }}>
                    {tc2("totalRoundsHint", { min: played + 1 })}
                  </p>
                </div>
              )}
              {askCut && (
                <div className="flex flex-col gap-1">
                  <Label htmlFor={cutId}>{tc2("cutSizeLabel")}</Label>
                  <Input
                    id={cutId}
                    type="number"
                    inputMode="numeric"
                    min={cutBounds.groups ?? 2}
                    max={cutBounds.max}
                    step={cutBounds.groups ?? 1}
                    value={cutShown}
                    onChange={(e) => setCutInput(e.target.value)}
                    aria-describedby={`${cutId}-hint`}
                    data-testid="convert-cut-size"
                  />
                  <p id={`${cutId}-hint`} style={{ color: "var(--bg-muted)" }}>
                    {cutBounds.groups !== null
                      ? tc2("cutSizeHintWam", { groups: cutBounds.groups, max: cutBounds.max })
                      : tc2("cutSizeHint", { max: activeEntrants })}
                  </p>
                  {cutBounds.groups !== null && cutBounds.groups % 2 === 1 && (
                    // The cross-group seeding keeps group mates apart in round 1
                    // only for an even number of groups (review finding 6;
                    // src/lib/stages/__tests__/cross-group-snake-odd-groups.test.ts).
                    <p role="note" className="bg-panel warn" style={{ padding: "6px 10px", fontSize: "0.8125rem" }} data-testid="convert-odd-groups">
                      {tc2("oddGroupsNotice", { groups: cutBounds.groups })}
                    </p>
                  )}
                </div>
              )}
              {preview.kind === "invalid" && (
                <p role="alert" style={{ color: "var(--bg-err)" }} data-testid="convert-invalid">
                  {askCut
                    ? cutBounds.groups !== null
                      ? tc2("invalidCutWam", { groups: cutBounds.groups, max: cutBounds.max })
                      : tc2("invalidCut", { max: activeEntrants })
                    : tc2("invalidTotal", { min: played + 1 })}
                </p>
              )}
              {preview.kind === "ready" && (
                <>
                  <p data-testid="convert-consequence">
                    {adopt
                      ? tBlocks("consequence.CONVERT_KEEP_PAIRING_SYSTEM", preview.consequence)
                      : tBlocks("consequence.CONVERT_AFTER_ROUNDS", preview.consequence)}
                  </p>
                  {preview.extraBlocks.map((b) => (
                    <p key={b.code}>
                      {tBlocks(`reason.${b.code}`, b.params)} {tBlocks(`consequence.${b.code}`, b.params)}
                    </p>
                  ))}
                  <p style={{ fontWeight: 600 }} data-testid="convert-next-system">
                    {tc2("nextRound", { system: tType(preview.nextSystem) })}
                  </p>
                </>
              )}
            </div>
          )}

          {/* What the arbiter still has to do before round 1 can be paired. */}
          {!startedRounds && isKnockoutTarget && (
            <p style={{ fontSize: "0.8125rem" }}>{tt("convertNoteKnockout")}</p>
          )}
          {!startedRounds && isSystem(targetType, "WAM") && (
            <p style={{ fontSize: "0.8125rem" }}>{tt("convertNoteWam")}</p>
          )}
          {/* Tiebreaks do NOT change on conversion: a Swiss Buchholz config
              silently degenerates in a round-robin (everyone plays everyone).
              Warn + offer a one-click switch to the target type's defaults.
              An appended knockout stage keeps the tiebreaks that rank the
              stage before it. */}
          {preview.kind !== "blocked" && !(played > 0 && isKnockoutTarget) && (
            <>
              <p
                role="alert"
                style={{ color: "var(--bg-accent)", fontWeight: 600, fontSize: "0.8125rem" }}
              >
                {tt("convertTiebreakWarning", { target: targetLabel })}
              </p>
              <label
                style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.8125rem" }}
              >
                <input
                  type="checkbox"
                  checked={applyRecommendedTiebreaks}
                  onChange={(e) => setApplyRecommendedTiebreaks(e.target.checked)}
                />
                {tt("convertApplyRecommendedTiebreaks", { target: targetLabel })}
              </label>
            </>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConvert}
              disabled={!canConfirm || loading}
              data-testid="convert-confirm"
            >
              {tt("convert.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
