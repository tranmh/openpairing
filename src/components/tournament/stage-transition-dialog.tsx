"use client";

/**
 * Stage-transition dialog — the arbiter's "close this stage" surface (Phase 9,
 * docs/plans/multi-stage-pipeline.md §Transition flow (arbiter)).
 *
 * `StageTransitionLauncher` is what the manage surface renders in place of the
 * round-generation control once the active stage is finished and owes a
 * transition: the CTA "Stufe abschließen → Aufstieg prüfen", and the dialog it
 * opens.
 *
 * **State machine** (all transitions driven by an API response, never guessed):
 *
 * ```
 *   closed ──open──► loading ──200──► preview ──confirm──► closed (+refresh)
 *                       │                 │
 *                       │                 ├─409 STALE_PREVIEW | STAGE_STATE_CHANGED
 *                       │                 │   | TRANSITION_CONFLICT ──► loading (toast)
 *                       │                 ├─409 ARBITER_MUST_RESOLVE |
 *                       │                 │   MULTIPLE_PLAYOFFS_REQUIRED |
 *                       │                 │   TEAM_PLAYOFF_UNSUPPORTED ──► override (mandatory)
 *                       │                 └─400 INVALID_OVERRIDES ──► stays, error shown
 *                       ├─409 (same override trio) ──► override (mandatory)
 *                       └─409/500 anything else ──► error (server's own sentence)
 * ```
 *
 * Inside `preview` the arbiter can also switch into VOLUNTARY override mode
 * ("Aufsteiger manuell festlegen"). Both override modes send
 * `confirmedQualifierIds` and are gated by a confirm dialog whenever the
 * selection differs from the computed cut — the close route records that as
 * `arbiterResolvedTie` in the STAGE_CLOSED audit event.
 *
 * Every decision (cut rows, cut line, amber blocks, expected override count,
 * bracket pairs, failure-mode classification) is a pure function in
 * stage-transition-model.ts; this file is the renderer. The presentational
 * pieces are exported individually because react-dom/server does not render
 * portals, so the tests snapshot the body without the Dialog wrapper.
 */

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowRight, Loader2 } from "lucide-react";
import { entrantKind, isBracketSystem } from "@/lib/tournament-types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  bracketPairsFromSeeding,
  bracketSizeFor,
  buildCutRows,
  defaultOverrideSelection,
  expectedQualifierCount,
  isEnlargedBracket,
  overrideQuotaOf,
  overrideStatus,
  previewQualifiedIds,
  selectionDiffersFromPreview,
  toggleQualifier,
  transitionCounts,
  transitionFailureMode,
  withdrawnSelections,
  type CutRow,
  type OverrideStatus,
  type PlayoffPlanRow,
  type QualifierPreviewConflict,
  type QualifierPreviewResponse,
  type SeedRow,
  type TieAtCutPolicy,
} from "./stage-transition-model";
import { apiFetch } from "@/lib/client/api-fetch";
import { slotEntrantId } from "@/lib/stages/slot-entrant";

export type EntrantNames = Record<string, string>;

function nameOf(names: EntrantNames, entrantId: string): string {
  return names[entrantId] ?? entrantId;
}

/**
 * Individual vs team entrants for a mandatory-override 409, which carries no
 * `preview.kind`. Read off the CLOSING stage's system (echoed by the route), not
 * the next stage's: a pipeline can never mix the two, but the closing stage is
 * the one whose ranking the rows come from.
 */
function conflictEntrantKind(
  conflict: QualifierPreviewConflict,
): "individual" | "team" {
  const system = conflict.stage?.pairingSystem ?? conflict.nextStage?.pairingSystem;
  return entrantKind(system);
}

// ─── Presentational pieces ─────────────────────────────────────────────────

/** Policy badge + the sentence explaining what happens on a tie at the cut. */
export function TransitionPolicyBadge({ policy }: { policy: TieAtCutPolicy }) {
  const t = useTranslations("stages");
  return (
    <div data-testid="transition-policy" style={{ marginBottom: 10 }}>
      <span className="bg-tag" data-policy={policy}>
        {t(`transition.tieOption.${policy}`)}
      </span>
      <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginTop: 4 }}>
        {t(`transition.policyHelp.${policy}`)}
      </p>
    </div>
  );
}

