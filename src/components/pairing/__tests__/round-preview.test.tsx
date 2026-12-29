/**
 * The pairing preview dialog (docs/plans/arbiter-flexibility.md, Phase 5):
 * its pure decisions, and what the dialog's body shows for an individual
 * round, a team round, a paged schedule, blocks (open and accepted) and a
 * decided bracket. Static renders (the dialog itself lives in a portal; the
 * open / commit / stale flows run in e2e/tests/ui/pairing-preview.spec.ts).
 */
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { PreviewBody } from "../round-preview-dialog";
import {
  acceptedBlocks,
  byeCount,
  canCommitPreview,
  clampPage,
  commitOptions,
  isEmptyRound,
  openBlocks,
  withAcknowledged,
  type PreviewRound,
  type RoundPreviewData,
} from "../round-preview-logic";

const player = (id: string, name: string, rating: number, startingRank: number) => ({
  id,
  name,
  ratingNational: rating,
  ratingInternational: 0,
  startingRank,
});

function individualRound(roundNumber: number): PreviewRound {
  return {
    roundNumber,
    wamPhase: null,
    koBracketType: null,
    koRoundIndex: null,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    pairings: [
      {
        id: `preview-${roundNumber}-1`,
        boardNumber: 1,
        result: "NOT_PLAYED",
        isManual: false,
        koBracketSlot: null,
        koMatchNumber: null,
        whitePlayer: player("p3", "Cleo", 1900, 3),
        blackPlayer: player("p1", "Anna", 2100, 1),
      },
      {
        id: `preview-${roundNumber}-2`,
        boardNumber: 2,
        result: "BYE",
        isManual: false,
        koBracketSlot: null,
        koMatchNumber: null,
        whitePlayer: player("p2", "Bert", 2000, 2),
        blackPlayer: null,
      },
    ],
    teamPairings: [],
  };
}

function preview(over: Partial<RoundPreviewData> = {}): RoundPreviewData {
  return {
    preview: true,
    ready: true,
    previewHash: "h".repeat(64),
    previewToken: "v1.p.m",
    roundNumber: 2,
    pairingSystem: "SWISS",
    pairingSystemLabel: "Swiss system",
    manual: false,
    outcome: "rounds",
    blocks: [],
    refusal: null,
    rounds: [individualRound(2)],
    scoresBefore: { p1: 1, p2: 0, p3: 1 },
    teamScoresBefore: {},
    ...over,
  };
}

const block = (code: string, overridable: boolean, acknowledged: boolean) => ({
  error: code,
  code,
  acknowledged,
  block: {
    code: code as never,
    reason: `reason of ${code}`,
    consequence: overridable ? `consequence of ${code}` : null,
    overridable,
    ack: overridable ? code : null,
    workarounds: overridable
      ? []
      : [
          { id: "pairManually" as const, kind: "action" as const, label: "Pair manually" },
          { id: "enterResults" as const, kind: "action" as const, label: "Enter results" },
        ],
  },
});

function body(p: RoundPreviewData, page = 0, actionIds: string[] = ["pairManually"]) {
  return renderToStaticMarkup(
    <PreviewBody
      preview={p}
      round={p.rounds[page] ?? null}
      page={page}
      setPage={() => undefined}
      sortingDisplay="NATIONAL_RATING"
      onAccept={() => undefined}
      onWorkaround={() => undefined}
      actionIds={actionIds}
    />,
  );
}

describe("round-preview-logic", () => {
  it("a preview with a hash and a token can be committed; a blocked one cannot", () => {
    expect(canCommitPreview(preview())).toBe(true);
    expect(canCommitPreview(preview({ ready: false, previewHash: null, previewToken: null }))).toBe(false);
    expect(canCommitPreview(null)).toBe(false);
  });

  it("the commit keeps the preview's options and adds its hash and token", () => {
    expect(commitOptions(preview(), { acknowledge: ["ROUNDS_LIMIT_REACHED"], engine: "JAVAFO" })).toEqual({
      acknowledge: ["ROUNDS_LIMIT_REACHED"],
      engine: "JAVAFO",
      commit: { previewHash: "h".repeat(64), previewToken: "v1.p.m" },
    });
  });

  it("accepting a block adds its ack once", () => {
    expect(withAcknowledged({}, "A")).toEqual({ acknowledge: ["A"] });
    const once = { acknowledge: ["A"] };
    expect(withAcknowledged(once, "A")).toBe(once);
    expect(withAcknowledged(once, "B")).toEqual({ acknowledge: ["A", "B"] });
  });

  it("splits open and accepted blocks", () => {
    const p = preview({ blocks: [block("A", true, true), block("B", true, false)] });
    expect(openBlocks(p).map((b) => b.code)).toEqual(["B"]);
    expect(acceptedBlocks(p).map((b) => b.code)).toEqual(["A"]);
  });

  it("pages stay in range", () => {
    const p = preview({ rounds: [individualRound(1), individualRound(2), individualRound(3)] });
    expect(clampPage(-1, p)).toBe(0);
    expect(clampPage(5, p)).toBe(2);
    expect(clampPage(1, null)).toBe(0);
  });

  it("counts byes and recognises an empty round", () => {
    expect(byeCount(individualRound(2))).toBe(1);
    expect(isEmptyRound({ ...individualRound(2), pairings: [] })).toBe(true);
  });
});

