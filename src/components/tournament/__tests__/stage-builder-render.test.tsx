import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// Component entries expand to their extracted siblings (src/test/read-component-sources.ts).
import { readComponentSources, readScanSource } from "@/test/read-component-sources";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";
import {
  PipelineSuggestionBanner,
  PresetPicker,
  StageBuilder,
  StageCard,
  StageTransitionStrip,
} from "../stage-builder";
import {
  builderSystems,
  draftsFromPreset,
  entrySizeOf,
  groupCountOf,
  issuesForStage,
  keyServerIssues,
  normalizePipeline,
  pipelineIssues,
  reorderDrafts,
  setStageSystem,
  type BuilderSystem,
  type StageDraft,
} from "../stage-builder-model";
import { suggestPipeline } from "@/lib/wizard/pipeline-suggestion";
import { bundleTranslator } from "@/test/bundle-translator";

/** German preset stage names — the ones the pinned snapshots were taken with. */
const deStageNames = bundleTranslator(de as Record<string, unknown>, "stages");

/**
 * Render matrix, snapshots, static a11y sweep and i18n key existence for the
 * pipeline builder (Phase 8), per src/components/CLAUDE.md's UI/UX QA harness.
 *
 * The harness's axe run and per-viewport screenshots are Playwright-based and
 * need the surface to be reachable in the app; it is not (Phase 9 flips
 * `MULTI_STAGE_WIZARD_ENABLED`), and this repo has no jsdom, so:
 *
 * - components are rendered with `react-dom/server` (initial hook state renders;
 *   effects and events do not run) — enough for markup snapshots and for the
 *   structural a11y rules that axe would flag (orphan `for=`, duplicate `id=`,
 *   controls without an accessible name, missing `aria-expanded`),
 * - the interaction half of the QA harness lives in stage-builder-model.test.ts,
 *   which drives the same state transitions as pure functions,
 * - docs/qa/multi-stage-builder.md carries the full (role x viewport x locale)
 *   matrix as checkboxes, with the axe/screenshot cells marked as Phase 9.
 */

const SRC_DIR = join(__dirname, "..");

/**
 * Neutralize the two id families that are stable *within* a render but arbitrary
 * across runs: React's tree-position-derived `useId()` values (see
 * wizard-dom-pin.test.tsx) and the builder's monotonic draft keys
 * (`nextDraftKey()`, a process-wide counter — its absolute value depends on how
 * many drafts earlier tests created). Both are mapped to sequential tokens in
 * first-appearance order, so every id/for/aria-controls relationship stays fully
 * pinned while the numbering itself cannot break a snapshot.
 */
function normalizeIds(html: string): string {
  const reactIds = new Map<string, string>();
  const draftKeys = new Map<string, string>();
  const token = (match: string, seen: Map<string, string>, prefix: string) => {
    if (!seen.has(match)) seen.set(match, `${prefix}-${seen.size}`);
    return seen.get(match)!;
  };
  return html
    .replace(/base-ui-_[A-Za-z0-9_]+_/g, (m) => token(m, reactIds, "base-ui-id"))
    .replace(/stage-\d+/g, (m) => token(m, draftKeys, "draftkey"));
}

function render(element: React.ReactElement): string {
  return normalizeIds(renderToStaticMarkup(element));
}

function swissToKo(): StageDraft[] {
  return draftsFromPreset("SWISS_TO_KO", { registrationCount: 16, stageName: deStageNames });
}

function cardProps(draft: StageDraft, drafts: StageDraft[], index: number, over: Partial<React.ComponentProps<typeof StageCard>> = {}) {
  return {
    draft,
    index,
    isTerminal: index === drafts.length - 1,
    teamMode: false,
    entrySize: entrySizeOf(drafts, index),
    issues: [],
    canRemove: drafts.length > 1,
    expanded: false,
    onToggleExpanded: () => {},
    onChange: () => {},
    onSystemChange: () => {},
    onTransitionChange: () => {},
    onRemove: () => {},
    ...over,
  } satisfies React.ComponentProps<typeof StageCard>;
}

// ─── Render matrix ─────────────────────────────────────────────────────────

