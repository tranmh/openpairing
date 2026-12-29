import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";
import { StageTabs, buildStageTabs, type StageTabItem } from "../stage-tabs";
import {
  bracketEntrantKind,
  pairingViewForStage,
  pairingViewForTournamentType,
} from "@/lib/stages/pairing-view";

/**
 * Render + DOM-pin coverage for the stage tab strip and the per-stage view dispatch
 * (Phase 10, docs/plans/multi-stage-pipeline.md §Public/kiosk, §Round labels), per
 * src/components/CLAUDE.md's UI/UX QA harness and mirroring
 * stage-transition-render.test.tsx.
 *
 * Same constraints as the other component tests in this directory: there is no
 * jsdom, so components render through `react-dom/server` (initial hook state
 * renders, effects and events do not). `useTranslations()` returns the KEY (see
 * src/test/setup-intl.ts), so assertions are about keys and structure.
 *
 * The **zero-DOM-change guarantee for single-stage tournaments** is pinned twice,
 * because it is the one property a regression would hide:
 *
 *  - `StageTabs` renders literally nothing below two tabs (this file), and
 *  - `pairingViewForTournamentType` reproduces the pairings page's original
 *    seven-type ternary chain, so a classic tournament reaches exactly the view
 *    component it always did.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const STAGES = [
  { id: "s0", name: "Vorrunde", isPlayoff: false },
  { id: "sp", name: "Stichkampf", isPlayoff: true },
  { id: "s1", name: "Endrunde", isPlayoff: false },
];

function tabs(overrides: Partial<Parameters<typeof buildStageTabs>[0]> = {}) {
  return buildStageTabs({
    stages: STAGES,
    hrefFor: (key) => `/public/tournaments/x/pairings?stage=${key}`,
    ...overrides,
  });
}

describe("buildStageTabs", () => {
  it("one tab per stage, in the order given, with the caller's hrefs", () => {
    expect(tabs().map((t) => [t.key, t.label, t.href])).toEqual([
      ["s0", "Vorrunde", "/public/tournaments/x/pairings?stage=s0"],
      ["sp", "Stichkampf", "/public/tournaments/x/pairings?stage=sp"],
      ["s1", "Endrunde", "/public/tournaments/x/pairings?stage=s1"],
    ]);
  });

  it("marks a playoff mini-stage", () => {
    expect(tabs().find((t) => t.key === "sp")?.isPlayoff).toBe(true);
    expect(tabs().find((t) => t.key === "s0")?.isPlayoff).toBeUndefined();
  });

  it("appends the Endstand tab only when the caller supplies its label", () => {
    expect(tabs().map((t) => t.key)).not.toContain("final");
    const withFinal = tabs({ finalLabel: "Endstand" });
    expect(withFinal.at(-1)).toEqual({
      key: "final",
      label: "Endstand",
      href: "/public/tournaments/x/pairings?stage=final",
    });
  });

  it("hrefFor keeps the caller in charge of the rest of the query string", () => {
    // A stage tab must never silently drop the round the visitor is looking at.
    const items = tabs({ hrefFor: (key) => `/x?stage=${key}&round=4&category=c1` });
    expect(items[0].href).toBe("/x?stage=s0&round=4&category=c1");
  });
});

describe("StageTabs render", () => {
  it("renders NOTHING for fewer than two tabs (single-stage guarantee)", () => {
    expect(
      renderToStaticMarkup(<StageTabs items={[]} activeKey={null} />),
    ).toBe("");
    expect(
      renderToStaticMarkup(
        <StageTabs items={[tabs()[0]]} activeKey="s0" />,
      ),
    ).toBe("");
  });

  it("marks exactly one tab aria-current, and it is the active one", () => {
    const html = renderToStaticMarkup(
      <StageTabs items={tabs({ finalLabel: "Endstand" })} activeKey="s1" />,
    );
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/data-stage-key="s1"[^>]*aria-current="page"|aria-current="page"[^>]*data-stage-key="s1"/);
  });

  it("the Endstand tab can be the active one", () => {
    const html = renderToStaticMarkup(
      <StageTabs items={tabs({ finalLabel: "Endstand" })} activeKey="final" />,
    );
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain("Endstand");
  });

  it("chip variant uses the public Board-Grid classes, pill variant the dashboard ones", () => {
    const chip = renderToStaticMarkup(<StageTabs items={tabs()} activeKey="s0" />);
    expect(chip).toContain('class="bg-chip on"');
    expect(chip).toContain('class="bg-chip "');

    const pill = renderToStaticMarkup(
      <StageTabs items={tabs()} activeKey="s0" variant="pill" />,
    );
    expect(pill).toContain("bg-primary text-primary-foreground");
    expect(pill).toContain("border bg-background hover:bg-accent");
    expect(pill).not.toContain("bg-chip");
  });

  it("is a labelled nav, hidden in print, with a stable test id", () => {
    const html = renderToStaticMarkup(
      <StageTabs items={tabs()} activeKey="s0" data-testid="stage-pairings-tabs" />,
    );
    expect(html).toContain('aria-label="stages.tabs.navLabel"');
    expect(html).toContain("print:hidden");
    expect(html).toContain('data-testid="stage-pairings-tabs"');
    expect(html.match(/data-testid="stage-tab"/g)).toHaveLength(3);
  });

  it("badges the playoff stage with the stepper's existing key (no duplicate copy)", () => {
    const html = renderToStaticMarkup(<StageTabs items={tabs()} activeKey="s0" />);
    expect(html).toContain("stages.stepper.playoffBadge");
  });

  it("snapshot: three stages plus Endstand, middle tab active", () => {
    expect(
      renderToStaticMarkup(
        <StageTabs items={tabs({ finalLabel: "Endstand" })} activeKey="sp" />,
      ),
    ).toMatchSnapshot();
  });

  it("structural a11y: no duplicate ids, every link has an accessible name", () => {
    const html = renderToStaticMarkup(
      <StageTabs items={tabs({ finalLabel: "Endstand" })} activeKey="s0" />,
    );
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    // Every anchor carries text — an icon-only tab would be unreachable by name.
    const anchors = [...html.matchAll(/<a\b[^>]*>(.*?)<\/a>/g)].map((m) => m[1]);
    expect(anchors).toHaveLength(4);
    for (const inner of anchors) {
      expect(inner.replace(/<[^>]+>/g, "").trim().length).toBeGreaterThan(0);
    }
  });
});

describe("per-stage view dispatch (closes the Phase-9 gap)", () => {
  it("dispatches on the STAGE system: a KO stage reaches the bracket view", () => {
    expect(pairingViewForStage("KNOCKOUT")).toBe("BRACKET");
    expect(pairingViewForStage("KNOCKOUT_TEAM")).toBe("BRACKET");
    expect(pairingViewForStage("SWISS")).toBe("LIST");
    expect(pairingViewForStage("ROUND_ROBIN")).toBe("LIST");
    expect(pairingViewForStage("WAM")).toBe("LIST");
    expect(pairingViewForStage("SWISS_TEAM")).toBe("TEAM");
    expect(pairingViewForStage("RR_TEAM")).toBe("TEAM");
  });

  it("bracketEntrantKind reads Pairing for KNOCKOUT, TeamPairing for KNOCKOUT_TEAM, nothing otherwise", () => {
    expect(bracketEntrantKind("KNOCKOUT")).toBe("individual");
    expect(bracketEntrantKind("KNOCKOUT_TEAM")).toBe("team");
    for (const system of [
      "SWISS",
      "ROUND_ROBIN",
      "WAM",
      "PLACEMENT_BRACKET",
      "SWISS_TEAM",
      "RR_TEAM",
    ] as const) {
      expect(bracketEntrantKind(system)).toBeNull();
    }
  });

  it("a placement bracket goes to the LIST view, not the KO tree", () => {
    // Its rounds hold several independent sub-brackets at once and it never writes
    // `koTotalRounds`; the KO tree would draw one wrong tree instead of the games.
    expect(pairingViewForStage("PLACEMENT_BRACKET")).toBe("LIST");
  });

  it("reproduces the page's original ternary chain for all seven tournament types", () => {
    expect(
      (
        [
          "SWISS",
          "ROUND_ROBIN",
          "WAM",
          "KNOCKOUT",
          "SWISS_TEAM",
          "RR_TEAM",
          "KNOCKOUT_TEAM",
        ] as const
      ).map((type) => [type, pairingViewForTournamentType(type)]),
    ).toEqual([
      ["SWISS", "LIST"],
      ["ROUND_ROBIN", "LIST"],
      ["WAM", "LIST"],
      ["KNOCKOUT", "BRACKET"],
      ["SWISS_TEAM", "TEAM"],
      ["RR_TEAM", "TEAM"],
      ["KNOCKOUT_TEAM", "BRACKET"],
    ]);
  });
});

describe("wiring (source-level, mirroring convert-type-button.test.ts)", () => {
  const pairingsPage = readFileSync(
    join(
      process.cwd(),
      "src/app/(dashboard)/tournaments/[id]/pairings/page.tsx",
    ),
    "utf8",
  );

  it("the dashboard page dispatches on viewKind, never on tournament.type", () => {
    expect(pairingsPage).toContain("pairingViewForStage(selectedStageSystem)");
    expect(pairingsPage).toContain("pairingViewForTournamentType(tournament.type)");
    expect(pairingsPage).toContain('viewKind === "BRACKET"');
    // The old `isKnockout && tournament.type === "KNOCKOUT"` chain is gone.
    expect(pairingsPage).not.toContain('isKnockout && tournament.type === "KNOCKOUT"');
  });

  it("rounds handed to a view are filtered to the selected stage", () => {
    expect(pairingsPage).toContain(
      "allRounds.filter((r) => r.stageId === selectedStage.id)",
    );
  });

  it("the bracket loader is scoped to the stage, so a second bracket cannot inherit the first", () => {
    expect(pairingsPage).toContain("stageId: selectedStage.id");
    expect(pairingsPage).toContain("where: koRoundWhere");
  });

  it("the close CTA is suppressed while a different stage's tab is open", () => {
    expect(pairingsPage).toContain("stageActionVisible");
    expect(pairingsPage).toContain(
      "selectedStage.id === pipeline.transitionReady.stageId",
    );
  });

  it("round labels only reach the views for a multi-stage pipeline", () => {
    expect(pairingsPage).toContain("stageRoundLabelMap");
    expect(pairingsPage).toContain("roundLabels={roundLabels}");
    expect(pairingsPage).toMatch(/const roundLabels = selectedStage\s*\n?\s*\?/);
  });

  it("the hero keeps counting the whole pipeline, not the tab on show", () => {
    expect(pairingsPage).toContain(
      'const completedRoundCount = allRounds.filter((r) => r.status === "COMPLETED").length',
    );
  });
});

describe("i18n keys used by the tab strip exist in de + en", () => {
  it.each(["tabs.navLabel", "stepper.playoffBadge"])("stages.%s", (path) => {
    for (const [locale, bundle] of Object.entries({ de, en })) {
      const value = path
        .split(".")
        .reduce<unknown>(
          (node, key) => (node as Record<string, unknown>)?.[key],
          (bundle as { stages: unknown }).stages,
        );
      expect(value, `${locale}.stages.${path}`).toBeTruthy();
    }
  });

  it("every StageTabItem label comes from the caller, never hardcoded German", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/tournament/stage-tabs.tsx"),
      "utf8",
    );
    // Only the two translated strings are resolved inside the component…
    expect(source.match(/\bt\("/g)).toHaveLength(2);
    // …and the tab text itself is the caller's, so the Endstand label comes from
    // `stages.tabs.finalRanking` at the call site rather than a literal in here.
    expect(source).toContain("{item.label}");
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/"(Endstand|Stichkampf|Vorrunde|Turnierstufen)"/);
  });
});

/** Items used by the snapshot, exported so a reader can see the exact input. */
export const SNAPSHOT_ITEMS: StageTabItem[] = tabs({ finalLabel: "Endstand" });
