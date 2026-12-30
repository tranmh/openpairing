import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import type { TiebreakType } from "@/generated/prisma/client";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";
import {
  BracketPreview,
  CutTable,
  PlayoffPlanPanel,
  SeedingPreview,
  StageTransitionBody,
  StageTransitionLauncher,
  TransitionPolicyBadge,
  type TransitionDialogState,
} from "../stage-transition-dialog";
import { StageStepper, StageStepperItem } from "../stage-stepper";
import { useTranslations } from "next-intl";
import { bundleTranslator } from "@/test/bundle-translator";
import { AlertDialog, AlertDialogAction } from "@/components/ui/alert-dialog";
import { Dialog } from "@/components/ui/dialog";
import { byTestId, byType, findOne, mountComponent, textOf } from "@/test/component-harness";
import {
  buildCutRows,
  buildStepperItems,
  previewQualifiedIds,
  transitionCounts,
  type QualifierPreviewConflict,
  type QualifierPreviewResponse,
  type RankingRow,
  type SeedRow,
  type StepperStage,
} from "../stage-transition-model";

/**
 * Render matrix, snapshots, static a11y sweep and i18n key existence for the
 * arbiter's transition UX (Phase 9), per src/components/CLAUDE.md's UI/UX QA
 * harness and mirroring stage-builder-render.test.tsx.
 *
 * Same constraints as the builder's render test: no jsdom, so components are
 * rendered with `react-dom/server` (initial hook state renders; effects and
 * events do not). Two consequences shape this file:
 *
 * - Base UI's `Dialog`/`AlertDialog` content lives in a PORTAL, which
 *   react-dom/server does not render. The dialog's body is therefore an exported
 *   component (`StageTransitionBody`) and is snapshotted directly; the launcher
 *   (CTA, dialog state, requests) is driven at the bottom through
 *   src/test/component-harness.ts, which hands out its element tree and handlers.
 * - Everything clickable is covered as a pure state transition in
 *   stage-transition-model.test.ts.
 *
 * The browser half of the harness (axe-core, 3 viewports, dark/light) is
 * docs/qa/multi-stage-transition.md.
 *
 * NOTE on the intl mock (src/test/setup-intl.ts): `useTranslations()` returns the
 * KEY, not an interpolated sentence, so a rendered `t("x", {...})` shows up as
 * `stages.x` and the interpolated values are invisible in the markup. Assertions
 * about interpolated content (the tiebreak label on the cut line, the named byes)
 * therefore live in stage-transition-model.test.ts (the values) plus the
 * launcher block at the bottom (the request bodies).
 */

vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
}));

const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/client/api-fetch", () => ({ apiFetch }));

const BUCHHOLZ = "BUCHHOLZ" as TiebreakType;
const SONNEBORN = "SONNEBORN_BERGER" as TiebreakType;

const NAMES: Record<string, string> = {
  p1: "Anna Albrecht",
  p2: "Bernd Bauer",
  p3: "Carla Conrad",
  p4: "Dieter Drews",
  p5: "Eva Engel",
  p6: "Frank Fuchs",
  t1: "SC Alpha",
  t2: "SC Beta",
};

function row(id: string, rank: number, score: number, over: Partial<RankingRow> = {}): RankingRow {
  return {
    playerId: id,
    rank,
    score,
    tiebreaks: [{ type: BUCHHOLZ, value: score * 2 }],
    ...over,
  };
}

function ranking(): RankingRow[] {
  return [
    row("p1", 1, 5),
    row("p2", 2, 4),
    row("p3", 3, 3.5),
    row("p4", 4, 3),
    row("p5", 5, 2),
    row("p6", 6, 1),
  ];
}

function seeds(ids: string[]): SeedRow[] {
  return ids.map((id, i) => ({ seed: i + 1, entryRank: i + 1, playerId: id }));
}

function preview(over: Partial<QualifierPreviewResponse> = {}): QualifierPreviewResponse {
  const ids = ["p1", "p2", "p3", "p4"];
  return {
    stageId: "s0",
    nextStageId: "s1",
    kind: "individual",
    k: 4,
    policy: "TIEBREAK",
    seeding: "PRESERVE_RANK",
    qualified: ids.map((id, i) => ({ entrantId: id, rank: i + 1, score: 5 - i })),
    eliminated: [
      { entrantId: "p5", rank: 5, score: 2 },
      { entrantId: "p6", rank: 6, score: 1 },
    ],
    tiesAtCut: [],
    withdrawnSkipped: [],
    nextStageSeeding: seeds(ids),
    previewHash: "hash-1",
    stage: { id: "s0", index: 0, name: "Vorrunde" },
    nextStage: { id: "s1", index: 1, name: "Endrunde", pairingSystem: "KNOCKOUT" },
    rule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
    ranking: ranking(),
    ...over,
  };
}

function rowsOf(p: QualifierPreviewResponse) {
  return buildCutRows({
    ranking: p.ranking,
    kind: p.kind,
    qualifiedIds: previewQualifiedIds(p),
    tiesAtCut: p.tiesAtCut,
    withdrawnSkipped: p.withdrawnSkipped,
    playoff: p.playoff ?? null,
  });
}

function render(element: React.ReactElement): string {
  return renderToStaticMarkup(element);
}

function bodyProps(state: TransitionDialogState, over: Partial<React.ComponentProps<typeof StageTransitionBody>> = {}) {
  const selected =
    state.kind === "preview" ? previewQualifiedIds(state.preview) : new Set<string>();
  return {
    state,
    names: NAMES,
    selected,
    overrideMode: false,
    onToggle: () => {},
    onToggleOverrideMode: () => {},
    ...over,
  } satisfies React.ComponentProps<typeof StageTransitionBody>;
}