describe("StageBuilder — render matrix", () => {
  it("renders an individual pipeline", () => {
    const html = render(<StageBuilder teamMode={false} initialDrafts={swissToKo()} />);
    expect(html).toContain("stages.builder.terminalBadge");
    expect(html).toContain("stages.preset.title");
    expect(html).toContain("stages.suggestion.title");
  });

  it("renders a team pipeline with the team system labels", () => {
    const drafts = draftsFromPreset("SWISS_TO_KO", { registrationCount: 16, teamMode: true, stageName: deStageNames });
    const html = render(<StageBuilder teamMode initialDrafts={drafts} />);
    // The select's *value* is what SSR renders (Base UI keeps the option list in
    // a portal); which options are offered is `builderSystems`, unit-tested in
    // stage-builder-model.test.ts.
    expect(html).toContain("tournamentType.SWISS_TEAM");
    expect(html).toContain("tournamentType.KNOCKOUT_TEAM");
  });

  it.each(["SWISS_TO_KO", "GROUPS_TO_KO", "SWISS_TO_PLACEMENT"] as const)(
    "renders the %s preset's pipeline without validation errors",
    (preset) => {
      const drafts = draftsFromPreset(preset, { registrationCount: 16, stageName: deStageNames });
      expect(pipelineIssues(drafts)).toEqual([]);
      const html = render(<StageBuilder teamMode={false} initialDrafts={drafts} />);
      expect(html).not.toContain("stages.builder.issuesTitle");
    },
  );

  it("renders every stage system as a card, collapsed and expanded", () => {
    for (const system of [...builderSystems(false), ...builderSystems(true)] as BuilderSystem[]) {
      const drafts = normalizePipeline([
        draftsFromPreset("SWISS_TO_KO", { registrationCount: 16, stageName: deStageNames })[0],
        setStageSystem(swissToKo(), swissToKo()[1].key, system)[1],
      ]);
      for (const expanded of [false, true]) {
        const html = render(
          <StageCard {...cardProps(drafts[1], drafts, 1, { expanded, teamMode: system.endsWith("_TEAM") })} />,
        );
        expect(html.length).toBeGreaterThan(100);
        // Config fields only exist while the block is open.
        expect(/id="draftkey-\d+-config"/.test(html)).toBe(expanded);
      }
    }
  });

  it("shows the Endstand badge on the terminal card only, and the transition strip on the others", () => {
    const drafts = swissToKo();
    const qualifier = render(<StageCard {...cardProps(drafts[0], drafts, 0)} />);
    const terminal = render(<StageCard {...cardProps(drafts[1], drafts, 1)} />);
    expect(qualifier).not.toContain("stages.builder.terminalBadge");
    expect(qualifier).toContain("stages.transition.advanceLabel");
    expect(terminal).toContain("stages.builder.terminalBadge");
    expect(terminal).not.toContain("stages.transition.advanceLabel");
  });

  it("says 'pro Gruppe' on the strip of a grouped stage", () => {
    const drafts = draftsFromPreset("GROUPS_TO_KO", { registrationCount: 16, stageName: deStageNames });
    expect(groupCountOf(drafts[0].config)).toBeGreaterThan(1);
    const html = render(
      <StageTransitionStrip draft={drafts[0]} grouped idPrefix="p-" onChange={() => {}} />,
    );
    expect(html).toContain("stages.transition.advanceSuffixPerGroup");
    expect(html).not.toContain("stages.transition.advanceSuffix<");
  });

  // Review finding 7 (WAM knockout on stages): one per group is a valid cut.
  it("lets a grouped stage advance 1 per group, a whole field at least 2", () => {
    const drafts = draftsFromPreset("GROUPS_TO_KO", { registrationCount: 16, stageName: deStageNames });
    const grouped = render(<StageTransitionStrip draft={drafts[0]} grouped idPrefix="p-" onChange={() => {}} />);
    expect(grouped).toMatch(/<input[^>]*id="p-k"[^>]*min="1"/);
    const field = render(<StageTransitionStrip draft={swissToKo()[0]} grouped={false} idPrefix="p-" onChange={() => {}} />);
    expect(field).toMatch(/<input[^>]*id="p-k"[^>]*min="2"/);
  });

  it("renders nothing for a strip without a rule (terminal stage)", () => {
    const drafts = swissToKo();
    expect(
      render(<StageTransitionStrip draft={drafts[1]} grouped={false} idPrefix="p-" onChange={() => {}} />),
    ).toBe("");
  });

  it("renders validation issues in a live region", () => {
    const drafts = normalizePipeline([{ ...swissToKo()[0], name: "" }, swissToKo()[1]]);
    const html = render(
      <StageCard {...cardProps(drafts[0], drafts, 0, { issues: pipelineIssues(drafts) })} />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("stages.validation.nameRequired");
  });

  it("hides the placement preset from a team event", () => {
    const individual = render(<PresetPicker teamMode={false} onPick={() => {}} />);
    const team = render(<PresetPicker teamMode onPick={() => {}} />);
    expect(individual).toContain("stages.preset.swissToPlacement.name");
    expect(team).not.toContain("stages.preset.swissToPlacement.name");
  });

  it("renders bracket rounds as derived text and Swiss rounds as an input", () => {
    const drafts = swissToKo();
    expect(render(<StageCard {...cardProps(drafts[0], drafts, 0)} />)).toMatch(
      /id="draftkey-\d+-rounds"/,
    );
    const terminal = render(<StageCard {...cardProps(drafts[1], drafts, 1)} />);
    expect(terminal).toContain("stages.builder.roundsDerived");
    expect(terminal).not.toMatch(/id="draftkey-\d+-rounds"/);
  });
});

describe("PipelineSuggestionBanner — render matrix", () => {
  it("asks for the numbers before it suggests anything", () => {
    const html = render(
      <PipelineSuggestionBanner
        teamMode={false}
        expectedParticipants=""
        roundBudget=""
        onExpectedParticipantsChange={() => {}}
        onRoundBudgetChange={() => {}}
        onApply={() => {}}
      />,
    );
    expect(html).toContain("stages.suggestion.participantsLabel");
    expect(html).toContain("stages.suggestion.none");
  });

  it("labels the field 'teams' for a team event", () => {
    const html = render(
      <PipelineSuggestionBanner
        teamMode
        expectedParticipants={16}
        roundBudget=""
        onExpectedParticipantsChange={() => {}}
        onRoundBudgetChange={() => {}}
        onApply={() => {}}
      />,
    );
    expect(html).toContain("stages.suggestion.teamsLabel");
    expect(html).not.toContain("stages.suggestion.participantsLabel");
  });

  it("lists the 27-players / 6-rounds suggestions with an Übernehmen button each", () => {
    const html = render(
      <PipelineSuggestionBanner
        teamMode={false}
        expectedParticipants={27}
        roundBudget={6}
        onExpectedParticipantsChange={() => {}}
        onRoundBudgetChange={() => {}}
        onApply={() => {}}
      />,
    );
    const expected = suggestPipeline(27, { totalRounds: 6 }).length;
    expect(html.match(/stages\.suggestion\.apply/g) ?? []).toHaveLength(expected);
    expect(html).toContain("stages.suggestion.swissToKoWithBudget");
  });
});

// ─── Snapshots ─────────────────────────────────────────────────────────────

describe("snapshots", () => {
  it("StageBuilder (individual, Swiss→KO)", () => {
    expect(render(<StageBuilder teamMode={false} initialDrafts={swissToKo()} />)).toMatchSnapshot();
  });

  it("StageBuilder (team, Swiss→KO)", () => {
    expect(
      render(
        <StageBuilder
          teamMode
          initialDrafts={draftsFromPreset("SWISS_TO_KO", { registrationCount: 16, teamMode: true, stageName: deStageNames })}
        />,
      ),
    ).toMatchSnapshot();
  });

  it("StageCard (Swiss qualifier, transition strip, collapsed)", () => {
    const drafts = swissToKo();
    expect(render(<StageCard {...cardProps(drafts[0], drafts, 0)} />)).toMatchSnapshot();
  });

  it("StageCard (grouped round-robin, config expanded)", () => {
    const drafts = draftsFromPreset("GROUPS_TO_KO", { registrationCount: 16, stageName: deStageNames });
    expect(
      render(<StageCard {...cardProps(drafts[0], drafts, 0, { expanded: true })} />),
    ).toMatchSnapshot();
  });

  it("StageCard (terminal knockout, config expanded)", () => {
    const drafts = swissToKo();
    expect(
      render(<StageCard {...cardProps(drafts[1], drafts, 1, { expanded: true })} />),
    ).toMatchSnapshot();
  });

  it("StageCard (placement bracket, config expanded)", () => {
    const drafts = draftsFromPreset("SWISS_TO_PLACEMENT", { registrationCount: 16, stageName: deStageNames });
    expect(
      render(<StageCard {...cardProps(drafts[1], drafts, 1, { expanded: true })} />),
    ).toMatchSnapshot();
  });

  it("PipelineSuggestionBanner (27 players, 6 rounds)", () => {
    expect(
      render(
        <PipelineSuggestionBanner
          teamMode={false}
          expectedParticipants={27}
          roundBudget={6}
          onExpectedParticipantsChange={() => {}}
          onRoundBudgetChange={() => {}}
          onApply={() => {}}
          onDismiss={() => {}}
        />,
      ),
    ).toMatchSnapshot();
  });
});

// ─── Static a11y sweep ─────────────────────────────────────────────────────

function attrs(html: string, attr: string): string[] {
  return [...html.matchAll(new RegExp(`${attr}="([^"]*)"`, "g"))].map((m) => m[1]);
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

  // Every visible control is either wired to a <label for=…>, labelled by an
  // element, or (Base UI's select trigger) carries its value as text.
  const labelled = new Set(attrs(html, "for"));
  for (const tag of html.match(/<input\b[^>]*>/g) ?? []) {
    if (/aria-hidden="true"|type="hidden"/.test(tag)) continue;
    const id = tag.match(/id="([^"]*)"/)?.[1];
    const named = (id && labelled.has(id)) || /aria-label(?:ledby)?="/.test(tag);
    expect(named, `${label}: unlabelled input ${tag}`).toBe(true);
  }

  for (const button of html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []) {
    const hasAria = /aria-label(?:ledby)?="[^"]+"/.test(button);
    const text = button.replace(/<[^>]*>/g, "").trim();
    expect(hasAria || text.length > 0, `${label}: button without accessible name: ${button.slice(0, 120)}`).toBe(true);
  }
}

