import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { TEAM_TIEBREAK_TYPES, TIER1_TIEBREAK_TYPES } from "@/lib/tiebreak/types";

/**
 * TiebreakConfig's own state transitions: add / remove / reorder with
 * priority renumbering, the BUCHHOLZ_CUT1 default parameter, the Buchholz
 * cutBest / cutWorst / unplayedAs param editor (incl. the "fixed" value
 * field's conditional render), the team-vs-individual available list that
 * feeds "add tiebreak" (src/lib/tiebreak/CLAUDE.md's registry pattern), and
 * the save button's state machine. The save request itself is pinned by
 * tiebreak-config-save.test.ts.
 *
 * No DOM: the component is mounted with src/test/component-harness.ts, so a
 * handler taken from its returned element tree changes its state and the next
 * render shows it. The dnd-kit hooks are stubbed and DndContext's `onDragEnd`
 * is read from the tree. A SortableItem (the parameter editor) is mounted on
 * its own with the props TiebreakConfig handed it.
 */

vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);

vi.mock("next-intl", () => ({
  useTranslations: (namespace?: string) => {
    const t = (key: string) => (namespace ? `${namespace}.${key}` : key);
    t.has = () => false;
    return t;
  },
}));

vi.mock("@dnd-kit/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@dnd-kit/core")>()),
  useSensor: () => ({}),
  useSensors: () => [],
  DndContext: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@dnd-kit/sortable", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@dnd-kit/sortable")>()),
  SortableContext: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  useSortable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: () => {},
    transform: null,
    transition: undefined,
    isDragging: false,
  }),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../tiebreak-config-save", () => ({ saveTiebreakConfig: vi.fn() }));

import { TiebreakConfig } from "../tiebreak-config";
import { saveTiebreakConfig } from "../tiebreak-config-save";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { byType, findAll, mountComponent, type Mounted } from "@/test/component-harness";
import type { Element } from "@/test/element-tree";

type Item = { type: string; priority: number; parameters?: Record<string, unknown> };
type Props = React.ComponentProps<typeof TiebreakConfig>;
type El = Element;

let mounted: Mounted<Props> | null = null;

/** Unmount: the next view() mounts again, from the props' initial state. */
function unmount() {
  mounted?.unmount();
  mounted = null;
}

beforeEach(() => {
  unmount();
  vi.mocked(saveTiebreakConfig).mockReset();
  vi.mocked(toast.error).mockClear();
});

/** One render of the mounted component (mounted on first use): the current element tree. */
function view(props: Props) {
  mounted ??= mountComponent(TiebreakConfig, props);
  const { tree, html } = mounted.render(props);
  const all = findAll(tree, () => true);
  const items = all.filter((el) => (el.props as { config?: Item }).config && el.props.onRemove);
  const dnd = all.find((el) => typeof el.props.onDragEnd === "function")!;
  const saveButton = all.find((el) => el.type === Button && el.props.onClick !== undefined && !("aria-label" in el.props))!;
  const addButtons = findAll(tree, (el) => el.type === "button" && typeof el.props.onClick === "function");
  return {
    tree,
    html: () => html,
    active: () => items.map((el) => el.props.config as Item),
    available: () => addButtons.map((el) => String(el.key)),
    add: (type: string) => {
      const button = addButtons.find((el) => el.key === type);
      expect(button, `add button for ${type}`).toBeDefined();
      (button!.props.onClick as () => void)();
    },
    remove: (type: string) => {
      const item = items.find((el) => (el.props.config as Item).type === type)!;
      (item.props.onRemove as (t: string) => void)(type);
    },
    item: (type: string) => items.find((el) => (el.props.config as Item).type === type)!,
    dragEnd: (event: { active: { id: string }; over: { id: string } | null }) =>
      (dnd.props.onDragEnd as (e: unknown) => void)(event),
    save: saveButton,
  };
}

/** The SortableItem of `type`, mounted with the props TiebreakConfig gave it: its parameter editor. */
function itemView(props: Props, type: string) {
  const item = view(props).item(type);
  const { tree, html } = mountComponent(item.type as (p: object) => React.ReactNode, item.props).render();
  const input = (suffix: string): El | undefined =>
    findAll(tree, byType(Input)).find((el) => String(el.props.id).endsWith(`-${suffix}`));
  return { html: () => html, input, onUpdateParams: item.props.onUpdateParams };
}

const BASE: Props = { tournamentId: "t1", tournamentType: "SWISS", initialConfig: [] };
const THREE: Item[] = [
  { type: "BUCHHOLZ", priority: 1 },
  { type: "SONNEBORN_BERGER", priority: 2 },
  { type: "PROGRESSIVE_SCORE", priority: 3 },
];