function stage(over: Partial<StepperStage> & { id: string; index: number }): StepperStage {
  return {
    name: `Stufe ${over.index + 1}`,
    pairingSystem: "SWISS",
    status: "PENDING",
    isPlayoff: false,
    roundCount: 0,
    ...over,
  };
}

// ─── Stepper ───────────────────────────────────────────────────────────────

describe("StageStepper", () => {
  it("renders NOTHING for a single-stage tournament — the zero-DOM-change pin", () => {
    expect(
      render(
        <StageStepper tournamentId="t1" stages={[stage({ id: "s0", index: 0 })]} activeStageId="s0" />,
      ),
    ).toBe("");
    expect(render(<StageStepper tournamentId="t1" stages={[]} activeStageId={null} />)).toBe("");
  });

  it("renders one cell per stage, in index order, inside a labelled nav > ol", () => {
    const stages = [
      stage({ id: "s1", index: 1, pairingSystem: "KNOCKOUT" }),
      stage({ id: "s0", index: 0, status: "ACTIVE", roundCount: 4 }),
    ];
    const html = render(
      <StageStepper tournamentId="t1" stages={stages} activeStageId="s0" />,
    );
    expect(html).toContain('aria-label="stages.stepper.navLabel"');
    expect(html).toContain("<ol");
    expect((html.match(/data-testid="stage-stepper-item"/g) ?? []).length).toBe(2);
    expect(html.indexOf('data-stage-index="0"')).toBeLessThan(html.indexOf('data-stage-index="1"'));
  });

  it("marks the current stage with aria-current=step and nothing else", () => {
    const stages = [
      stage({ id: "s0", index: 0, status: "COMPLETED", roundCount: 4 }),
      stage({ id: "s1", index: 1, status: "ACTIVE", roundCount: 1, pairingSystem: "KNOCKOUT" }),
    ];
    const html = render(<StageStepper tournamentId="t1" stages={stages} activeStageId="s1" />);
    expect((html.match(/aria-current="step"/g) ?? []).length).toBe(1);
  });

  it("badges a Stichkampf mini-stage", () => {
    const item = buildStepperItems(
      [stage({ id: "po", index: 1, isPlayoff: true }), stage({ id: "s0", index: 0 })],
      "po",
    )[1];
    expect(render(<StageStepperItem item={item} />)).toContain("stages.stepper.playoffBadge");
  });

  it("prints the status and the played-round count", () => {
    const item = buildStepperItems(
      [stage({ id: "s0", index: 0, status: "COMPLETED", roundCount: 5 }), stage({ id: "s1", index: 1 })],
      "s1",
    )[0];
    const html = render(<StageStepperItem item={item} />);
    expect(html).toContain("stages.stepper.status.COMPLETED");
    expect(html).toContain("stages.stepper.roundsPlayed");
  });

  it("offers the reopen affordance only where the model allows it", () => {
    const stages = [
      stage({ id: "s0", index: 0, status: "COMPLETED", roundCount: 5 }),
      stage({ id: "s1", index: 1, pairingSystem: "KNOCKOUT" }),
    ];
    const open = render(<StageStepper tournamentId="t1" stages={stages} activeStageId="s1" />);
    expect(open).toContain("stages.stepper.reopen");
    const readOnly = render(
      <StageStepper tournamentId="t1" stages={stages} activeStageId="s1" readOnly />,
    );
    expect(readOnly).not.toContain("stages.stepper.reopen");
  });
});

// ─── Dialog body: render matrix ────────────────────────────────────────────

