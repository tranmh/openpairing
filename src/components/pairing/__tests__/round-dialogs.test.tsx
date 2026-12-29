import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { normalizeReactIds } from "@/test/dom-pin";
import { findAll, findOne, byType } from "@/test/element-tree";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { ReadinessPanel } from "@/components/blocks/readiness-panel";
import { Chess960PositionBlock } from "@/components/chess960/position-block";
import { PositionOverrideDialog } from "@/components/chess960/position-override-dialog";
import type { Readiness, WorkaroundPayload } from "@/components/blocks/blocks-logic";
import { RoundPreviewDialog } from "../round-preview-dialog";
import type { RoundPreviewState } from "../use-round-preview";
import { RoundDialogs } from "../round-dialogs";
import { Chess960Banner } from "../chess960-banner";
import { readinessKey } from "../round-logic";

/**
 * The pieces the three pairing views share (docs/plans/entropy-refactoring-
 * round-2.md, Issue 4): the explained-block surfaces, the Chess960 banner and
 * the readiness key. The banner's markup is compared with each view's own
 * markup as it was written inline, so a view that adopts it renders the same.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const html = (node: React.ReactElement) => normalizeReactIds(renderToStaticMarkup(node));

describe("RoundDialogs", () => {
  const preview = { open: false, loading: false, failed: false, preview: null, page: 0 } as unknown as RoundPreviewState;
  const readiness: Readiness = { ready: true, nextRoundNumber: 2, pairingSystem: null, pairingSystemLabel: null, blocks: [] };

  function props(overrides: Partial<Parameters<typeof RoundDialogs>[0]> = {}) {
    const calls: string[] = [];
    return {
      calls,
      props: {
        blocked: {
          offer: null,
          working: false,
          accept: vi.fn(async () => {}),
          dismiss: vi.fn(() => void calls.push("dismiss")),
        },
        workarounds: { actionIds: ["enterResults"], onWorkaround: (w: WorkaroundPayload) => void calls.push(`run:${w.id}`) },
        preview,
        sortingDisplay: "NAT_THEN_INT_RATING",
        readiness,
        showReadiness: true,
        readOnly: false,
        ...overrides,
      },
    };
  }

  it("mounts the blocked dialog, the preview and the panel, in that order, with the view's action ids", () => {
    const { props: p } = props({ playerGroups: { p1: "A" } });
    const tree = RoundDialogs(p);
    const children = (tree.props as { children: unknown[] }).children.filter(Boolean) as { type: unknown }[];
    expect(children.map((c) => c.type)).toEqual([BlockedActionDialog, RoundPreviewDialog, ReadinessPanel]);
    expect(findOne(tree, byType(RoundPreviewDialog)).props).toMatchObject({
      state: preview,
      sortingDisplay: "NAT_THEN_INT_RATING",
      playerGroups: { p1: "A" },
      actionIds: ["enterResults"],
    });
    expect(findOne(tree, byType(ReadinessPanel)).props).toMatchObject({ readiness, readOnly: false, actionIds: ["enterResults"] });
    expect(findOne(tree, byType(BlockedActionDialog)).props).toMatchObject({ block: null, working: false, actionIds: ["enterResults"] });
  });

  it("without a preview or with the panel hidden, those are not mounted", () => {
    const { props: p } = props({ preview: null, showReadiness: false });
    const tree = RoundDialogs(p);
    expect(findAll(tree, byType(RoundPreviewDialog))).toHaveLength(0);
    expect(findAll(tree, byType(ReadinessPanel))).toHaveLength(0);
    expect(findAll(tree, byType(BlockedActionDialog))).toHaveLength(1);
  });

  it("a way out from any of the three closes the dialog first, then runs the view's action", () => {
    const { props: p, calls } = props();
    const tree = RoundDialogs(p);
    for (const type of [BlockedActionDialog, RoundPreviewDialog, ReadinessPanel]) {
      (findOne(tree, byType(type)).props.onWorkaround as (w: WorkaroundPayload) => void)({ id: "enterResults" } as WorkaroundPayload);
    }
    expect(calls).toEqual(["dismiss", "run:enterResults", "dismiss", "run:enterResults", "dismiss", "run:enterResults"]);
  });

  it("the dialog shows the offered block; accept and cancel are the blocked action's", () => {
    const block = { code: "LATE_ENTRY", reason: "r", workarounds: [] };
    const { props: p } = props();
    const tree = RoundDialogs({ ...p, blocked: { ...p.blocked, offer: { block, sent: [], retry: async () => {} } as never, working: true } });
    const dialog = findOne(tree, byType(BlockedActionDialog)).props;
    expect(dialog.block).toBe(block);
    expect(dialog.working).toBe(true);
    (dialog.onAccept as () => void)();
    expect(p.blocked.accept).toHaveBeenCalledTimes(1);
    expect(dialog.onCancel).toBe(p.blocked.dismiss);
  });
});

describe("Chess960Banner", () => {
  const paired = { roundNumber: 3, status: "PAIRED", chess960Sp: 518 };
  const onUpdated = () => {};

  // Each view's markup as it was written inline before the banner.
  function individualOriginal(chess960: { mode: "TOURNAMENT" | "ROUND" | "GAME"; tournamentSp: number | null }, round: typeof paired, readOnly: boolean, sp: number | null) {
    return (
      <>
        {sp !== null && (
          <Chess960PositionBlock
            sp={sp}
            actions={
              round.status !== "COMPLETED" && !readOnly ? (
                <PositionOverrideDialog tournamentId="t1" roundNumber={round.roundNumber} currentSp={sp} onUpdated={onUpdated} />
              ) : undefined
            }
          />
        )}
        {chess960.mode === "GAME" && round.status !== "COMPLETED" && !readOnly && (
          <div className="print:hidden" style={{ display: "flex", justifyContent: "flex-end" }}>
            <PositionOverrideDialog tournamentId="t1" roundNumber={round.roundNumber} currentSp={null} redrawAll onUpdated={onUpdated} />
          </div>
        )}
      </>
    );
  }

  it.each([
    ["TOURNAMENT", { mode: "TOURNAMENT" as const, tournamentSp: 312 }, paired, false, 312],
    ["ROUND", { mode: "ROUND" as const, tournamentSp: null }, paired, false, 518],
    ["ROUND, completed", { mode: "ROUND" as const, tournamentSp: null }, { ...paired, status: "COMPLETED" }, false, 518],
    ["ROUND, read-only", { mode: "ROUND" as const, tournamentSp: null }, paired, true, 518],
    ["GAME", { mode: "GAME" as const, tournamentSp: null }, paired, false, null],
  ])("PairingsView markup (%s)", (_label, chess960, round, readOnly, sp) => {
    expect(
      html(<Chess960Banner tournamentId="t1" chess960={chess960} round={round} readOnly={readOnly} onUpdated={onUpdated} redrawAll="inline-style" />),
    ).toBe(html(individualOriginal(chess960, round, readOnly, sp)));
  });

  it("TeamPairingsView markup: the redraw-all row with Tailwind classes", () => {
    const game = { mode: "GAME" as const, tournamentSp: null };
    expect(html(<Chess960Banner tournamentId="t1" chess960={game} round={paired} readOnly={false} onUpdated={onUpdated} redrawAll="tailwind" />)).toBe(
      html(
        <div className="flex justify-end print:hidden">
          <PositionOverrideDialog tournamentId="t1" roundNumber={3} currentSp={null} redrawAll onUpdated={onUpdated} />
        </div>,
      ),
    );
  });

  it("KnockoutView: the banner only, no redraw-all row; nothing without a round or a classical tournament", () => {
    expect(html(<Chess960Banner tournamentId="t1" chess960={{ mode: "GAME", tournamentSp: null }} round={paired} readOnly={false} onUpdated={onUpdated} />)).toBe("");
    expect(html(<Chess960Banner tournamentId="t1" chess960={{ mode: "ROUND", tournamentSp: null }} round={null} readOnly={false} onUpdated={onUpdated} redrawAll="tailwind" />)).toBe("");
    expect(html(<Chess960Banner tournamentId="t1" chess960={null} round={paired} readOnly={false} onUpdated={onUpdated} redrawAll="tailwind" />)).toBe("");
    expect(
      html(<Chess960Banner tournamentId="t1" chess960={{ mode: "ROUND", tournamentSp: null }} round={{ ...paired, chess960Sp: null }} readOnly={false} onUpdated={onUpdated} />),
    ).toBe("");
  });

  it("an override reloads the round on show", () => {
    const updated = vi.fn();
    const tree = Chess960Banner({ tournamentId: "t1", chess960: { mode: "GAME", tournamentSp: null }, round: paired, readOnly: false, onUpdated: updated, redrawAll: "tailwind" });
    (findOne(tree, byType(PositionOverrideDialog)).props.onUpdated as () => void)();
    expect(updated).toHaveBeenCalledWith(3);
  });
});

describe("readinessKey", () => {
  it("every round's number and status, in list order", () => {
    expect(readinessKey([])).toBe("");
    expect(readinessKey([{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }])).toBe("1:COMPLETED,2:PAIRED");
  });
});