describe("static a11y sweep (the structural rules axe would flag)", () => {
  it("StageBuilder (individual)", () => {
    checkA11y(render(<StageBuilder teamMode={false} initialDrafts={swissToKo()} />), "builder");
  });

  it("StageBuilder (team)", () => {
    checkA11y(
      render(
        <StageBuilder
          teamMode
          initialDrafts={draftsFromPreset("SWISS_TO_KO", { registrationCount: 16, teamMode: true, stageName: deStageNames })}
        />,
      ),
      "team builder",
    );
  });

  it("StageBuilder with three stages — ids stay unique across cards", () => {
    const base = draftsFromPreset("SWISS_TO_KO", { registrationCount: 16, stageName: deStageNames });
    const drafts = normalizePipeline([base[0], base[1], swissToKo()[1]]);
    const html = render(<StageBuilder teamMode={false} initialDrafts={drafts} />);
    checkA11y(html, "three-stage builder");
  });

  it("every stage card, expanded (config fields carry per-card ids)", () => {
    for (const system of builderSystems(false)) {
      const base = swissToKo();
      const drafts = setStageSystem(base, base[1].key, system);
      checkA11y(
        render(<StageCard {...cardProps(drafts[1], drafts, 1, { expanded: true })} />),
        `card ${system}`,
      );
    }
  });

  it("suggestion banner and preset picker", () => {
    checkA11y(
      render(
        <PipelineSuggestionBanner
          teamMode={false}
          expectedParticipants={27}
          roundBudget={6}
          onExpectedParticipantsChange={() => {}}
          onRoundBudgetChange={() => {}}
          onApply={() => {}}
          onDismiss={() => {}}
        />,
      ),
      "suggestion banner",
    );
    checkA11y(render(<PresetPicker teamMode={false} onPick={() => {}} />), "preset picker");
  });

  it("marks the collapsible config block with aria-expanded/aria-controls", () => {
    const drafts = swissToKo();
    const collapsed = render(<StageCard {...cardProps(drafts[0], drafts, 0)} />);
    const expanded = render(<StageCard {...cardProps(drafts[0], drafts, 0, { expanded: true })} />);
    expect(collapsed).toContain('aria-expanded="false"');
    expect(expanded).toContain('aria-expanded="true"');
    expect(attrs(expanded, "aria-controls").some((v) => /^draftkey-\d+-config$/.test(v))).toBe(true);
  });

  it("gives the drag handle and the remove button an aria-label (icon-only buttons)", () => {
    const drafts = swissToKo();
    const html = render(
      <StageCard {...cardProps(drafts[0], drafts, 0, { dragHandleProps: { "data-drag": "1" } })} />,
    );
    expect(html).toContain("stages.builder.dragHandle");
    expect(html).toContain("stages.builder.removeStage");
  });

  it("renders the cards as an ordered list (stage order is meaningful)", () => {
    const html = render(<StageBuilder teamMode={false} initialDrafts={swissToKo()} />);
    expect(html).toContain("<ol");
    expect((html.match(/<li\b/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});

// ─── i18n key existence ────────────────────────────────────────────────────

function lookup(bundle: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((node, part) => {
    if (node && typeof node === "object" && part in (node as Record<string, unknown>)) {
      return (node as Record<string, unknown>)[part];
    }
    return undefined;
  }, bundle);
}

/** Literal keys used with the `stages` namespace across the new components. */
function stagesKeysInSource(): string[] {
  const files = ["stage-builder.tsx", "stage-config-fields.tsx", "tournament-wizard.tsx"];
  const keys = new Set<string>();
  for (const file of files) {
    const src = readScanSource(join(SRC_DIR, file));
    for (const match of src.matchAll(
      /\b(?:t|tStages)\("((?:builder|preset|suggestion|system|transition|validation|wizard)[^"]*)"/g,
    )) {
      keys.add(match[1]);
    }
  }
  return [...keys].sort();
}

describe("i18n — every builder key exists in de and en", () => {
  const literalKeys = stagesKeysInSource();

  it("finds the literal keys used in the source", () => {
    expect(literalKeys.length).toBeGreaterThan(40);
  });

  it.each(literalKeys)("stages.%s", (key) => {
    expect(typeof lookup(de.stages, key), `de.stages.${key}`).toBe("string");
    expect(typeof lookup(en.stages, key), `en.stages.${key}`).toBe("string");
  });

  it("has every dynamically-built key family (preset / seeding / tie options)", () => {
    const dynamic = [
      ...["swissToKo", "groupsToKo", "swissToPlacement"].flatMap((p) => [
        `preset.${p}.name`,
        `preset.${p}.description`,
      ]),
      ...["PRESERVE_RANK", "CROSS_GROUP_SNAKE", "SEEDING_MAP", "MANUAL"].map(
        (o) => `transition.seedingOption.${o}`,
      ),
      ...["TIEBREAK", "PLAYOFF", "ALL_ADVANCE"].map((o) => `transition.tieOption.${o}`),
    ];
    for (const key of dynamic) {
      expect(typeof lookup(de.stages, key), `de.stages.${key}`).toBe("string");
      expect(typeof lookup(en.stages, key), `en.stages.${key}`).toBe("string");
    }
  });

  it("has all twelve rationale sentences suggestPipeline can ask for", () => {
    for (const base of ["swissToKo", "groupsToKo", "swissToPlacement"]) {
      for (const suffix of ["", "Teams", "WithBudget", "TeamsWithBudget"]) {
        const key = `suggestion.${base}${suffix}`;
        expect(typeof lookup(de.stages, key), `de.stages.${key}`).toBe("string");
        expect(typeof lookup(en.stages, key), `en.stages.${key}`).toBe("string");
      }
    }
  });

  it("has a message for every messageKey the builder's own validation emits", () => {
    for (const key of [
      "validation.nameRequired",
      "validation.roundsRequired",
      "validation.firstStageSystemNotAllowed",
      "validation.tooManyStages",
      "validation.serverRejected",
      "validation.fixBeforeContinue",
    ]) {
      expect(typeof lookup(de.stages, key), `de.stages.${key}`).toBe("string");
      expect(typeof lookup(en.stages, key), `en.stages.${key}`).toBe("string");
    }
  });

  it("reuses the existing tournamentType labels and only adds PLACEMENT_BRACKET", () => {
    for (const system of [...builderSystems(false), ...builderSystems(true)]) {
      if (system === "PLACEMENT_BRACKET") {
        expect(typeof lookup(de.stages, "system.PLACEMENT_BRACKET")).toBe("string");
        continue;
      }
      expect(typeof lookup(de.tournamentType, system), `de.tournamentType.${system}`).toBe("string");
      expect(typeof lookup(en.tournamentType, system), `en.tournamentType.${system}`).toBe("string");
    }
    // No duplicate wording: the builder must NOT carry its own labels for the six
    // systems that already have a tournamentType label.
    expect(Object.keys(de.stages.system)).toEqual(["PLACEMENT_BRACKET"]);
  });

  it("renders the canonical suggestion sentence for 27 players in 6 rounds", () => {
    const suggestion = suggestPipeline(27, { totalRounds: 6 })[0];
    const template = lookup(de.stages, "suggestion.swissToKoWithBudget") as string;
    const sentence = template.replace(/\{(\w+)\}/g, (_, name) =>
      String(suggestion.rationaleParams[name] ?? `{${name}}`),
    );
    expect(sentence).toBe(
      "27 Teilnehmer in 6 Runden: 4 Runden Schweizer System, dann K.o. mit Top 4",
    );
    const english = (lookup(en.stages, "suggestion.swissToKoWithBudget") as string).replace(
      /\{(\w+)\}/g,
      (_, name) => String(suggestion.rationaleParams[name] ?? `{${name}}`),
    );
    expect(english).toBe(
      "27 players in 6 rounds: 4 rounds of Swiss system, then a knockout with the top 4",
    );
  });
});

// ─── Toasts, not alerts ────────────────────────────────────────────────────

describe("repo conventions", () => {
  it("never uses alert() and routes user feedback through sonner", () => {
    for (const file of ["stage-builder.tsx", "stage-builder-model.ts", "stage-config-fields.tsx"]) {
      const src = readFileSync(join(SRC_DIR, file), "utf-8");
      expect(src, `${file} must not call alert()`).not.toMatch(/\balert\(/);
    }
    const wizard = readComponentSources("src/components/tournament/tournament-wizard.tsx");
    expect(wizard).not.toMatch(/\balert\(/);
    expect(wizard).toContain('from "sonner"');
  });

  it("keeps the multi-stage entry point behind the flag", () => {
    const wizard = readComponentSources("src/components/tournament/tournament-wizard.tsx");
    expect(wizard).toContain("{MULTI_STAGE_WIZARD_ENABLED && (");
  });
});


/**
 * M5 — a server issue belongs to a CARD, not to a list position.
 *
 * The builder renders `issuesForStage(issues, index)`. Live validation is
 * recomputed every render, so position is a fine identity for it. Server issues
 * are not: they outlive the render that produced them, and after a failed submit
 * the arbiter's first instinct is to reorder the cards. Index-keyed issues then
 * migrate — the card that failed goes clean and an innocent one shows its error.
 */
describe("server issues survive a reorder on the right card (M5)", () => {
  const drafts = swissToKo();

  it("a keyed issue renders on its own card, whatever position it now sits at", () => {
    // The submit failed on card B (index 1); the issue is stamped with B's key.
    const keyed = keyServerIssues(
      [{ path: [1, "rounds"], messageKey: "stageRoundsInvalid", namespace: "stagesApi" }],
      drafts,
    );
    // The arbiter drags B to the front. Position 1 now holds the OTHER card.
    const moved = reorderDrafts(drafts, drafts[1].key, drafts[0].key);
    expect(moved[0].key).toBe(drafts[1].key);

    // B, now at position 0, still shows the error …
    expect(
      render(
        <StageCard
          {...cardProps(moved[0], moved, 0, {
            issues: issuesForStage(keyed, 0, moved[0].key),
          })}
        />,
      ),
    ).toContain("stagesApi.stageRoundsInvalid");

    // … and the card that merely inherited position 1 shows nothing. Under the
    // old index-keyed lookup this card carried a stranger's error.
    expect(
      render(
        <StageCard
          {...cardProps(moved[1], moved, 1, {
            issues: issuesForStage(keyed, 1, moved[1].key),
          })}
        />,
      ),
    ).not.toContain("stagesApi.stageRoundsInvalid");
  });

  it("the builder looks issues up by the draft's key, not only by index", () => {
    const src = readFileSync(join(SRC_DIR, "stage-builder.tsx"), "utf-8");
    expect(src).toContain("issuesForStage(issues, index, draft.key)");
  });

  it("editing a card retires its server issue, structural edits do not", () => {
    const src = readFileSync(join(SRC_DIR, "stage-builder.tsx"), "utf-8");
    // The three per-card editors pass the key …
    expect(src).toContain(
      "apply(updateStageDraft(drafts, draft.key, patch), draft.key)",
    );
    expect(src).toContain(
      "apply(setStageSystem(drafts, draft.key, system), draft.key)",
    );
    expect(src).toContain(
      "apply(updateTransitionRule(drafts, draft.key, patch), draft.key)",
    );
    // … while reorder / remove / add / preset do not: moving a card does not
    // answer the server's complaint about it.
    expect(src).toContain("apply(reorderDrafts(drafts, String(active.id), String(over.id)));");
    expect(src).toContain("apply(removeStageDraft(drafts, draft.key))");
  });

  it("a new submit's issues replace the retired set (no stale suppression)", () => {
    const src = readFileSync(join(SRC_DIR, "stage-builder.tsx"), "utf-8");
    expect(src).toContain("if (lastServerIssues !== serverIssues) {");
    expect(src).toContain("setResolvedIssueKeys([]);");
  });
});