describe("StageTransitionBody — render matrix", () => {
  it("loading state says so and shows no table", () => {
    const html = render(<StageTransitionBody {...bodyProps({ kind: "loading" })} />);
    expect(html).toContain("stages.transition.loading");
    expect(html).not.toContain("transition-cut-table");
  });

  it("error state is a live region carrying the server's own sentence", () => {
    const html = render(
      <StageTransitionBody {...bodyProps({ kind: "error", message: "Serversatz." })} />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Serversatz.");
  });

  it("TIEBREAK preview: policy badge, cut table, cut line, seeding and bracket", () => {
    const html = render(<StageTransitionBody {...bodyProps({ kind: "preview", preview: preview() })} />);
    expect(html).toContain('data-policy="TIEBREAK"');
    expect(html).toContain("stages.transition.policyHelp.TIEBREAK");
    expect((html.match(/data-testid="transition-cut-row"/g) ?? []).length).toBe(6);
    expect((html.match(/data-testid="transition-cut-line"/g) ?? []).length).toBe(1);
    expect(html).toContain("stages.transition.seedingHeading");
    expect(html).toContain("stages.transition.bracketHeading");
    // Names, not ids.
    expect(html).toContain("Anna Albrecht");
    expect(html).not.toContain(">p1<");
  });

  it("highlights the tie-at-cut rows and names the deciding tiebreak", () => {
    const p = preview({
      tiesAtCut: [
        {
          score: 3,
          entrantIds: ["p4", "p5"],
          qualifiedEntrantIds: ["p4"],
          eliminatedEntrantIds: ["p5"],
          decidedBy: SONNEBORN,
        },
      ],
    });
    const html = render(<StageTransitionBody {...bodyProps({ kind: "preview", preview: p })} />);
    expect((html.match(/data-tie-at-cut="true"/g) ?? []).length).toBe(2);
    // The deciding tiebreak is named ON the cut line (the label itself is
    // interpolated, which the intl mock elides — see the file header).
    expect(html).toMatch(
      /data-testid="transition-cut-line"[\s\S]*?stages\.transition\.cutLine — stages\.transition\.decidedBy/,
    );
  });

  it("marks a withdrawn entrant and reports the skip", () => {
    const r = ranking();
    r[1] = row("p2", 2, 4, { withdrawn: true });
    const p = preview({
      ranking: r,
      qualified: ["p1", "p3", "p4", "p5"].map((id, i) => ({ entrantId: id, rank: i + 1, score: 4 - i })),
      withdrawnSkipped: ["p2"],
      nextStageSeeding: seeds(["p1", "p3", "p4", "p5"]),
    });
    const html = render(<StageTransitionBody {...bodyProps({ kind: "preview", preview: p })} />);
    expect(html).toContain('data-withdrawn="true"');
    expect(html).toContain("stages.transition.withdrawnMarker");
    expect(html).toContain("stages.transition.withdrawnSkipped");
    // Still ONE cut line: the withdrawal inside the block must not split it.
    expect((html.match(/data-testid="transition-cut-line"/g) ?? []).length).toBe(1);
  });

  it("PLAYOFF preview: Stichkampf panel with the notice, the seats and the entrants", () => {
    const p = preview({
      policy: "PLAYOFF",
      k: 3,
      qualified: ["p1", "p2", "p3"].map((id, i) => ({ entrantId: id, rank: i + 1, score: 5 - i })),
      nextStageSeeding: seeds(["p1", "p2", "p3"]),
      rule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "PLAYOFF" },
      playoff: {
        tiedEntrantIds: ["p4", "p5"],
        disputedSeats: 1,
        definiteQualifierIds: ["p1", "p2", "p3"],
        expectedQualifierCount: 4,
        pairingSystem: "KNOCKOUT",
        cutRank: 4,
        score: 3,
      },
    });
    const html = render(<StageTransitionBody {...bodyProps({ kind: "preview", preview: p })} />);
    expect(html).toContain('data-policy="PLAYOFF"');
    expect(html).toContain("stages.transition.playoffNotice");
    expect(html).toContain("stages.transition.playoffSeats");
    expect(html).toContain("stages.transition.playoffSystem");
    expect((html.match(/data-testid="transition-playoff-entrant"/g) ?? []).length).toBe(2);
    expect(html).toContain("Dieter Drews");
  });

  it("ALL_ADVANCE preview: enlarged bracket with the padded size and named byes", () => {
    const ids = ["p1", "p2", "p3", "p4", "p5"];
    const p = preview({
      policy: "ALL_ADVANCE",
      k: 5,
      rule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "ALL_ADVANCE" },
      qualified: ids.map((id, i) => ({ entrantId: id, rank: i + 1, score: 5 - i })),
      eliminated: [{ entrantId: "p6", rank: 6, score: 1 }],
      nextStageSeeding: seeds(ids),
    });
    const html = render(<StageTransitionBody {...bodyProps({ kind: "preview", preview: p })} />);
    expect(html).toContain("stages.transition.allAdvanceNotice");
    // 5 into 8 → four first-round matches, three of them byes. Which side is a
    // bye is interpolated into `bracketPair`, so the count is asserted on the
    // model (bracketPairsFromSeeding) and only the match count here.
    expect((html.match(/data-testid="transition-bracket-pair"/g) ?? []).length).toBe(4);
  });

  it("omits the bracket preview for a non-bracket next stage", () => {
    const p = preview({
      nextStage: { id: "s1", index: 1, name: "Finalgruppe", pairingSystem: "ROUND_ROBIN" },
    });
    const html = render(<StageTransitionBody {...bodyProps({ kind: "preview", preview: p })} />);
    expect(html).toContain("stages.transition.seedingHeading");
    expect(html).not.toContain("stages.transition.bracketHeading");
  });

  it("override mode adds a per-row toggle and the live count check", () => {
    const p = preview();
    const html = render(
      <StageTransitionBody
        {...bodyProps({ kind: "preview", preview: p }, {
          overrideMode: true,
          selected: new Set(["p1", "p2", "p3"]),
        })}
      />,
    );
    expect((html.match(/aria-pressed=/g) ?? []).length).toBe(6);
    expect(html).toContain("stages.transition.overrideCount");
    expect(html).toContain("stages.transition.overrideMismatch");
    expect(html).toContain('role="alert"');
  });

  it("override mode at the right count reports no mismatch", () => {
    const p = preview();
    const html = render(
      <StageTransitionBody
        {...bodyProps({ kind: "preview", preview: p }, {
          overrideMode: true,
          selected: previewQualifiedIds(p),
        })}
      />,
    );
    expect(html).toContain("stages.transition.overrideCount");
    expect(html).not.toContain("stages.transition.overrideMismatch");
  });

  it("mandatory-override state explains itself and forces the toggle column", () => {
    const conflict: QualifierPreviewConflict = {
      code: "STAGE_ARBITER_MUST_RESOLVE",
      error: "Punktgleich in allen Feinwertungen.",
      details: { previewHash: "hash-1", expectedQualifierCount: 4, tiedEntrantIds: ["p4", "p5"] },
      ranking: ranking(),
      rule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      stage: { id: "s0", index: 0, name: "Vorrunde" },
      nextStage: { id: "s1", index: 1, name: "Endrunde", pairingSystem: "KNOCKOUT" },
    };
    const html = render(
      <StageTransitionBody
        {...bodyProps({ kind: "override", conflict }, { selected: new Set(["p1", "p2", "p3", "p4"]) })}
      />,
    );
    expect(html).toContain("transition-override-required");
    expect(html).toContain("Punktgleich in allen Feinwertungen.");
    expect(html).toContain("stages.transition.overrideRequired");
    expect((html.match(/aria-pressed=/g) ?? []).length).toBe(6);
    // No seeding / bracket preview: there is no computed cut to preview yet.
    expect(html).not.toContain("stages.transition.seedingHeading");
  });

  it("renders a team cut table from teamIds", () => {
    const html = render(
      <CutTable
        rows={buildCutRows({
          ranking: [
            { teamId: "t1", rank: 1, score: 4, tiebreaks: [] },
            { teamId: "t2", rank: 2, score: 2, tiebreaks: [] },
          ],
          kind: "team",
          qualifiedIds: new Set(["t1"]),
        })}
        names={NAMES}
      />,
    );
    expect(html).toContain("SC Alpha");
    expect(html).toContain("SC Beta");
  });

  it("SeedingPreview names the teams of a team seeding (and a both-ids seed by its player, as the coalescing read does)", () => {
    // Issue 5 fix round (docs/plans/entropy-refactoring-round-2.md). The
    // interpolated names are invisible under the key-echo intl mock, so this
    // one mount translates with the real English bundle.
    const original = vi.mocked(useTranslations).getMockImplementation();
    vi.mocked(useTranslations).mockImplementation(
      ((namespace?: string) => bundleTranslator(en as Record<string, unknown>, namespace)) as never,
    );
    try {
      const { html } = mountComponent(SeedingPreview, {
        seeding: [
          { seed: 1, entryRank: 1, teamId: "t1" },
          { seed: 2, entryRank: 2, teamId: "t2", playerId: "p1" },
        ],
        names: NAMES,
      }).render();
      expect(html).toContain("Seed 1: SC Alpha (rank 1)");
      expect(html).toContain("Seed 2: Anna Albrecht (rank 2)");
    } finally {
      vi.mocked(useTranslations).mockImplementation(original!);
    }
  });

  it("SeedingPreview renders nothing for an empty roster", () => {
    expect(render(<SeedingPreview seeding={[]} names={NAMES} />)).toBe("");
    expect(render(<BracketPreview seeding={[]} names={NAMES} />)).toBe("");
  });
});