describe("PreviewBody", () => {
  it("shows the system line, the round with names, ratings, the bye and the points before the round", () => {
    const html = body(preview());
    expect(html).toContain('data-testid="round-preview-paired-as"');
    expect(html).toContain("panel.pairedAs");
    expect(html).toContain("Cleo");
    expect(html).toContain("Anna");
    expect(html).toContain("2100");
    expect(html).toContain("Bert");
    expect(html).toContain('data-testid="round-preview-byes"');
    // Read-only: no result select in a preview.
    expect(html).not.toContain("<select");
    expect(html).not.toContain('role="combobox"');
  });

  it("an open class-i block offers \"accept and preview\"; a class-ii block the view's ways out", () => {
    const html = body(
      preview({
        ready: false,
        previewHash: null,
        previewToken: null,
        rounds: [],
        blocks: [block("ROUNDS_LIMIT_REACHED", true, false), block("ENGINE_FAILED", false, false)],
      }),
    );
    expect(html).toContain("reason of ROUNDS_LIMIT_REACHED");
    expect(html).toContain('data-testid="round-preview-accept-ROUNDS_LIMIT_REACHED"');
    expect(html).toContain("reason of ENGINE_FAILED");
    expect(html).not.toContain('data-testid="round-preview-accept-ENGINE_FAILED"');
    expect(html).toContain('data-testid="blocked-workaround-pairManually"');
    // Only the actions the view can perform.
    expect(html).not.toContain('data-testid="blocked-workaround-enterResults"');
  });

  it("an accepted block says what creating the round will also do", () => {
    const html = body(preview({ blocks: [block("ROUNDS_LIMIT_REACHED", true, true)] }));
    expect(html).toContain('data-testid="round-preview-accepted"');
    expect(html).toContain("consequence of ROUNDS_LIMIT_REACHED");
    expect(html).not.toContain('data-testid="round-preview-accept-ROUNDS_LIMIT_REACHED"');
  });

  it("a whole schedule is paged one round at a time", () => {
    const p = preview({ rounds: [individualRound(1), individualRound(2), individualRound(3)] });
    const html = body(p, 1);
    expect(html).toContain('data-testid="round-preview-prev"');
    expect(html).toContain('data-testid="round-preview-next"');
    expect(html).toContain("roundOf");
  });

  it("a team round lists the matches with their boards and the match points before the round", () => {
    const round: PreviewRound = {
      ...individualRound(1),
      pairings: [],
      teamPairings: [
        {
          id: "m1",
          homeTeam: { id: "t1", name: "Rochade", shortName: null },
          awayTeam: { id: "t2", name: "Springer", shortName: null },
          homeScore: 0,
          awayScore: 0,
          isManual: false,
          koBracketSlot: null,
          koMatchNumber: null,
          boardPairings: [
            {
              id: "b1",
              boardNumber: 1,
              result: "NOT_PLAYED",
              whitePlayer: player("a1", "Ada", 2000, 1),
              blackPlayer: player("b1", "Ben", 1950, 3),
            },
          ],
        },
        {
          id: "m2",
          homeTeam: { id: "t3", name: "Turm", shortName: null },
          awayTeam: null,
          homeScore: 2,
          awayScore: 0,
          isManual: false,
          koBracketSlot: null,
          koMatchNumber: null,
          boardPairings: [],
        },
      ],
    };
    const html = body(preview({ rounds: [round], teamScoresBefore: { t1: 2, t2: 0, t3: 1 } }));
    expect(html).toContain('data-testid="round-preview-matches"');
    expect(html).toContain("Rochade");
    expect(html).toContain("Springer");
    expect(html).toContain("(2)");
    expect(html).toContain("Ada");
    expect(html).toContain("Turm");
  });

  it("a decided bracket says what \"complete\" does", () => {
    const html = body(preview({ outcome: "completeTournament", rounds: [] }));
    expect(html).toContain('data-testid="round-preview-outcome"');
    expect(html).toContain("completeTournamentNotice");
  });

  it("a hand-made round is shown as created empty", () => {
    const html = body(preview({ rounds: [{ ...individualRound(3), pairings: [] }] }));
    expect(html).toContain('data-testid="round-preview-empty"');
  });

  it("a plain refusal is said in an alert", () => {
    const html = body(
      preview({ ready: false, rounds: [], refusal: { status: 400, error: "Ratings missing", code: "NO_RATING_FOR_DISPLAY" } }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Ratings missing");
  });
});
