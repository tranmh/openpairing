"use client";

import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BlockedActionBody } from "@/components/blocks/blocked-action-dialog";
import type { WorkaroundPayload } from "@/components/blocks/blocks-logic";
import { PairingsTable } from "./pairings-table";
import {
  acceptedBlocks,
  byeCount,
  canCommitPreview,
  isEmptyRound,
  openBlocks,
  type PreviewRound,
  type RoundPreviewData,
} from "./round-preview-logic";
import type { RoundPreviewState } from "./use-round-preview";

/**
 * The pairing preview dialog (docs/plans/arbiter-flexibility.md, Phase 5),
 * shared by PairingsView, TeamPairingsView and KnockoutView: the round(s) as
 * the pairings table will show them, "This round will be paired as: …", the
 * byes and every block, then "Create this round" (commits exactly what is
 * shown), "Preview again" and "Close". A whole round-robin / WAM schedule is
 * paged one round at a time.
 *
 * An open block is explained in place: accepting one previews again with it
 * accepted (still nothing written); a block that cannot be accepted offers
 * the view's ways out (`onWorkaround`, `actionIds`, as the view's
 * BlockedActionDialog does).
 */
export function RoundPreviewDialog({
  state,
  sortingDisplay,
  playerGroups,
  onWorkaround,
  actionIds,
}: {
  state: RoundPreviewState;
  sortingDisplay: string;
  /** WAM: playerId → group, for the group headers of the table. */
  playerGroups?: Record<string, string>;
  onWorkaround: (workaround: WorkaroundPayload) => void;
  actionIds: readonly string[];
}) {
  const t = useTranslations("pairing");
  const { preview, loading, failed } = state;
  const rounds = preview?.rounds ?? [];
  const round = rounds[state.page] ?? null;
  const committable = canCommitPreview(preview);

  return (
    <Dialog open={state.open} onOpenChange={(open) => (!open ? state.close() : undefined)}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[90vh] overflow-y-auto sm:max-w-3xl"
        data-testid="round-preview-dialog"
      >
        <DialogHeader>
          <DialogTitle>
            {preview?.roundNumber
              ? rounds.length > 1
                ? t("preview.titleSchedule", {
                    from: rounds[0].roundNumber,
                    to: rounds[rounds.length - 1].roundNumber,
                  })
                : t("preview.title", { round: rounds[0]?.roundNumber ?? preview.roundNumber })
              : t("preview.titleUnknown")}
          </DialogTitle>
          <DialogDescription>{t("preview.description")}</DialogDescription>
        </DialogHeader>

        {loading && (
          <p role="status" data-testid="round-preview-loading" style={{ color: "var(--bg-muted)" }}>
            {t("preview.loading")}
          </p>
        )}
        {!loading && failed && (
          <p role="alert" data-testid="round-preview-failed">
            {t("preview.failed")}
          </p>
        )}

        {!loading && preview && (
          <PreviewBody
            preview={preview}
            round={round}
            page={state.page}
            setPage={state.setPage}
            sortingDisplay={sortingDisplay}
            playerGroups={playerGroups}
            onAccept={state.accept}
            onWorkaround={(w) => {
              state.close();
              onWorkaround(w);
            }}
            actionIds={actionIds}
          />
        )}

        <DialogFooter>
          <button type="button" className="bg-btn ghost" onClick={state.close} data-testid="round-preview-close">
            {t("preview.close")}
          </button>
          <button
            type="button"
            className="bg-btn ghost"
            onClick={state.previewAgain}
            disabled={loading}
            data-testid="round-preview-again"
          >
            {t("preview.again")}
          </button>
          <button
            type="button"
            className="bg-btn acc"
            onClick={() => void state.commit()}
            disabled={loading || !committable}
            data-testid="round-preview-commit"
          >
            {preview?.outcome === "completeStage" || preview?.outcome === "completeTournament"
              ? t("preview.complete")
              : rounds.length > 1
                ? t("preview.createRounds", { count: rounds.length })
                : t("preview.create")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The preview's content: system line, blocks, notices, the paged round. Exported for the static render test. */
export function PreviewBody({
  preview,
  round,
  page,
  setPage,
  sortingDisplay,
  playerGroups,
  onAccept,
  onWorkaround,
  actionIds,
}: {
  preview: RoundPreviewData;
  round: PreviewRound | null;
  page: number;
  setPage: (page: number) => void;
  sortingDisplay: string;
  playerGroups?: Record<string, string>;
  onAccept: (ack: string) => void;
  onWorkaround: (workaround: WorkaroundPayload) => void;
  actionIds: readonly string[];
}) {
  const t = useTranslations("pairing");
  const tb = useTranslations("blocks");
  const tc = useTranslations("common");
  const pending = openBlocks(preview);
  const accepted = acceptedBlocks(preview);
  const count = preview.rounds.length;

  return (
    <div style={{ display: "grid", gap: 12 }} data-testid="round-preview-body">
      {preview.pairingSystemLabel && (
        <p data-testid="round-preview-paired-as" style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }}>
          {tb("panel.pairedAs", { system: preview.pairingSystemLabel })}
        </p>
      )}

      {pending.length > 0 && (
        <section className="bg-panel warn" style={{ padding: "10px 14px", fontSize: "0.8125rem" }} aria-labelledby="round-preview-blocked">
          <h3 id="round-preview-blocked" style={{ fontSize: "0.875rem", fontWeight: 600, marginBottom: 6 }}>
            {t("preview.blocked")}
          </h3>
          <ul style={{ display: "grid", gap: 12, listStyle: "none", padding: 0, margin: 0 }}>
            {pending.map(({ block }) => (
              <li key={block.code} data-testid={`round-preview-block-${block.code}`} style={{ display: "grid", gap: 6 }}>
                <p>{block.reason}</p>
                <BlockedActionBody block={block} working={false} onWorkaround={onWorkaround} actionIds={actionIds} />
                {block.overridable && block.ack && (
                  <div>
                    <button
                      type="button"
                      className="bg-btn acc sm"
                      onClick={() => onAccept(block.ack!)}
                      data-testid={`round-preview-accept-${block.code}`}
                    >
                      {t("preview.acceptAndPreview")}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {preview.refusal && (
        <p role="alert" className="bg-panel warn" style={{ padding: "8px 14px", fontSize: "0.8125rem" }} data-testid="round-preview-refusal">
          {preview.refusal.error ?? t("preview.failed")}
        </p>
      )}

      {accepted.length > 0 && (
        <div role="note" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm" data-testid="round-preview-accepted">
          <p style={{ fontWeight: 600, marginBottom: 4 }}>{t("preview.accepted")}</p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {accepted.map(({ block }) => (
              <li key={block.code}>{block.consequence ?? block.reason}</li>
            ))}
          </ul>
        </div>
      )}

      {preview.ready && preview.outcome === "completeStage" && (
        <p className="bg-panel" style={{ padding: "8px 14px" }} data-testid="round-preview-outcome">
          {t("preview.completeStageNotice")}
        </p>
      )}
      {preview.ready && preview.outcome === "completeTournament" && (
        <p className="bg-panel" style={{ padding: "8px 14px" }} data-testid="round-preview-outcome">
          {t("preview.completeTournamentNotice")}
        </p>
      )}

      {round && (
        <section aria-labelledby="round-preview-round" style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <h3 id="round-preview-round" className="bg-h3" style={{ margin: 0 }}>
              {count > 1
                ? t("preview.roundOf", { round: round.roundNumber, page: page + 1, pages: count })
                : t("preview.round", { round: round.roundNumber })}
            </h3>
            {byeCount(round) > 0 && (
              <span style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }} data-testid="round-preview-byes">
                {t("preview.byes", { count: byeCount(round) })}
              </span>
            )}
            {count > 1 && (
              <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  onClick={() => setPage(page - 1)}
                  disabled={page === 0}
                  data-testid="round-preview-prev"
                >
                  {t("preview.previous")}
                </button>
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  onClick={() => setPage(page + 1)}
                  disabled={page >= count - 1}
                  data-testid="round-preview-next"
                >
                  {t("preview.next")}
                </button>
              </span>
            )}
          </div>

          {isEmptyRound(round) ? (
            <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }} data-testid="round-preview-empty">
              {t("preview.emptyRound")}
            </p>
          ) : round.teamPairings.length > 0 ? (
            <div style={{ display: "grid", gap: 10 }} data-testid="round-preview-matches">
              {round.teamPairings.map((m) => (
                <div key={m.id} className="rounded-md border" style={{ padding: "8px 12px" }} data-testid="round-preview-match">
                  <p style={{ fontWeight: 600, marginBottom: 6 }}>
                    {m.homeTeam.name}
                    <ScoreBadge points={preview.teamScoresBefore[m.homeTeam.id]} />
                    {" – "}
                    {m.awayTeam ? (
                      <>
                        {m.awayTeam.name}
                        <ScoreBadge points={preview.teamScoresBefore[m.awayTeam.id]} />
                      </>
                    ) : (
                      t("byeParens")
                    )}
                  </p>
                  {m.boardPairings.length > 0 && (
                    <PairingsTable
                      pairings={m.boardPairings}
                      status="PAIRED"
                      sortingDisplay={sortingDisplay}
                      onResultChange={() => undefined}
                      readOnly
                      scoresBefore={preview.scoresBefore}
                      // In a match, a board without a black player is one the
                      // other team cannot staff (lost by forfeit), not a bye.
                      labels={{ bd: t("bd"), white: tc("white"), result: tc("result"), black: tc("black"), bye: m.awayTeam ? "—" : t("byeParens"), group: tc("group"), swapColors: t("swapColors"), scoreBefore: t("scoreBeforeRound") }}
                    />
                  )}
                </div>
              ))}
            </div>
          ) : (
            <PairingsTable
              pairings={round.pairings}
              status="PAIRED"
              sortingDisplay={sortingDisplay}
              playerGroups={playerGroups}
              onResultChange={() => undefined}
              readOnly
              scoresBefore={preview.scoresBefore}
              labels={{ bd: t("bd"), white: tc("white"), result: tc("result"), black: tc("black"), bye: t("byeParens"), group: tc("group"), swapColors: t("swapColors"), scoreBefore: t("scoreBeforeRound") }}
            />
          )}
        </section>
      )}
    </div>
  );
}

function ScoreBadge({ points }: { points: number | undefined }) {
  if (points === undefined) return null;
  return <span style={{ fontWeight: 400, color: "var(--bg-muted)", marginLeft: 4 }}>({points})</span>;
}