// ─── Snapshots ─────────────────────────────────────────────────────────────

describe("snapshots", () => {
  it("StageStepper (Swiss → KO, qualifier completed)", () => {
    const stages = [
      stage({ id: "s0", index: 0, name: "Vorrunde", status: "COMPLETED", roundCount: 5 }),
      stage({ id: "s1", index: 1, name: "Endrunde", pairingSystem: "KNOCKOUT" }),
    ];
    expect(
      render(<StageStepper tournamentId="t1" stages={stages} activeStageId="s1" />),
    ).toMatchSnapshot();
  });

  it("StageTransitionBody (TIEBREAK preview)", () => {
    expect(
      render(<StageTransitionBody {...bodyProps({ kind: "preview", preview: preview() })} />),
    ).toMatchSnapshot();
  });

  it("StageTransitionBody (override mode)", () => {
    const p = preview();
    expect(
      render(
        <StageTransitionBody
          {...bodyProps({ kind: "preview", preview: p }, {
            overrideMode: true,
            selected: new Set(["p1", "p2", "p3"]),
          })}
        />,
      ),
    ).toMatchSnapshot();
  });

  it("CutTable (tie at cut, amber block)", () => {
    const p = preview({
      tiesAtCut: [
        {
          score: 3,
          entrantIds: ["p4", "p5"],
          qualifiedEntrantIds: ["p4"],
          eliminatedEntrantIds: ["p5"],
          decidedBy: SONNEBORN,
        },
      ],
    });
    expect(render(<CutTable rows={rowsOf(p)} names={NAMES} />)).toMatchSnapshot();
  });

  it("PlayoffPlanPanel (two tied entrants, one seat)", () => {
    expect(
      render(
        <PlayoffPlanPanel
          playoff={{
            tiedEntrantIds: ["p4", "p5"],
            disputedSeats: 1,
            definiteQualifierIds: ["p1", "p2", "p3"],
            expectedQualifierCount: 4,
            pairingSystem: "KNOCKOUT",
            cutRank: 4,
            score: 3,
          }}
          names={NAMES}
        />,
      ),
    ).toMatchSnapshot();
  });

  it("BracketPreview (5 into 8, byes to the top seeds)", () => {
    expect(
      render(
        <BracketPreview
          seeding={seeds(["p1", "p2", "p3", "p4", "p5"])}
          names={NAMES}
          enlargedFrom={5}
        />,
      ),
    ).toMatchSnapshot();
  });

  it.each(["TIEBREAK", "PLAYOFF", "ALL_ADVANCE"] as const)(
    "TransitionPolicyBadge (%s)",
    (policy) => {
      expect(render(<TransitionPolicyBadge policy={policy} />)).toMatchSnapshot();
    },
  );
});

// ─── Static a11y sweep ─────────────────────────────────────────────────────

/**
 * Values of one attribute. The leading `\s` matters: without it `id="…"` also
 * matches `data-testid="…"` / `data-entrant-id="…"`, which would make the
 * duplicate-id check fire on every test-hook attribute.
 */
function attrs(html: string, attr: string): string[] {
  return [...html.matchAll(new RegExp(`\\s${attr}="([^"]*)"`, "gi"))].map((m) => m[1]);
}