/** Bring the component into the "saved" state (save succeeded). */
async function saveOk(props: Props) {
  vi.mocked(saveTiebreakConfig).mockResolvedValueOnce({ ok: true });
  await (view(props).save.props.onClick as () => Promise<void>)();
}

describe("TiebreakConfig — addTiebreak", () => {
  it("appends with priority = prev.length + 1 (1-indexed, not 0-indexed)", () => {
    const props = { ...BASE, initialConfig: [{ type: "BUCHHOLZ", priority: 1 }] };
    view(props).add("SONNEBORN_BERGER");
    view(props).add("PROGRESSIVE_SCORE");
    expect(view(props).active().map((c) => [c.type, c.priority])).toEqual([
      ["BUCHHOLZ", 1],
      ["SONNEBORN_BERGER", 2],
      ["PROGRESSIVE_SCORE", 3],
    ]);
  });

  it("seeds BUCHHOLZ_CUT1 with cutWorst: 1 by default (cuts the single worst opponent), all others undefined", () => {
    view(BASE).add("BUCHHOLZ_CUT1");
    view(BASE).add("BUCHHOLZ");
    const [cut1, plain] = view(BASE).active();
    expect(cut1.parameters).toEqual({ cutWorst: 1 });
    expect(plain.parameters).toBeUndefined();
  });

  it("resets the saved flag so the Save button re-enables after a change", async () => {
    await saveOk(BASE);
    expect(view(BASE).save.props.disabled).toBe(true);
    view(BASE).add("BUCHHOLZ");
    expect(view(BASE).save.props.disabled).toBe(false);
    expect(view(BASE).html()).toContain("tiebreak.saveTiebreaks");
  });
});

describe("TiebreakConfig — removeTiebreak", () => {
  it("removes the type then renumbers remaining priorities contiguously from 1", () => {
    const props = { ...BASE, initialConfig: THREE };
    view(props).remove("SONNEBORN_BERGER");
    expect(view(props).active().map((c) => [c.type, c.priority])).toEqual([
      ["BUCHHOLZ", 1],
      ["PROGRESSIVE_SCORE", 2],
    ]);
    // …and it is offered again.
    expect(view(props).available()).toContain("SONNEBORN_BERGER");
  });

  it("re-enables Save after a removal", async () => {
    const props = { ...BASE, initialConfig: THREE };
    await saveOk(props);
    view(props).remove("BUCHHOLZ");
    expect(view(props).save.props.disabled).toBe(false);
  });
});

describe("TiebreakConfig — handleDragEnd", () => {
  it("no-ops when dropped outside a target or on itself (no spurious re-render/save-reset)", async () => {
    const props = { ...BASE, initialConfig: THREE };
    await saveOk(props);
    const order = view(props).active();
    const updates = mounted!.setterCalls.length;
    view(props).dragEnd({ active: { id: "BUCHHOLZ" }, over: null });
    view(props).dragEnd({ active: { id: "BUCHHOLZ" }, over: { id: "BUCHHOLZ" } });
    // No state update was made at all.
    expect(mounted!.setterCalls).toHaveLength(updates);
    expect(view(props).active()).toEqual(order);
    expect(view(props).save.props.disabled).toBe(true);
  });

  it("reorders and renumbers priorities to match the new order", () => {
    const props = { ...BASE, initialConfig: THREE };
    view(props).dragEnd({ active: { id: "PROGRESSIVE_SCORE" }, over: { id: "BUCHHOLZ" } });
    expect(view(props).active().map((c) => [c.type, c.priority])).toEqual([
      ["PROGRESSIVE_SCORE", 1],
      ["BUCHHOLZ", 2],
      ["SONNEBORN_BERGER", 3],
    ]);
    expect(view(props).save.props.disabled).toBe(false);
  });
});

describe("TiebreakConfig — available list is scoped by tournament type (team vs individual registries)", () => {
  it("offers the team registry for team tournaments and the individual one otherwise", () => {
    expect(view({ ...BASE, tournamentType: "SWISS_TEAM" }).available()).toEqual(TEAM_TIEBREAK_TYPES);
    unmount();
    expect(view({ ...BASE, tournamentType: "ROUND_ROBIN" }).available()).toEqual(TIER1_TIEBREAK_TYPES);
  });

  it("excludes already-active types from the available (add) panel", () => {
    const available = view({ ...BASE, initialConfig: THREE }).available();
    expect(available).toEqual(TIER1_TIEBREAK_TYPES.filter((t) => !THREE.some((c) => c.type === t)));
  });

  it("falls back to individual (TIER1) types when tournamentType is omitted, rather than crashing", () => {
    expect(view({ tournamentId: "t1", initialConfig: [] }).available()).toEqual(TIER1_TIEBREAK_TYPES);
  });
});

