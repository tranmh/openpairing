/**
 * The match editor of rounds made by hand (docs/plans/arbiter-flexibility.md,
 * Phase 2), rendered with react-dom/server (no jsdom in this project; the
 * global next-intl mock renders `namespace.key`). The click flow and axe run
 * in e2e/tests/ui/arbiter-flexibility/manual-round.spec.ts.
 */
import { describe, expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import en from "../../../../messages/en.json";
import de from "../../../../messages/de.json";
import { MatchListEditor } from "../match-list-editor";
import type { EditorMatch } from "../match-editor-logic";

const participants = [
  { id: "A", name: "Alpha", withdrawn: false },
  { id: "B", name: "Beta", withdrawn: false },
  { id: "C", name: "Gamma", withdrawn: false },
  { id: "W", name: "Withdrawn FC", withdrawn: true },
];

function render(matches: EditorMatch[], opts: { kind?: "team" | "player"; knockout?: boolean; saving?: boolean } = {}) {
  return renderToStaticMarkup(
    <MatchListEditor
      kind={opts.kind ?? "team"}
      participants={participants}
      matches={matches}
      onChange={() => undefined}
      saving={opts.saving ?? false}
      onSave={() => undefined}
      onCancel={() => undefined}
      knockout={opts.knockout}
    />,
  );
}

const row = (id: string | null, home: string | null, away: string | null): EditorMatch => ({ key: id ?? `n-${home}`, id, home, away });

function optionsOf(html: string, testId: string): string[] {
  const start = html.indexOf(`data-testid="${testId}"`);
  const end = html.indexOf("</select>", start);
  return [...html.slice(start, end).matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);
}

describe("MatchListEditor", () => {
  test("an empty round says so and offers adding a match", () => {
    const html = render([]);
    expect(html).toContain('data-testid="match-editor-empty"');
    expect(html).toContain("pairing.teamEditor.addMatch");
  });

  test("a section labelled by its title; every select has an accessible label", () => {
    const html = render([row("1", "A", "B")]);
    expect(html).toContain('aria-labelledby="match-editor-title"');
    expect(html).toContain('id="match-editor-title"');
    expect(html).toContain("pairing.teamEditor.title");
    // Each select sits in a <label> with a screen-reader text naming side and match.
    expect((html.match(/<label/g) ?? []).length).toBe(2);
    expect((html.match(/class="sr-only"/g) ?? []).length).toBe(2);
  });

  test("someone placed on another line is not offered again; the line's own choice stays", () => {
    const html = render([row("1", "A", "B"), row(null, "C", null)]);
    expect(optionsOf(html, "match-editor-home-1")).toEqual(["", "C", "W"]);
    expect(optionsOf(html, "match-editor-away-1")).toEqual(["__bye__", "W"]);
    expect(optionsOf(html, "match-editor-home-0")).toEqual(["", "A", "W"]);
  });

  test("withdrawn participants are marked", () => {
    expect(render([row(null, "A", null)])).toContain("Withdrawn FC (pairing.teamEditor.withdrawn)");
  });

  test("an incomplete line disables saving and says why", () => {
    const html = render([row(null, null, null)]);
    expect(html).toContain("pairing.teamEditor.incompleteMatch");
    expect(html).toMatch(/data-testid="match-editor-save"[^>]*disabled=""|disabled=""[^>]*data-testid="match-editor-save"/);
  });

  test("a knockout bracket explains that the order is the bracket order; players are named as such", () => {
    const html = render([row("1", "A", "B")], { kind: "player", knockout: true });
    expect(html).toContain("pairing.teamEditor.bracketOrderHint");
    expect(html).toContain("pairing.teamEditor.titlePlayers");
    expect(html).toContain("pairing.teamEditor.playerA");
  });

  test("move and remove buttons carry labels", () => {
    const html = render([row("1", "A", "B"), row("2", "C", null)]);
    expect(html).toContain('aria-label="pairing.teamEditor.moveUp"');
    expect(html).toContain('aria-label="pairing.teamEditor.remove"');
  });

  test("every pairing.teamEditor / manualRound key exists in en and de", () => {
    for (const bundle of [en, de] as unknown as Record<string, Record<string, Record<string, unknown>>>[]) {
      const pairing = bundle.pairing;
      for (const key of [
        "title",
        "titlePlayers",
        "bracketOrderHint",
        "empty",
        "matchLabel",
        "home",
        "away",
        "playerA",
        "playerB",
        "choose",
        "bye",
        "withdrawn",
        "moveUp",
        "moveDown",
        "remove",
        "addMatch",
        "save",
        "saving",
        "cancel",
        "incompleteMatch",
        "duplicateEntry",
        "saved",
        "failed",
        "shortRoster",
        "edit",
      ]) {
        expect(typeof (pairing.teamEditor as Record<string, unknown>)[key]).toBe("string");
      }
      for (const key of ["create", "createHint", "created", "failed", "editMatches", "pickSide", "pickSideHint", "winnerSide", "loserSide"]) {
        expect(typeof (pairing.manualRound as Record<string, unknown>)[key]).toBe("string");
      }
    }
  });
});

/** Final review, finding 5: a match with a result is shown locked in a round under way. */
describe("MatchListEditor — a locked match", () => {
  const locked: EditorMatch = { ...row("1", "A", "B"), locked: true };

  test("its selects and its buttons are disabled; it says why; the hint is shown", () => {
    const html = render([locked, row("2", "C", null)]);
    const line = html.slice(html.indexOf('data-testid="match-editor-row-0"'), html.indexOf('data-testid="match-editor-row-1"'));
    expect((line.match(/<select[^>]*disabled=""/g) ?? []).length).toBe(2);
    expect((line.match(/<button[^>]*disabled=""/g) ?? []).length).toBe(3);
    expect(line).toContain("pairing.lockedGame");
    expect(html).toContain("pairing.editLockedHint");
  });

  test("the line below cannot move up into it", () => {
    const html = render([locked, row("2", "C", null)]);
    const line = html.slice(html.indexOf('data-testid="match-editor-row-1"'));
    expect(line).toMatch(/<button[^>]*disabled=""[^>]*aria-label="pairing.teamEditor.moveUp"|aria-label="pairing.teamEditor.moveUp"[^>]*disabled=""/);
  });

  test("no hint without a locked match", () => {
    expect(render([row("1", "A", "B")])).not.toContain("pairing.editLockedHint");
  });

  test("the new keys exist in en and de", () => {
    for (const bundle of [en, de] as unknown as Record<string, Record<string, unknown>>[]) {
      expect(typeof (bundle.pairing as Record<string, unknown>).lockedGame).toBe("string");
      expect(typeof (bundle.pairing as Record<string, unknown>).editLockedHint).toBe("string");
    }
  });
});