function checkA11y(html: string, label: string) {
  const ids = attrs(html, "id");
  expect(new Set(ids).size, `${label}: duplicate id attributes`).toBe(ids.length);

  for (const target of attrs(html, "for")) {
    expect(ids, `${label}: <label for="${target}"> has no matching element`).toContain(target);
  }
  for (const target of attrs(html, "aria-labelledby")) {
    expect(ids, `${label}: aria-labelledby="${target}" has no matching element`).toContain(target);
  }
  for (const tag of html.match(/<input\b[^>]*>/g) ?? []) {
    if (/aria-hidden="true"|type="hidden"/.test(tag)) continue;
    // A checkbox wrapped in its own <label> needs no `for=` — react-dom/server
    // renders the wrapper, so accept either wiring.
    const wrapped = new RegExp(`<label[^>]*>(?:(?!</label>)[\\s\\S])*${tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(html);
    const id = tag.match(/id="([^"]*)"/)?.[1];
    const named = wrapped || (id && attrs(html, "for").includes(id)) || /aria-label(?:ledby)?="/.test(tag);
    expect(named, `${label}: unlabelled input ${tag}`).toBe(true);
  }
  for (const button of html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []) {
    const hasAria = /aria-label(?:ledby)?="[^"]+"/.test(button);
    const text = button.replace(/<[^>]*>/g, "").trim();
    expect(
      hasAria || text.length > 0,
      `${label}: button without accessible name: ${button.slice(0, 120)}`,
    ).toBe(true);
  }
  // Tables must carry a header row; the cut line is a full-width row inside the
  // same table, so its colSpan has to match the header's column count.
  for (const table of html.match(/<table\b[\s\S]*?<\/table>/g) ?? []) {
    const columns = (table.match(/<th\b/g) ?? []).length;
    if (columns === 0) continue;
    for (const span of attrs(table, "colspan")) {
      expect(Number(span), `${label}: colSpan ${span} != ${columns} header cells`).toBe(columns);
    }
  }
}

describe("static a11y sweep (the structural rules axe would flag)", () => {
  it("stepper", () => {
    const stages = [
      stage({ id: "s0", index: 0, status: "COMPLETED", roundCount: 5 }),
      stage({ id: "po", index: 1, isPlayoff: true }),
      stage({ id: "s2", index: 2, pairingSystem: "KNOCKOUT" }),
    ];
    checkA11y(render(<StageStepper tournamentId="t1" stages={stages} activeStageId="po" />), "stepper");
  });

  it("dialog body in every state", () => {
    const states: [string, TransitionDialogState][] = [
      ["loading", { kind: "loading" }],
      ["error", { kind: "error", message: "x" }],
      ["preview", { kind: "preview", preview: preview() }],
      [
        "override",
        {
          kind: "override",
          conflict: {
            code: "STAGE_ARBITER_MUST_RESOLVE",
            error: "x",
            details: { previewHash: "h", expectedQualifierCount: 4 },
            ranking: ranking(),
            rule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
          },
        },
      ],
    ];
    for (const [label, state] of states) {
      checkA11y(render(<StageTransitionBody {...bodyProps(state)} />), label);
    }
  });

  it("dialog body in voluntary override mode (the toggle column)", () => {
    const p = preview();
    checkA11y(
      render(
        <StageTransitionBody
          {...bodyProps({ kind: "preview", preview: p }, {
            overrideMode: true,
            selected: new Set(["p1", "p2", "p3"]),
          })}
        />,
      ),
      "voluntary override",
    );
  });

  it("every per-row toggle names the entrant it acts on", () => {
    const p = preview();
    const html = render(
      <StageTransitionBody
        {...bodyProps({ kind: "preview", preview: p }, {
          overrideMode: true,
          selected: previewQualifiedIds(p),
        })}
      />,
    );
    for (const name of ["Anna Albrecht", "Eva Engel"]) {
      expect(html).toContain(`— ${name}"`);
    }
  });
});

// ─── i18n ──────────────────────────────────────────────────────────────────

function leaf(bundle: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], bundle);
}

describe("i18n keys exist in de + en", () => {
  const KEYS = [
    "stepper.navLabel",
    "stepper.stageLabel",
    "stepper.status.PENDING",
    "stepper.status.ACTIVE",
    "stepper.status.COMPLETED",
    "stepper.playoffBadge",
    "stepper.roundsPlayed",
    "stepper.reopen",
    "stepper.reopenTitle",
    "stepper.reopenBody",
    "stepper.reopenConfirm",
    "stepper.reopenSuccess",
    "transition.cta",
    "transition.ctaHint",
    "transition.dialogTitle",
    "transition.dialogSubtitle",
    "transition.loading",
    "transition.retry",
    "transition.qualifiedHeading",
    "transition.eliminatedHeading",
    "transition.cutLine",
    "transition.decidedBy",
    "transition.withdrawnMarker",
    "transition.withdrawnSkipped",
    "transition.policyHelp.TIEBREAK",
    "transition.policyHelp.PLAYOFF",
    "transition.policyHelp.ALL_ADVANCE",
    "transition.seedingHeading",
    "transition.seedRow",
    "transition.bracketHeading",
    "transition.bracketPair",
    "transition.bye",
    "transition.playoffHeading",
    "transition.playoffNotice",
    "transition.playoffSeats",
    "transition.playoffSystem",
    "transition.allAdvanceNotice",
    "transition.overrideToggle",
    "transition.overrideCount",
    "transition.overrideMismatch",
    "transition.overrideRequired",
    "transition.overrideConfirmTitle",
    "transition.overrideConfirmBody",
    "transition.qualifyAction",
    "transition.unqualifyAction",
    "transition.confirm",
    "transition.closing",
    "transition.success",
    "transition.successPlayoff",
    "transition.staleReloaded",
    // M6 / M7.
    "transition.playoffPendingHeading",
    "transition.overrideGroupCount",
    "transition.withdrawnSelected",
    // Reused from Phase 8 — the badge label is the builder's own tie option.
    "transition.tieOption.TIEBREAK",
    "transition.tieOption.PLAYOFF",
    "transition.tieOption.ALL_ADVANCE",
  ];

  it.each(KEYS)("stages.%s", (key) => {
    expect(typeof leaf(de.stages, key), `de.stages.${key}`).toBe("string");
    expect(typeof leaf(en.stages, key), `en.stages.${key}`).toBe("string");
  });

  it("keeps the placeholders identical between de and en", () => {
    const placeholders = (value: string) =>
      [...value.matchAll(/\{(\w+)[},]/g)].map((m) => m[1]).sort();
    for (const key of KEYS) {
      const deValue = leaf(de.stages, key) as string;
      const enValue = leaf(en.stages, key) as string;
      expect(placeholders(deValue), `stages.${key}`).toEqual(placeholders(enValue));
    }
  });

  it("reuses the existing keys instead of duplicating rank/name/score/confirm", () => {
    for (const key of ["name", "score", "cancel", "confirm", "networkError", "internalServerError"]) {
      expect(typeof (de.common as Record<string, unknown>)[key]).toBe("string");
    }
    expect(typeof (de.standings as Record<string, unknown>).rank).toBe("string");
  });
});