describe("TiebreakConfig — Buchholz parameter editor", () => {
  it("merges persisted parameters over defaults (cutBest: 0, cutWorst: 0, unplayedAs: opponent_score)", () => {
    const props = { ...BASE, initialConfig: [{ type: "BUCHHOLZ", priority: 1, parameters: { cutBest: 2 } }] };
    const item = itemView(props, "BUCHHOLZ");
    expect(item.input("cutBest")!.props.value).toBe(2);
    expect(item.input("cutWorst")!.props.value).toBe(0);
    expect(item.html()).toMatch(/<option value="opponent_score" selected="">/);
  });

  it("shows the param editor for both BUCHHOLZ and BUCHHOLZ_CUT1 (not just plain BUCHHOLZ)", () => {
    const props = {
      ...BASE,
      initialConfig: [
        { type: "BUCHHOLZ", priority: 1 },
        { type: "BUCHHOLZ_CUT1", priority: 2, parameters: { cutWorst: 1 } },
        { type: "SONNEBORN_BERGER", priority: 3 },
      ],
    };
    expect(itemView(props, "BUCHHOLZ").html()).toContain("tiebreak.cutBest");
    const cut1 = itemView(props, "BUCHHOLZ_CUT1");
    expect(cut1.html()).toContain("tiebreak.cutBest");
    expect(cut1.input("cutWorst")!.props.value).toBe(1);
    expect(itemView(props, "SONNEBORN_BERGER").html()).not.toContain("tiebreak.cutBest");
  });

  it('only renders the fixed-value input when unplayedAs === "fixed" (avoids a meaningless field for the other two modes)', () => {
    for (const unplayedAs of ["opponent_score", "own_score"]) {
      const props = { ...BASE, initialConfig: [{ type: "BUCHHOLZ", priority: 1, parameters: { unplayedAs } }] };
      expect(itemView(props, "BUCHHOLZ").input("fixedValue"), unplayedAs).toBeUndefined();
      unmount();
    }
    const fixed = { ...BASE, initialConfig: [{ type: "BUCHHOLZ", priority: 1, parameters: { unplayedAs: "fixed", fixedValue: 0.5 } }] };
    expect(itemView(fixed, "BUCHHOLZ").input("fixedValue")!.props.value).toBe(0.5);
  });

  it("coerces cutBest/cutWorst to integers with a 0 fallback (never NaN into state)", () => {
    const props = { ...BASE, initialConfig: [{ type: "BUCHHOLZ", priority: 1 }] };
    for (const field of ["cutBest", "cutWorst"]) {
      const change = (value: string) => {
        (itemView(props, "BUCHHOLZ").input(field)!.props.onChange as (e: unknown) => void)({ target: { value } });
        return (view(props).active()[0].parameters as Record<string, unknown>)[field];
      };
      expect(change(""), field).toBe(0);
      expect(change("abc"), field).toBe(0);
      expect(change("2.7"), field).toBe(2);
      expect(change("3"), field).toBe(3);
    }
  });

  it("coerces the fixed value to a number with a 0 fallback", () => {
    const props = { ...BASE, initialConfig: [{ type: "BUCHHOLZ", priority: 1, parameters: { unplayedAs: "fixed" } }] };
    const change = (value: string) => {
      (itemView(props, "BUCHHOLZ").input("fixedValue")!.props.onChange as (e: unknown) => void)({ target: { value } });
      return (view(props).active()[0].parameters as Record<string, unknown>).fixedValue;
    };
    expect(change("")).toBe(0);
    expect(change("x")).toBe(0);
    expect(change("1.5")).toBe(1.5);
  });

  it("a parameter change keeps the other parameters and re-enables Save", async () => {
    const props = { ...BASE, initialConfig: [{ type: "BUCHHOLZ", priority: 1, parameters: { cutWorst: 1 } }] };
    await saveOk(props);
    (itemView(props, "BUCHHOLZ").input("cutBest")!.props.onChange as (e: unknown) => void)({ target: { value: "1" } });
    expect(view(props).active()[0].parameters).toEqual({ cutBest: 1, cutWorst: 1, unplayedAs: "opponent_score" });
    expect(view(props).save.props.disabled).toBe(false);
  });
});