/**
 * The stage table split at the cut line.
 *
 * Qualifiers first, then a labelled cut line, then the eliminated entrants — the
 * arbiter reads it as one table, so the line is a row and not two tables (a
 * grouped cut has several lines, one per group, which two tables could not
 * express). Amber rows are the shared-rank blocks that straddle a line; the
 * deciding tiebreak is named on the line itself.
 */
export function CutTable({
  rows,
  names,
  overrideMode = false,
  onToggle,
}: {
  rows: CutRow[];
  names: EntrantNames;
  overrideMode?: boolean;
  onToggle?: (entrantId: string) => void;
}) {
  const t = useTranslations("stages");
  const tc = useTranslations("common");
  const ts = useTranslations("standings");
  const ttb = useTranslations("tiebreak");

  return (
    <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
      <table className="bg-table" data-testid="transition-cut-table">
        <thead>
          <tr>
            <th className="rank">{ts("rank")}</th>
            <th>{tc("name")}</th>
            <th className="center">{tc("score")}</th>
            {overrideMode && <th className="center">{t("transition.overrideToggle")}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <RowGroup
              key={row.entrantId}
              row={row}
              names={names}
              overrideMode={overrideMode}
              onToggle={onToggle}
              cutLabel={t("transition.cutLine")}
              decidedByLabel={(type) =>
                t("transition.decidedBy", { tiebreak: ttb(`labels.${type}`) })
              }
              withdrawnLabel={t("transition.withdrawnMarker")}
              qualifyLabel={t("transition.qualifyAction")}
              unqualifyLabel={t("transition.unqualifyAction")}
              columnCount={overrideMode ? 4 : 3}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RowGroup({
  row,
  names,
  overrideMode,
  onToggle,
  cutLabel,
  decidedByLabel,
  withdrawnLabel,
  qualifyLabel,
  unqualifyLabel,
  columnCount,
}: {
  row: CutRow;
  names: EntrantNames;
  overrideMode: boolean;
  onToggle?: (entrantId: string) => void;
  cutLabel: string;
  decidedByLabel: (type: string) => string;
  withdrawnLabel: string;
  qualifyLabel: string;
  unqualifyLabel: string;
  columnCount: number;
}) {
  const amber = row.tie !== null;
  return (
    <>
      <tr
        data-testid="transition-cut-row"
        data-entrant-id={row.entrantId}
        data-qualified={row.qualified}
        {...(amber ? { "data-tie-at-cut": "true" } : {})}
        {...(row.withdrawn ? { "data-withdrawn": "true" } : {})}
        style={{
          background: amber
            ? "color-mix(in srgb, var(--bg-warn) 12%, transparent)"
            : undefined,
          color: row.qualified ? undefined : "var(--bg-muted)",
        }}
      >
        <td className="rank">
          {row.rank}
          {row.groupLabel ? ` · ${row.groupLabel}` : ""}
        </td>
        <td>
          {nameOf(names, row.entrantId)}
          {row.withdrawn && (
            <span style={{ fontSize: "0.6875rem", color: "var(--bg-muted)" }}> ({withdrawnLabel})</span>
          )}
        </td>
        <td className="center">{row.score}</td>
        {overrideMode && (
          <td className="center">
            <button
              type="button"
              className={row.qualified ? "bg-btn acc sm" : "bg-btn ghost sm"}
              aria-pressed={row.qualified}
              aria-label={`${row.qualified ? unqualifyLabel : qualifyLabel} — ${nameOf(names, row.entrantId)}`}
              onClick={() => onToggle?.(row.entrantId)}
            >
              {row.qualified ? unqualifyLabel : qualifyLabel}
            </button>
          </td>
        )}
      </tr>
      {row.cutAfter && (
        <tr data-testid="transition-cut-line">
          <td
            colSpan={columnCount}
            style={{
              borderTop: "2px solid var(--bg-accent)",
              fontSize: "0.6875rem",
              letterSpacing: 0.6,
              textTransform: "uppercase",
              color: "var(--bg-accent)",
              padding: "2px 6px",
            }}
          >
            {cutLabel}
            {row.tie?.decidedBy ? ` — ${decidedByLabel(row.tie.decidedBy)}` : ""}
            {row.groupLabel ? ` (${row.groupLabel})` : ""}
          </td>
        </tr>
      )}
    </>
  );
}

/** "Setzplatz 1: … (Platz 1)" list — the seed order the next stage starts in. */
export function SeedingPreview({
  seeding,
  names,
}: {
  seeding: SeedRow[];
  names: EntrantNames;
}) {
  const t = useTranslations("stages");
  const ordered = [...seeding].sort((a, b) => a.seed - b.seed);
  if (ordered.length === 0) return null;
  return (
    <section data-testid="transition-seeding">
      <h4 className="bg-h3" style={{ marginBottom: 6 }}>
        {t("transition.seedingHeading")}
      </h4>
      <ol style={{ margin: 0, paddingLeft: 0, listStyle: "none", fontSize: "0.75rem" }}>
        {ordered.map((slot) => (
          <li key={slot.seed}>
            {t("transition.seedRow", {
              seed: slot.seed,
              name: nameOf(names, slotEntrantId(slot) ?? ""),
              rank: slot.entryRank,
            })}
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * First-round bracket pairs of the next stage, byes named.
 *
 * Only rendered for a bracket next stage (KO, team KO, placement); a Swiss/RR
 * next stage has no meaningful first-round preview before it is paired.
 */
export function BracketPreview({
  seeding,
  names,
  enlargedFrom,
}: {
  seeding: SeedRow[];
  names: EntrantNames;
  /** Set under ALL_ADVANCE: the roster grew past `k` and the bracket is padded. */
  enlargedFrom?: number;
}) {
  const t = useTranslations("stages");
  const pairs = bracketPairsFromSeeding(seeding);
  if (pairs.length === 0) return null;
  return (
    <section data-testid="transition-bracket">
      <h4 className="bg-h3" style={{ marginBottom: 6 }}>
        {t("transition.bracketHeading")}
      </h4>
      {enlargedFrom !== undefined && (
        <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginBottom: 4 }}>
          {t("transition.allAdvanceNotice", {
            count: enlargedFrom,
            size: bracketSizeFor(enlargedFrom),
          })}
        </p>
      )}
      <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none", fontSize: "0.75rem" }}>
        {pairs.map((pair) => (
          <li key={`${pair.seedA}-${pair.seedB ?? "bye"}`} data-testid="transition-bracket-pair">
            {t("transition.bracketPair", {
              a: `${pair.seedA}. ${nameOf(names, pair.entrantA)}`,
              b:
                pair.seedB === null
                  ? t("transition.bye")
                  : `${pair.seedB}. ${nameOf(names, pair.entrantB ?? "")}`,
            })}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Stichkampf-Stufe wird eingefügt" + who plays it for how many seats. */
export function PlayoffPlanPanel({
  playoff,
  names,
}: {
  playoff: PlayoffPlanRow;
  names: EntrantNames;
}) {
  const t = useTranslations("stages");
  const tType = useTranslations("tournamentType");
  return (
    <section
      data-testid="transition-playoff"
      className="bg-panel warn"
      style={{ padding: 10, marginTop: 10 }}
    >
      <h4 className="bg-h3" style={{ marginBottom: 6 }}>
        {t("transition.playoffHeading")}
      </h4>
      <p style={{ fontSize: "0.75rem", fontWeight: 600 }}>{t("transition.playoffNotice")}</p>
      <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>
        {t("transition.playoffSeats", { count: playoff.disputedSeats })}
        {" · "}
        {t("transition.playoffSystem", { system: tType(playoff.pairingSystem) })}
      </p>
      <ul style={{ margin: "6px 0 0", paddingLeft: 0, listStyle: "none", fontSize: "0.75rem" }}>
        {playoff.tiedEntrantIds.map((id) => (
          <li key={id} data-testid="transition-playoff-entrant">
            {nameOf(names, id)}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ─── Dialog body ───────────────────────────────────────────────────────────

export type TransitionDialogState =
  | { kind: "loading" }
  | { kind: "preview"; preview: QualifierPreviewResponse }
  | { kind: "override"; conflict: QualifierPreviewConflict }
  | { kind: "error"; message: string };

/**
 * The dialog's whole body for a given state. Exported (and pure w.r.t. props) so
 * the render tests can cover every state without a portal.
 */
export function StageTransitionBody({
  state,
  names,
  selected,
  overrideMode,
  onToggle,
  onToggleOverrideMode,
}: {
  state: TransitionDialogState;
  names: EntrantNames;
  selected: ReadonlySet<string>;
  overrideMode: boolean;
  onToggle: (entrantId: string) => void;
  onToggleOverrideMode: (next: boolean) => void;
}) {
  const t = useTranslations("stages");

  if (state.kind === "loading") {
    return (
      <p data-testid="transition-loading" style={{ fontSize: "0.8125rem" }}>
        {t("transition.loading")}
      </p>
    );
  }

  if (state.kind === "error") {
    return (
      <p role="alert" data-testid="transition-error" style={{ color: "var(--bg-err)", fontSize: "0.8125rem" }}>
        {state.message}
      </p>
    );
  }

  if (state.kind === "override") {
    const expected = expectedQualifierCount(state.conflict);
    const rows = buildCutRows({
      ranking: state.conflict.ranking ?? [],
      kind: conflictEntrantKind(state.conflict),
      qualifiedIds: selected,
    });
    const status = overrideStatus(selected, expected, rows, overrideQuotaOf(state.conflict));
    return (
      <div style={{ display: "grid", gap: 10 }}>
        <p role="alert" data-testid="transition-override-required" style={{ fontSize: "0.8125rem" }}>
          {state.conflict.error}
        </p>
        <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>
          {t("transition.overrideRequired", { expected })}
        </p>
        {state.conflict.rule && <TransitionPolicyBadge policy={state.conflict.rule.tieAtCut} />}
        <OverrideCounter status={status} />
        <WithdrawnOverrideWarning rows={rows} names={names} selected={selected} />
        <CutTable rows={rows} names={names} overrideMode onToggle={onToggle} />
      </div>
    );
  }

  const { preview } = state;
  const rows = buildCutRows({
    ranking: preview.ranking,
    kind: preview.kind,
    qualifiedIds: overrideMode ? selected : previewQualifiedIds(preview),
    tiesAtCut: preview.tiesAtCut,
    withdrawnSkipped: preview.withdrawnSkipped,
    playoff: preview.playoff ?? null,
  });
  const expected = expectedQualifierCount(preview);
  // M7 — under PLAYOFF the tied entrants are neither through nor out; counting
  // them as "eliminated" in the dialog that inserts their Stichkampf was simply
  // wrong. Three numbers, derived from the rows the table itself renders.
  const counts = transitionCounts({
    rows,
    ...(overrideMode ? { qualifiedIds: selected } : {}),
  });
  const seeding = preview.nextStageSeeding;

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <TransitionPolicyBadge policy={preview.policy} />

      {preview.withdrawnSkipped.length > 0 && (
        <p data-testid="transition-withdrawn-skipped" style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>
          {t("transition.withdrawnSkipped", { count: preview.withdrawnSkipped.length })}
        </p>
      )}

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: "0.75rem" }}>
        <span data-testid="transition-qualified-count">
          {t("transition.qualifiedHeading", { count: counts.qualified })}
        </span>
        {counts.playoff > 0 && (
          <span data-testid="transition-playoff-count">
            {t("transition.playoffPendingHeading", { count: counts.playoff })}
          </span>
        )}
        <span data-testid="transition-eliminated-count">
          {t("transition.eliminatedHeading", { count: counts.eliminated })}
        </span>
      </div>

      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.75rem" }}>
        <input
          type="checkbox"
          checked={overrideMode}
          onChange={(event) => onToggleOverrideMode(event.target.checked)}
        />
        {t("transition.overrideToggle")}
      </label>
      {overrideMode && (
        <>
          <OverrideCounter status={overrideStatus(selected, expected, rows, overrideQuotaOf(preview))} />
          <WithdrawnOverrideWarning rows={rows} names={names} selected={selected} />
        </>
      )}

      <CutTable
        rows={rows}
        names={names}
        overrideMode={overrideMode}
        onToggle={onToggle}
      />

      {preview.playoff && <PlayoffPlanPanel playoff={preview.playoff} names={names} />}

      <SeedingPreview seeding={seeding} names={names} />

      {isBracketSystem(preview.nextStage.pairingSystem) && (
        <BracketPreview
          seeding={seeding}
          names={names}
          {...(isEnlargedBracket(preview) ? { enlargedFrom: seeding.length } : {})}
        />
      )}
    </div>
  );
}

function OverrideCounter({ status }: { status: OverrideStatus }) {
  const t = useTranslations("stages");
  const countOk = status.selected === status.expected;
  return (
    <div style={{ display: "grid", gap: 2 }}>
      <p
        data-testid="transition-override-count"
        {...(status.ok ? {} : { role: "alert" })}
        style={{ fontSize: "0.75rem", color: status.ok ? "var(--bg-ok)" : "var(--bg-err)" }}
      >
        {t("transition.overrideCount", { selected: status.selected, expected: status.expected })}
        {!countOk && ` — ${t("transition.overrideMismatch", { expected: status.expected })}`}
      </p>
      {/* M6 — a per-group cut is only satisfied when EVERY group contributes its
          quota; the total alone would green-light k entrants from one group. */}
      {status.groups.length > 0 && (
        <p
          data-testid="transition-override-group-count"
          style={{ fontSize: "0.6875rem", display: "flex", gap: 10, flexWrap: "wrap" }}
        >
          {status.groups.map((group) => (
            <span
              key={group.groupIndex ?? 0}
              data-testid="transition-override-group"
              data-group-ok={group.ok ? "true" : "false"}
              style={{ color: group.ok ? "var(--bg-ok)" : "var(--bg-err)" }}
            >
              {t("transition.overrideGroupCount", {
                group: group.groupLabel ?? String((group.groupIndex ?? 0) + 1),
                selected: group.selected,
                expected: group.expected,
              })}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/**
 * Warning (never a block) when the arbiter's list includes a withdrawn entrant.
 * The server accepts it and sometimes the arbiter is right — a player marked
 * withdrawn who turns up for the final — but the computed cut would never have
 * produced it, so it must not pass unremarked.
 */
function WithdrawnOverrideWarning({
  rows,
  names,
  selected,
}: {
  rows: CutRow[];
  names: EntrantNames;
  selected: ReadonlySet<string>;
}) {
  const t = useTranslations("stages");
  const withdrawn = withdrawnSelections(rows, selected);
  if (withdrawn.length === 0) return null;
  return (
    <p
      data-testid="transition-withdrawn-selected"
      style={{ fontSize: "0.75rem", color: "var(--bg-warn)" }}
    >
      {t("transition.withdrawnSelected", {
        count: withdrawn.length,
        names: withdrawn
          .map((row) => names[row.entrantId] ?? row.entrantId)
          .join(", "),
      })}
    </p>
  );
}

// ─── Launcher (CTA + dialog) ───────────────────────────────────────────────

export interface StageTransitionLauncherProps {
  tournamentId: string;
  stageId: string;
  stageName: string;
  nextStageName: string;
  entrantNames: EntrantNames;
}

export function StageTransitionLauncher({
  tournamentId,
  stageId,
  stageName,
  nextStageName,
  entrantNames,
}: StageTransitionLauncherProps) {
  const t = useTranslations("stages");
  const tc = useTranslations("common");
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [state, setState] = useState<TransitionDialogState>({ kind: "loading" });
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set<string>());
  const [overrideMode, setOverrideMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const base = `/api/tournaments/${tournamentId}/stages/${stageId}`;

  const loadPreview = useCallback(async () => {
    setState({ kind: "loading" });
    setOverrideMode(false);
    try {
      // Both arms read leniently (was `res.json().catch(() => ({}))` before the
      // ok check): a non-JSON body still yields `{}` on either arm.
      const res = await apiFetch(`${base}/qualifiers`, { parse: "lenient", errorBody: "lenient" });
      const body = res.ok ? res.data : res.body;
      if (res.ok) {
        const preview = body as QualifierPreviewResponse;
        setState({ kind: "preview", preview });
        setSelected(previewQualifiedIds(preview));
        return;
      }
      const conflict = body as QualifierPreviewConflict;
      if (transitionFailureMode(conflict.code) === "override") {
        // Mandatory override: the pipeline cannot resolve this cut. Pre-select
        // the ranking's leading active entrants so the arbiter edits a sensible
        // starting point instead of an empty list.
        const rows = buildCutRows({
          ranking: conflict.ranking ?? [],
          kind: conflictEntrantKind(conflict),
          qualifiedIds: new Set<string>(),
        });
        setSelected(defaultOverrideSelection(rows, expectedQualifierCount(conflict)));
        setState({ kind: "override", conflict });
        return;
      }
      setState({ kind: "error", message: conflict.error ?? tc("internalServerError") });
    } catch {
      setState({ kind: "error", message: tc("networkError") });
    }
  }, [base, tc]);

  // The dialog only opens from the CTA, so the preview is fetched right in
  // that click handler (no open-watching effect needed).
  function openDialog() {
    setOpen(true);
    void loadPreview();
  }

  const previewHash =
    state.kind === "preview"
      ? state.preview.previewHash
      : state.kind === "override"
        ? (state.conflict.details?.previewHash ?? "")
        : "";

  const mandatoryOverride = state.kind === "override";
  const sendOverrides = mandatoryOverride || overrideMode;
  const expected =
    state.kind === "preview"
      ? expectedQualifierCount(state.preview)
      : state.kind === "override"
        ? expectedQualifierCount(state.conflict)
        : 0;
  // The rows the confirm gate judges are the same ones the table renders, so a
  // per-group quota miss disables "close" exactly when the server would 400 (M6).
  const gateRows: CutRow[] =
    state.kind === "preview"
      ? buildCutRows({
          ranking: state.preview.ranking,
          kind: state.preview.kind,
          qualifiedIds: selected,
          playoff: state.preview.playoff ?? null,
        })
      : state.kind === "override"
        ? buildCutRows({
            ranking: state.conflict.ranking ?? [],
            kind: conflictEntrantKind(state.conflict),
            qualifiedIds: selected,
          })
        : [];
  const gateQuota =
    state.kind === "preview"
      ? overrideQuotaOf(state.preview)
      : state.kind === "override"
        ? overrideQuotaOf(state.conflict)
        : null;
  const overrideOk =
    !sendOverrides || overrideStatus(selected, expected, gateRows, gateQuota).ok;
  const canConfirm =
    (state.kind === "preview" || state.kind === "override") && overrideOk && !submitting;

  async function close() {
    setSubmitting(true);
    try {
      const res = await apiFetch(`${base}/close`, {
        method: "POST",
        body: {
          previewHash,
          ...(sendOverrides ? { confirmedQualifierIds: [...selected] } : {}),
        },
        parse: "lenient",
        errorBody: "lenient",
      });
      const body = (res.ok ? res.data : res.body) as {
        code?: string;
        error?: string;
        playoffInserted?: boolean;
      };

      if (res.ok) {
        toast.success(
          body.playoffInserted ? t("transition.successPlayoff") : t("transition.success"),
        );
        setOpen(false);
        router.refresh();
        return;
      }

      switch (transitionFailureMode(body.code)) {
        case "refetch":
          // The basis moved between preview and confirmation. Re-fetch and make
          // the arbiter confirm the NEW table — never silently retry the close.
          toast.warning(t("transition.staleReloaded"));
          await loadPreview();
          return;
        case "override":
          toast.error(body.error ?? tc("internalServerError"));
          await loadPreview();
          return;
        case "invalidOverride":
          toast.error(body.error ?? tc("internalServerError"));
          return;
        default:
          toast.error(body.error ?? tc("internalServerError"));
          setState({ kind: "error", message: body.error ?? tc("internalServerError") });
      }
    } catch {
      toast.error(tc("networkError"));
    } finally {
      setSubmitting(false);
      setConfirmOpen(false);
    }
  }

  function requestConfirm() {
    const differs =
      state.kind === "override" ||
      (state.kind === "preview" && overrideMode && selectionDiffersFromPreview(selected, state.preview));
    if (differs) {
      setConfirmOpen(true);
      return;
    }
    void close();
  }

  return (
    <>
      <button
        type="button"
        className="bg-btn acc"
        data-testid="stage-close-cta"
        title={t("transition.ctaHint")}
        onClick={openDialog}
      >
        {t("transition.cta")}
        <ArrowRight size={14} aria-hidden />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("transition.dialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("transition.dialogSubtitle", { stage: stageName, nextStage: nextStageName })}
            </DialogDescription>
          </DialogHeader>

          <StageTransitionBody
            state={state}
            names={entrantNames}
            selected={selected}
            overrideMode={overrideMode}
            onToggle={(entrantId) => setSelected((prev) => toggleQualifier(prev, entrantId))}
            onToggleOverrideMode={(next) => {
              setOverrideMode(next);
              if (!next && state.kind === "preview") {
                setSelected(previewQualifiedIds(state.preview));
              }
            }}
          />

          <DialogFooter>
            <button type="button" className="bg-btn ghost" onClick={() => setOpen(false)}>
              {tc("cancel")}
            </button>
            {state.kind === "error" && (
              <button type="button" className="bg-btn ghost" onClick={() => void loadPreview()}>
                {t("transition.retry")}
              </button>
            )}
            <button
              type="button"
              className="bg-btn acc"
              data-testid="stage-close-confirm"
              disabled={!canConfirm}
              onClick={requestConfirm}
            >
              {submitting && <Loader2 size={14} className="animate-spin" aria-hidden />}
              {submitting ? t("transition.closing") : t("transition.confirm")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("transition.overrideConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("transition.overrideConfirmBody")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void close()} disabled={submitting}>
              {tc("confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