// ─── Launcher (CTA, dialog state, requests) ─────────────────────────────────
//
// Driven through src/test/component-harness.ts: the launcher's own element
// tree carries the CTA, the Dialog / AlertDialog `open` props, the body's
// callbacks and the confirm button, so a test clicks, awaits the request and
// renders again. Requests go through the mocked `apiFetch`.

describe("StageTransitionLauncher", () => {
  const BASE = "/api/tournaments/t1/stages/s0";
  type Tree = ReturnType<ReturnType<typeof mountComponent>["render"]>["tree"];

  function mountLauncher() {
    return mountComponent(StageTransitionLauncher, {
      tournamentId: "t1",
      stageId: "s0",
      stageName: "Vorrunde",
      nextStageName: "Endrunde",
      entrantNames: NAMES,
    });
  }

  const cta = (tree: Tree) => findOne(tree, byTestId("stage-close-cta"), "CTA");
  const confirm = (tree: Tree) => findOne(tree, byTestId("stage-close-confirm"), "confirm");
  const body = (tree: Tree) => findOne(tree, byType(StageTransitionBody), "body");
  const dialogOpen = (tree: Tree) => findOne(tree, byType(Dialog)).props.open;
  const confirmDialog = (tree: Tree) => findOne(tree, byType(AlertDialog), "override confirm");
  const closeCalls = () => apiFetch.mock.calls.filter(([url]) => url === `${BASE}/close`);
  const previewCalls = () => apiFetch.mock.calls.filter(([url]) => url === `${BASE}/qualifiers`);

  /** Click the CTA with the qualifier preview answering `answer`; render the loaded dialog. */
  async function open(answer: unknown) {
    const m = mountLauncher();
    apiFetch.mockResolvedValueOnce(answer);
    (cta(m.render().tree).props.onClick as () => void)();
    await vi.waitFor(() => expect(body(m.render().tree).props.state).not.toEqual({ kind: "loading" }));
    return m;
  }

  /** Press the dialog's confirm; resolves once the close request settled. */
  async function pressConfirm(m: ReturnType<typeof mountLauncher>) {
    const before = closeCalls().length;
    (confirm(m.render().tree).props.onClick as () => void)();
    expect(closeCalls()).toHaveLength(before + 1);
    // Let the mocked response and the handler's follow-up settle.
    await new Promise((r) => setTimeout(r, 0));
  }

  const ok = (data: unknown) => ({ ok: true, status: 200, data });
  const fail = (status: number, body: unknown) => ({ ok: false, status, body });

  let alertSpy: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.clearAllMocks();
    apiFetch.mockReset();
    alertSpy = vi.fn();
    vi.stubGlobal("alert", alertSpy);
  });
  afterEach(() => {
    // sonner, never alert()
    expect(alertSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("labels the CTA with the plan's sentence; clicking it opens the dialog and loads the preview", async () => {
    const m = mountLauncher();
    const { html, tree } = m.render();
    expect(html).toMatch(/data-testid="stage-close-cta"[^>]*>stages\.transition\.cta/);
    expect(dialogOpen(tree)).toBe(false);
    expect(apiFetch).not.toHaveBeenCalled();

    apiFetch.mockResolvedValueOnce(ok(preview()));
    (cta(tree).props.onClick as () => void)();
    expect(dialogOpen(m.render().tree)).toBe(true);
    expect(previewCalls()).toHaveLength(1);
    await vi.waitFor(() => expect(body(m.render().tree).props.state).toEqual({ kind: "preview", preview: preview() }));
    expect(body(m.render().tree).props.selected).toEqual(new Set(["p1", "p2", "p3", "p4"]));
  });

  it("a stale close re-fetches the preview (toast), never silently retries the close", async () => {
    const m = await open(ok(preview()));
    apiFetch
      .mockResolvedValueOnce(fail(409, { code: "STAGE_STALE_PREVIEW", error: "stale" }))
      .mockResolvedValueOnce(ok(preview({ previewHash: "hash-2" })));
    await pressConfirm(m);
    await vi.waitFor(() => expect(previewCalls()).toHaveLength(2));
    expect(closeCalls()).toHaveLength(1);
    expect(toast.warning).toHaveBeenCalledWith("stages.transition.staleReloaded");
    await vi.waitFor(() =>
      expect((body(m.render().tree).props.state as { preview?: { previewHash: string } }).preview?.previewHash).toBe("hash-2"),
    );
  });

  it("sends the previewHash, and confirmedQualifierIds only in an override", async () => {
    const m = await open(ok(preview()));
    apiFetch.mockResolvedValue(ok({}));
    await pressConfirm(m);
    expect(closeCalls()).toHaveLength(1);
    expect(closeCalls()[0][1]).toMatchObject({ method: "POST", body: { previewHash: "hash-1" } });
    expect(closeCalls()[0][1].body).not.toHaveProperty("confirmedQualifierIds");

    // Voluntary override with the computed selection: no confirm dialog needed, ids sent.
    const m2 = await open(ok(preview()));
    apiFetch.mockResolvedValue(ok({}));
    (body(m2.render().tree).props.onToggleOverrideMode as (next: boolean) => void)(true);
    await pressConfirm(m2);
    expect(closeCalls()).toHaveLength(2);
    expect(closeCalls()[1][1].body).toEqual({
      previewHash: "hash-1",
      confirmedQualifierIds: ["p1", "p2", "p3", "p4"],
    });
  });

  it("takes the previewHash from the 409's details in mandatory-override mode", async () => {
    const conflict = {
      code: "STAGE_ARBITER_MUST_RESOLVE",
      error: "Die Feinwertung trennt die Teilnehmer nicht.",
      details: { previewHash: "hash-409", expectedQualifierCount: 2 },
      ranking: [row("p1", 1, 5), row("p2", 2, 4), row("p3", 3, 3)],
      rule: { kind: "TOP_K", k: 2, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
    };
    const m = await open(fail(409, conflict));
    expect(body(m.render().tree).props.state).toEqual({ kind: "override", conflict });
    // The mandatory override always asks first …
    (confirm(m.render().tree).props.onClick as () => void)();
    expect(closeCalls()).toHaveLength(0);
    const dialog = confirmDialog(m.render().tree);
    expect(dialog.props.open).toBe(true);
    // … and the confirm dialog's action sends the conflict's hash with the picks.
    apiFetch.mockResolvedValue(ok({}));
    const action = findOne(dialog, byType(AlertDialogAction), "override confirm action");
    (action.props.onClick as () => void)();
    await vi.waitFor(() => expect(closeCalls()).toHaveLength(1));
    expect(closeCalls()[0][1].body).toEqual({
      previewHash: "hash-409",
      confirmedQualifierIds: ["p1", "p2"],
    });
  });

  it("gates a differing selection behind a confirm dialog", async () => {
    const m = await open(ok(preview()));
    const props = () => body(m.render().tree).props;
    (props().onToggleOverrideMode as (next: boolean) => void)(true);
    (props().onToggle as (id: string) => void)("p4");
    (props().onToggle as (id: string) => void)("p5");
    const { tree } = m.render();
    expect(confirm(tree).props.disabled).toBe(false);
    (confirm(tree).props.onClick as () => void)();
    expect(closeCalls()).toHaveLength(0);
    const dialog = confirmDialog(m.render().tree);
    expect(dialog.props.open).toBe(true);
    expect(textOf(dialog)).toContain("stages.transition.overrideConfirmTitle");
  });

  it("blocks confirmation while the override count is wrong, per group as well", async () => {
    const m = await open(ok(preview()));
    const props = () => body(m.render().tree).props;
    (props().onToggleOverrideMode as (next: boolean) => void)(true);
    expect(confirm(m.render().tree).props.disabled).toBe(false);
    (props().onToggle as (id: string) => void)("p4"); // 3 of 4
    expect(confirm(m.render().tree).props.disabled).toBe(true);
    // Leaving override mode restores the computed cut.
    (props().onToggleOverrideMode as (next: boolean) => void)(false);
    expect(props().selected).toEqual(new Set(["p1", "p2", "p3", "p4"]));
    expect(confirm(m.render().tree).props.disabled).toBe(false);

    // M6 — the right TOTAL, the wrong shape: both picks from group A.
    const grouped = preview({
      k: 2,
      qualified: [
        { entrantId: "p1", rank: 1, score: 3 },
        { entrantId: "p3", rank: 1, score: 3 },
      ],
      ranking: [
        row("p1", 1, 3, { groupIndex: 0, groupLabel: "Gruppe A" }),
        row("p2", 2, 2, { groupIndex: 0, groupLabel: "Gruppe A" }),
        row("p3", 1, 3, { groupIndex: 1, groupLabel: "Gruppe B" }),
        row("p4", 2, 2, { groupIndex: 1, groupLabel: "Gruppe B" }),
      ],
      rule: { kind: "TOP_K_PER_GROUP", k: 1, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" },
    });
    const g = await open(ok(grouped));
    const gProps = () => body(g.render().tree).props;
    (gProps().onToggleOverrideMode as (next: boolean) => void)(true);
    expect(confirm(g.render().tree).props.disabled).toBe(false);
    (gProps().onToggle as (id: string) => void)("p3");
    (gProps().onToggle as (id: string) => void)("p2");
    expect(gProps().selected).toEqual(new Set(["p1", "p2"]));
    expect(confirm(g.render().tree).props.disabled).toBe(true);
  });

  it("toasts and refreshes on success, distinguishing an inserted playoff", async () => {
    const m = await open(ok(preview()));
    apiFetch.mockResolvedValueOnce(ok({}));
    await pressConfirm(m);
    expect(toast.success).toHaveBeenLastCalledWith("stages.transition.success");
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(dialogOpen(m.render().tree)).toBe(false);

    const m2 = await open(ok(preview()));
    apiFetch.mockResolvedValueOnce(ok({ playoffInserted: true }));
    await pressConfirm(m2);
    expect(toast.success).toHaveBeenLastCalledWith("stages.transition.successPlayoff");
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it("a fatal close shows the server's sentence in a toast and in the dialog", async () => {
    const m = await open(ok(preview()));
    apiFetch.mockResolvedValueOnce(fail(500, { code: "BOOM", error: "Kaputt." }));
    await pressConfirm(m);
    expect(toast.error).toHaveBeenCalledWith("Kaputt.");
    expect(body(m.render().tree).props.state).toEqual({ kind: "error", message: "Kaputt." });
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

/**
 * M7 — a Stichkampf participant is neither through nor out.
 *
 * Under `tieAtCut: "PLAYOFF"` the preview's `qualified` list holds only the
 * DEFINITE qualifiers, and the dialog counted "everyone else" as eliminated.
 * That is the dialog whose whole purpose is to insert a playoff for those very
 * entrants — it told the arbiter they were knocked out on the screen that
 * announced their tiebreak match.
 *
 * M6 — the override affordances: per-group counters and a withdrawn warning.
 */
describe("playoff, group quota and withdrawn affordances (M6 + M7)", () => {
  function playoffPreview(): QualifierPreviewResponse {
    return preview({
      policy: "PLAYOFF",
      k: 2,
      // Only the definite part, exactly as the route reports it.
      qualified: [
        { entrantId: "p1", rank: 1, score: 5 },
        { entrantId: "p2", rank: 2, score: 4 },
      ],
      eliminated: [{ entrantId: "p6", rank: 6, score: 1 }],
      rule: { kind: "TOP_K", k: 3, seeding: "PRESERVE_RANK", tieAtCut: "PLAYOFF" },
      playoff: {
        tiedEntrantIds: ["p3", "p4", "p5"],
        disputedSeats: 1,
        definiteQualifierIds: ["p1", "p2"],
        expectedQualifierCount: 3,
        pairingSystem: "KNOCKOUT",
        cutRank: 3,
        score: 3,
      },
    });
  }

  it("shows definite qualifiers, playoff participants and eliminated as THREE numbers", () => {
    const p = playoffPreview();
    const html = render(
      <StageTransitionBody
        {...bodyProps({ kind: "preview", preview: p }, { selected: previewQualifiedIds(p) })}
      />,
    );
    expect(html).toContain('data-testid="transition-qualified-count"');
    expect(html).toContain('data-testid="transition-playoff-count"');
    expect(html).toContain('data-testid="transition-eliminated-count"');
    expect(html).toContain("stages.transition.playoffPendingHeading");
  });

  it("the three counts partition the table (nobody is counted twice or lost)", () => {
    const p = playoffPreview();
    const rows = rowsOf(p);
    const counts = transitionCounts({ rows });
    expect([counts.qualified, counts.playoff, counts.eliminated]).toEqual([2, 3, 1]);
    expect(counts.qualified + counts.playoff + counts.eliminated).toBe(rows.length);
  });

  it("a NON-playoff preview renders exactly two counts, as before", () => {
    const html = render(
      <StageTransitionBody {...bodyProps({ kind: "preview", preview: preview() })} />,
    );
    expect(html).toContain('data-testid="transition-qualified-count"');
    expect(html).not.toContain('data-testid="transition-playoff-count"');
    expect(html).toContain('data-testid="transition-eliminated-count"');
  });

  it("renders a per-group counter, marking the short group, in override mode", () => {
    const grouped = preview({
      k: 2,
      // The computed cut of `TOP_K_PER_GROUP` k = 1: one per group.
      qualified: [
        { entrantId: "p1", rank: 1, score: 3, groupIndex: 0, groupLabel: "Gruppe A" },
        { entrantId: "p3", rank: 1, score: 3, groupIndex: 1, groupLabel: "Gruppe B" },
      ],
      ranking: [
        row("p1", 1, 3, { groupIndex: 0, groupLabel: "Gruppe A" }),
        row("p2", 2, 2, { groupIndex: 0, groupLabel: "Gruppe A" }),
        row("p3", 1, 3, { groupIndex: 1, groupLabel: "Gruppe B" }),
        row("p4", 2, 2, { groupIndex: 1, groupLabel: "Gruppe B" }),
      ],
      rule: { kind: "TOP_K_PER_GROUP", k: 1, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" },
    });
    const html = render(
      <StageTransitionBody
        {...bodyProps(
          { kind: "preview", preview: grouped },
          // Both picks from group A: the TOTAL is right, the shape is not.
          { overrideMode: true, selected: new Set(["p1", "p2"]) },
        )}
      />,
    );
    expect(html).toContain('data-testid="transition-override-group-count"');
    expect(html).toContain("stages.transition.overrideGroupCount");
    const flags = [...html.matchAll(/data-group-ok="(true|false)"/g)].map((m) => m[1]);
    expect(flags).toEqual(["false", "false"]);
  });

  it("renders no per-group counter for an ungrouped stage (zero DOM change)", () => {
    const html = render(
      <StageTransitionBody
        {...bodyProps({ kind: "preview", preview: preview() }, { overrideMode: true })}
      />,
    );
    expect(html).not.toContain('data-testid="transition-override-group-count"');
  });

  it("warns — and only warns — when a withdrawn entrant is selected", () => {
    const p = preview({
      ranking: [
        row("p1", 1, 5),
        row("p2", 2, 4, { withdrawn: true }),
        row("p3", 3, 3),
      ],
      k: 2,
    });
    const html = render(
      <StageTransitionBody
        {...bodyProps(
          { kind: "preview", preview: p },
          { overrideMode: true, selected: new Set(["p1", "p2"]) },
        )}
      />,
    );
    expect(html).toContain('data-testid="transition-withdrawn-selected"');
    expect(html).toContain("stages.transition.withdrawnSelected");
    // Warning, not an error: the count line stays green, so confirm stays open.
    expect(html).toContain("var(--bg-ok)");
  });

  it("says nothing when no withdrawn entrant is picked", () => {
    const html = render(
      <StageTransitionBody
        {...bodyProps({ kind: "preview", preview: preview() }, { overrideMode: true })}
      />,
    );
    expect(html).not.toContain('data-testid="transition-withdrawn-selected"');
  });

  it("the mandatory-override state carries both affordances too", () => {
    const conflict = {
      code: "STAGE_ARBITER_MUST_RESOLVE",
      error: "Die Feinwertung trennt die Teilnehmer nicht.",
      details: { previewHash: "h", expectedQualifierCount: 2 },
      ranking: [
        row("p1", 1, 5),
        row("p2", 2, 4, { withdrawn: true }),
        row("p3", 3, 3),
      ],
      rule: { kind: "TOP_K", k: 2, seeding: "PRESERVE_RANK" as const, tieAtCut: "TIEBREAK" as const },
    };
    const html = render(
      <StageTransitionBody
        {...bodyProps(
          { kind: "override", conflict },
          { selected: new Set(["p1", "p2"]) },
        )}
      />,
    );
    expect(html).toContain('data-testid="transition-override-count"');
    expect(html).toContain('data-testid="transition-withdrawn-selected"');
  });
});