describe("TiebreakConfig — save button state machine", () => {
  it("disables Save while saving or already saved, and labels it saving/saved/default accordingly", async () => {
    const props = { ...BASE, initialConfig: THREE };
    expect(view(props).save.props.disabled).toBe(false);
    expect(view(props).html()).toContain("tiebreak.saveTiebreaks");

    let resolve!: (r: { ok: true }) => void;
    vi.mocked(saveTiebreakConfig).mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const pending = (view(props).save.props.onClick as () => Promise<void>)();
    expect(saveTiebreakConfig).toHaveBeenCalledWith("t1", THREE);
    expect(view(props).save.props.disabled).toBe(true);
    expect(view(props).html()).toContain("common.saving");

    resolve({ ok: true });
    await pending;
    expect(view(props).save.props.disabled).toBe(true);
    const html = view(props).html();
    expect(html).toContain("common.saved");
    expect(html).toContain("tiebreak.configSaved");
  });

  it("leaves Save enabled after a failure so the user can retry, with a toast", async () => {
    const props = { ...BASE, initialConfig: THREE };
    vi.mocked(saveTiebreakConfig).mockResolvedValueOnce({ ok: false, message: "Boom" });
    await (view(props).save.props.onClick as () => Promise<void>)();
    expect(toast.error).toHaveBeenCalledWith("Boom");
    expect(view(props).save.props.disabled).toBe(false);
    expect(view(props).html()).toContain("tiebreak.saveTiebreaks");

    vi.mocked(saveTiebreakConfig).mockResolvedValueOnce({ ok: false, message: "" });
    await (view(props).save.props.onClick as () => Promise<void>)();
    expect(toast.error).toHaveBeenLastCalledWith("tiebreak.failedToSave");
  });

  it("always clears the saving flag, even if saveTiebreakConfig throws", async () => {
    const props = { ...BASE, initialConfig: THREE };
    vi.mocked(saveTiebreakConfig).mockRejectedValueOnce(new Error("network"));
    await expect((view(props).save.props.onClick as () => Promise<void>)()).rejects.toThrow("network");
    expect(view(props).save.props.disabled).toBe(false);
    expect(view(props).html()).not.toContain("common.saving");
  });
});

describe("TiebreakConfig — empty-state copy for both panels", () => {
  it("shows a translated empty message when all registry types are already active", () => {
    const all = TEAM_TIEBREAK_TYPES.map((type, i) => ({ type, priority: i + 1 }));
    expect(view({ ...BASE, tournamentType: "SWISS_TEAM", initialConfig: all }).html()).toContain("tiebreak.allActive");
    unmount();
    expect(view({ ...BASE, tournamentType: "SWISS_TEAM" }).html()).not.toContain("tiebreak.allActive");
  });

  it("shows a translated empty message when no tiebreaks are configured yet", () => {
    expect(view(BASE).html()).toContain("tiebreak.noneConfigured");
    unmount();
    expect(view({ ...BASE, initialConfig: THREE }).html()).not.toContain("tiebreak.noneConfigured");
  });
});

describe("TiebreakConfig — league presets and the Berlin count of the direct matches (team leagues)", () => {
  const TEAM: Props = { tournamentId: "t1", tournamentType: "RR_TEAM", initialConfig: [{ type: "TEAM_BUCHHOLZ", priority: 1 }] };
  const presetButton = (props: Props, id: string) =>
    findAll(view(props).tree, (el) => el.props["data-testid"] === `tiebreak-preset-${id}`)[0];

  it("offers the presets for a team tournament only", () => {
    expect(presetButton(TEAM, "SVW")).toBeDefined();
    unmount();
    expect(findAll(view(BASE).tree, (el) => el.props["data-testid"] === "tiebreak-presets")).toHaveLength(0);
  });

  it("replaces the order with the preset in one click and marks it as the current one", () => {
    expect(presetButton(TEAM, "SVW").props["aria-pressed"]).toBe(false);
    (presetButton(TEAM, "SVW").props.onClick as () => void)();
    expect(view(TEAM).active()).toEqual([
      { type: "TEAM_GAME_POINTS", priority: 1 },
      { type: "TEAM_DIRECT_ENCOUNTER", priority: 2, parameters: { miniTable: true } },
      { type: "TEAM_BERLIN", priority: 3 },
    ]);
    expect(presetButton(TEAM, "SVW").props["aria-pressed"]).toBe(true);
    expect(presetButton(TEAM, "MP_BP_BERLIN").props["aria-pressed"]).toBe(false);
  });

  it("TEAM_BERLIN: the checkbox sets and clears allMatches (unticked = the direct encounters, SVW WTO § 15 (2))", () => {
    const props: Props = { ...TEAM, initialConfig: [{ type: "TEAM_BERLIN", priority: 1 }] };
    const { tree } = mountComponent(view(props).item("TEAM_BERLIN").type as (p: object) => React.ReactNode, view(props).item("TEAM_BERLIN").props).render();
    const box = findAll(tree, (el) => el.props["data-testid"] === "team-berlin-all-matches")[0];
    expect(box.props.checked).toBe(false);
    (box.props.onChange as (e: unknown) => void)({ target: { checked: true } });
    expect(view(props).active()[0].parameters).toEqual({ allMatches: true });
    (box.props.onChange as (e: unknown) => void)({ target: { checked: false } });
    expect(view(props).active()[0].parameters).toEqual({});
  });
});
