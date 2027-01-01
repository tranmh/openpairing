/**
 * KO bracket-shape fields are disabled, with a hint naming the way out, once
 * a round exists — the same condition under which the settings PUT answers
 * 409 knockoutConfigLockedAfterRound1 (docs/plans/arbiter-flexibility.md,
 * Phase 1, item 6). Rendered with react-dom/server (no jsdom in this project).
 */
import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import de from "../../../../../messages/de.json";
import en from "../../../../../messages/en.json";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { GeneralKnockoutSection } from "../general-knockout-section";
import { isKoBracketShapeLocked } from "@/lib/tournament-settings/settings-locks";
import type { TournamentFormSectionProps } from "../form-context";

function props(values: Partial<TournamentFormValues>): TournamentFormSectionProps {
  return {
    register: vi.fn((name: string) => ({ name, onChange: vi.fn(), onBlur: vi.fn(), ref: vi.fn() })) as never,
    setValue: vi.fn() as never,
    errors: {},
    values: { koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING", koGamesPerMatch: 2, ...values } as TournamentFormValues,
    mode: "edit",
    readOnly: false,
    tournamentType: "KNOCKOUT",
    isTeam: false,
    isWam: false,
    isKnockout: true,
    rrAuto: false,
  };
}

const render = (locked: boolean, values: Partial<TournamentFormValues> = {}) =>
  renderToStaticMarkup(<GeneralKnockoutSection {...props(values)} koBracketLocked={locked} />);

/** A disabled attribute (not the `disabled:` Tailwind variant in the class list). */
const DISABLED = /\s(disabled(=""|\s|>)|data-disabled|aria-disabled="true")/;
const isDisabled = (tag: string) => DISABLED.test(tag);

/** The opening tag of the element carrying `marker`. */
function tagWith(html: string, marker: string): string {
  const at = html.indexOf(marker);
  expect(at).toBeGreaterThan(-1);
  return html.slice(html.lastIndexOf("<", at), html.indexOf(">", at) + 1);
}

describe("GeneralKnockoutSection bracket lock", () => {
  test("locked: games per match is disabled and the hint names reset / copy", () => {
    const html = render(true);
    expect(tagWith(html, 'id="koGamesPerMatch"')).toMatch(DISABLED);
    expect(html).toContain("tournament.koBracketLockedHint");
    expect(html).toMatch(/role="note"/);
  });

  test("locked: both bracket-shape selects render disabled triggers", () => {
    const html = render(true);
    const triggers = html.match(/<button[^>]*>/g) ?? [];
    const disabled = triggers.filter((t) => isDisabled(t));
    expect(disabled.length).toBeGreaterThanOrEqual(2);
  });

  test("locked: where the players start and the grand final's rematch too, the tiebreak policy not", () => {
    const html = render(true, { koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: "SINGLE_FINAL" });
    const triggers = html.match(/<button[^>]*>/g) ?? [];
    expect(triggers.filter((t) => isDisabled(t))).toHaveLength(3);
    expect(tagWith(html, 'id="koAllStartUpper"')).toMatch(DISABLED);
    expect(triggers.length).toBeGreaterThanOrEqual(4);
  });

  test("unlocked: nothing disabled, no hint", () => {
    const html = render(false);
    expect(tagWith(html, 'id="koGamesPerMatch"')).not.toMatch(DISABLED);
    expect(html).not.toContain("koBracketLockedHint");
    expect((html.match(/<button[^>]*>/g) ?? []).some((t) => isDisabled(t))).toBe(false);
  });

  test("the hint exists in de and en and names the way out", () => {
    expect(en.tournament.koBracketLockedHint).toMatch(/reset/i);
    expect(en.tournament.koBracketLockedHint).toMatch(/copy/i);
    expect(de.tournament.koBracketLockedHint).toMatch(/zurücksetzen/);
  });
});

// Review finding 5 (WAM knockout on stages): a WAM / Swiss / round robin
// with an appended knockout stage pairs that bracket by these settings, so
// the section shows for it too — offering what the stage's system offers.
describe("GeneralKnockoutSection for an appended knockout stage", () => {
  const renderStage = (type: string, stageSystem: string | null, locked = false) =>
    renderToStaticMarkup(
      <GeneralKnockoutSection
        {...props({})}
        tournamentType={type as TournamentFormValues["type"]}
        isKnockout={false}
        knockoutStageSystem={stageSystem}
        koBracketLocked={locked}
      />,
    );

  test("a WAM with a knockout stage: the knockout settings, double elimination offered", () => {
    const html = renderStage("WAM", "KNOCKOUT");
    expect(html).toContain("tournament.knockoutSettings");
    expect(html).not.toContain("tournament.koTeamSingleEliminationHelp");
  });

  test("a team round robin with a team knockout stage: single elimination only", () => {
    expect(renderStage("RR_TEAM", "KNOCKOUT_TEAM")).toContain("tournament.koTeamSingleEliminationHelp");
  });

  test("without a knockout stage: no knockout settings", () => {
    expect(renderStage("WAM", null)).not.toContain("tournament.knockoutSettings");
  });
});

describe("isKoBracketShapeLocked", () => {
  test("a knockout type: any round; another type: a bracket round", () => {
    expect(isKoBracketShapeLocked(true)).toBe(true);
    expect(isKoBracketShapeLocked(true, false)).toBe(false);
    expect(isKoBracketShapeLocked(true, true)).toBe(true);
    expect(isKoBracketShapeLocked(false, false)).toBe(false);
  });
});
