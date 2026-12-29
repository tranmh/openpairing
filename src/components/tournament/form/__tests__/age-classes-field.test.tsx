/**
 * The age-class chip picker (docs/plans/jonas-swt-overwrite-remarks-age-class.md,
 * Phase B2) edits the stored `ageGroups` string and shows the cutoff date.
 * Rendered with react-dom/server (no jsdom in this project).
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { AgeClassesField } from "../age-classes-field";

/**
 * The free-entry box keeps its text in useState. With no DOM test
 * environment, the interaction tests call the component as a plain function
 * and hold that one state slot here; outside them useState is React's own.
 */
const hookState: { active: boolean; value: unknown } = { active: false, value: undefined };
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: ((init: unknown) => {
      if (!hookState.active) return actual.useState(init);
      if (hookState.value === undefined) hookState.value = init;
      return [hookState.value, (next: unknown) => (hookState.value = next)];
    }) as typeof actual.useState,
  };
});

function render(values: Partial<TournamentFormValues>) {
  const register = vi.fn((name: string) => ({ name, onChange: vi.fn(), onBlur: vi.fn(), ref: vi.fn() }));
  const html = renderToStaticMarkup(
    <AgeClassesField
      register={register as never}
      setValue={vi.fn() as never}
      errors={{}}
      values={values as TournamentFormValues}
    />,
  );
  return { html, register };
}

const chip = (html: string, label: string) =>
  (html.match(/<button[^>]*class="bg-chip[^"]*"[^>]*>[^<]*<\/button>/g) ?? []).find((b) => b.includes(`>${label}<`));

describe("AgeClassesField", () => {
  test("the preset chips U8 … U25, pressed for the stored classes", () => {
    const { html } = render({ ageGroups: "U18,U12,Open" });
    for (const label of ["U8", "U10", "U12", "U14", "U16", "U18", "U20", "U25"]) expect(chip(html, label), label).toBeDefined();
    expect(chip(html, "U18")).toContain('aria-pressed="true"');
    expect(chip(html, "U12")).toContain('aria-pressed="true"');
    expect(chip(html, "U14")).toContain('aria-pressed="false"');
    // Every stored token is listed with a remove button, a non-U one too.
    expect(html.match(/aria-label="tournament\.ageClassRemove"/g)).toHaveLength(3);
    expect(html).toContain(">Open<");
  });

  test("the stored string and the cutoff date are form fields", () => {
    const { html, register } = render({ ageGroups: "" });
    expect(register).toHaveBeenCalledWith("ageGroups");
    expect(register).toHaveBeenCalledWith("cutoffDate");
    expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="ageGroups"/);
    expect(html).toMatch(/<input[^>]*id="cutoffDate"[^>]*type="date"/);
    expect(html).toContain("tournament.cutoffDateHelp");
    // No token list without tokens.
    expect(html).not.toContain("tournament.ageClassRemove");
  });
});

type El = React.ReactElement<Record<string, unknown> & { children?: React.ReactNode }>;

function findAll(node: React.ReactNode, match: (el: El) => boolean, out: El[] = []): El[] {
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, match, out);
  } else if (node && typeof node === "object" && "props" in node) {
    const el = node as El;
    if (match(el)) out.push(el);
    findAll(el.props.children, match, out);
  }
  return out;
}

/** The field as React would render it now, with the one state slot and a stored `ageGroups`. */
function interactive(ageGroups: string) {
  hookState.active = true;
  hookState.value = undefined;
  const form = { ageGroups };
  const setValue = vi.fn((name: string, value: string) => {
    if (name === "ageGroups") form.ageGroups = value;
  });
  const register = vi.fn((name: string) => ({ name, onChange: vi.fn(), onBlur: vi.fn(), ref: vi.fn() }));
  const tree = () =>
    AgeClassesField({
      register: register as never,
      setValue: setValue as never,
      errors: {},
      values: { ageGroups: form.ageGroups } as TournamentFormValues,
    });
  const entry = () => findAll(tree(), (el) => el.props.id === "ageGroups-entry")[0]!;
  const addButton = () => findAll(tree(), (el) => el.type === "button" && el.props.children === "tournament.ageClassAdd")[0]!;
  const type = (text: string) => (entry().props.onChange as (e: unknown) => void)({ target: { value: text } });
  const blur = () => (entry().props.onBlur as ((e: unknown) => void) | undefined)?.({ target: {} });
  const clickAdd = () => {
    const button = addButton();
    // A disabled button gets no click.
    if (!button.props.disabled) (button.props.onClick as (e: unknown) => void)({});
  };
  return { form, setValue, entry, type, blur, clickAdd };
}

describe("AgeClassesField free entry", () => {
  afterEach(() => {
    hookState.active = false;
    hookState.value = undefined;
  });

  test("a typed class is written to ageGroups when the box loses focus (e.g. a click on Save)", () => {
    const field = interactive("U18");
    field.type("U11");
    field.blur();
    expect(field.setValue).toHaveBeenCalledTimes(1);
    expect(field.setValue).toHaveBeenCalledWith("ageGroups", expect.any(String), { shouldDirty: true });
    expect(field.form.ageGroups.split(",")).toEqual(expect.arrayContaining(["U18", "U11"]));
    expect(field.entry().props.value).toBe("");
  });

  test("Add adds the typed class once, also after the blur its mousedown causes", () => {
    const direct = interactive("");
    direct.type("U11");
    direct.clickAdd();
    expect(direct.setValue).toHaveBeenCalledTimes(1);
    expect(direct.form.ageGroups).toBe("U11");
    expect(direct.entry().props.value).toBe("");

    const viaBlur = interactive("");
    viaBlur.type("U11");
    viaBlur.blur();
    expect(() => viaBlur.clickAdd()).not.toThrow();
    expect(viaBlur.setValue).toHaveBeenCalledTimes(1);
    expect(viaBlur.form.ageGroups).toBe("U11");
  });

  test("an empty or whitespace-only box writes nothing on blur", () => {
    const field = interactive("U18");
    field.blur();
    field.type("   ");
    field.blur();
    expect(field.setValue).not.toHaveBeenCalled();
    expect(field.form.ageGroups).toBe("U18");
  });
});
