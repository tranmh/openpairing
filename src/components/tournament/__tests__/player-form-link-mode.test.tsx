import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";

/**
 * "Link an EXISTING player to the rating database".
 *
 * Before this feature the rating-list picker was gated on `!isEdit`, so a
 * player imported from TRF (no nationalId) could never be attached to a DWZ
 * row — the arbiter had to delete and re-add them, losing results. The edit
 * sheet now offers the same picker in "link" mode:
 *
 *   1. Button + modal render for BOTH add and edit.
 *   2. Edit mode prefills the modal's name query with the player's name.
 *   3. Edit mode passes NO `onInsert` — quick-adding a player who already
 *      exists in the tournament makes no sense; only "Select" (fill the form).
 *   4. Selecting merges onto the CURRENT form values in edit mode so
 *      klassenstufe / group / pointsAdd / refreezeAtStart survive; add mode
 *      keeps the full defaults reset.
 *   5. Saving still goes through the normal PUT — no new persistence path,
 *      so the frozen atStart snapshot logic is untouched.
 *
 * Mounted with src/test/component-harness.ts (no DOM): the sheet and dialog
 * render their content inline, PlayerForm's own effects run like after the
 * first paint (they reset the form to the edited player, which also makes
 * react-hook-form answer `getValues` from the form's values), the props
 * PlayerForm hands to the modal are read from its element tree, and the
 * modal's results come from a real (mocked `apiFetch`) search started by its
 * own effect or its own Search button.
 */

vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);

/** The forms PlayerForm built (public react-hook-form API) and the submit handlers it handed over. */
const harness = vi.hoisted(() => ({
  submitHandlers: [] as Array<(data: Record<string, unknown>) => unknown>,
  forms: [] as Array<{
    setValue: (name: string, value: unknown) => void;
    reset: ReturnType<typeof vi.fn>;
  }>,
}));

vi.mock("react-hook-form", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-hook-form")>();
  return {
    ...actual,
    useForm: (options: Parameters<typeof actual.useForm>[0]) => {
      const form = actual.useForm(options);
      const reset = vi.fn(form.reset);
      harness.forms.push({ setValue: form.setValue as never, reset });
      return {
        ...form,
        reset,
        handleSubmit: (fn: (data: Record<string, unknown>) => unknown) => {
          harness.submitHandlers.push(fn);
          return form.handleSubmit(fn as never);
        },
      };
    },
  };
});

function passthrough(name: string) {
  const Component = ({ children }: { children?: React.ReactNode }) => <div data-ui={name}>{children}</div>;
  Component.displayName = name;
  return Component;
}
vi.mock("@/components/ui/sheet", () =>
  Object.fromEntries(
    ["Sheet", "SheetTrigger", "SheetClose", "SheetContent", "SheetHeader", "SheetFooter", "SheetTitle", "SheetDescription"].map(
      (name) => [name, passthrough(name)],
    ),
  ),
);
vi.mock("@/components/ui/dialog", () =>
  Object.fromEntries(
    ["Dialog", "DialogClose", "DialogContent", "DialogDescription", "DialogFooter", "DialogHeader", "DialogOverlay", "DialogPortal", "DialogTitle", "DialogTrigger"].map(
      (name) => [name, passthrough(name)],
    ),
  ),
);
vi.mock("@/lib/client/api-fetch", () => ({
  apiFetch: vi.fn(async () => ({ ok: true, status: 200, data: { entries: [], hasMore: false } })),
}));

// PlayerForm gets a stub (its props are read from PlayerForm's element
// tree); the modal's own tests below mount the real one (vi.importActual).
vi.mock("../player-search-modal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../player-search-modal")>()),
  PlayerSearchModal: () => <div data-mounted="PlayerSearchModal" />,
}));

import { PlayerForm } from "../player-form";
import { PlayerSearchModal as ModalStub } from "../player-search-modal";
import { apiFetch } from "@/lib/client/api-fetch";
import type { SearchResult } from "../player-search-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { byType, findAll, findOne, mountComponent, textOf, type Mounted } from "@/test/component-harness";

const { PlayerSearchModal } =
  await vi.importActual<typeof import("../player-search-modal")>("../player-search-modal");

beforeEach(() => {
  harness.submitHandlers.length = 0;
  harness.forms.length = 0;
  vi.mocked(apiFetch).mockClear();
});

const EDITED = {
  id: "p1",
  name: "Müller, Hans",
  title: null,
  ratingNational: 1850,
  ratingInternational: 0,
  ratingNationalAtStart: null,
  ratingInternationalAtStart: null,
  fideId: null,
  nationalId: null,
  birthDate: null,
  federation: null,
  sex: null,
  club: null,
  clubNumber: null,
  klassenstufe: "7",
  kFactor: null,
  group: "A",
  type: null,
  pointsAdd: 0.5,
  startingRank: 1,
  active: true,
};

function mountForm(editing: boolean) {
  return mountComponent(PlayerForm, {
    tournamentId: "t1",
    tournamentType: "SWISS",
    open: true,
    onOpenChange: () => {},
    editingPlayer: (editing ? EDITED : null) as never,
    onSaved: () => {},
  });
}

function renderForm(editing: boolean): string {
  return mountForm(editing).render().html;
}

/** The props PlayerForm handed to the (stubbed) PlayerSearchModal. */
function modalProps(editing: boolean): Record<string, unknown> {
  return findOne(mountForm(editing).render().tree, byType(ModalStub), "PlayerSearchModal").props;
}

/** Mount the form and run its effects, as after the first paint: the open sheet resets the form. */
function openForm(editing: boolean) {
  const m = mountForm(editing);
  // react-hook-form keeps no state between harness renders: the effects, the
  // tree's handlers and the form all belong to this one render.
  const { tree } = m.render();
  const form = harness.forms.at(-1)!;
  m.runEffects();
  return { m, tree, form };
}

describe("player-form.tsx rating-list picker in edit mode", () => {
  it("renders the picker (button + modal) while adding AND while editing", () => {
    for (const editing of [false, true]) {
      const html = renderForm(editing);
      expect(html, `editing=${editing}`).toContain('data-mounted="PlayerSearchModal"');
      expect(html).toContain(editing ? "player.linkToRatingList" : "player.searchRatingList");
    }
  });

  it("labels the button 'link' when editing and 'search' when adding", () => {
    const add = renderForm(false);
    expect(add).toContain("player.searchRatingList");
    expect(add).not.toContain("player.linkToRatingList");
    const edit = renderForm(true);
    expect(edit).toContain("player.linkToRatingList");
    expect(edit).not.toContain("player.searchRatingList");
  });

  it("shows the link-mode hint text next to the button only when editing", () => {
    expect(renderForm(true)).toContain("playerSearch.linkModeHint");
    expect(renderForm(false)).not.toContain("playerSearch.linkModeHint");
  });

  it("seeds the modal's name query from the edited player", () => {
    expect(modalProps(true).initialNameQuery).toBe("Müller, Hans");
    expect(modalProps(false).initialNameQuery).toBeUndefined();
  });

  it("passes onInsert only when adding (no quick-add while linking)", () => {
    expect(modalProps(true).onInsert).toBeUndefined();
    expect(modalProps(false).onInsert).toBeTypeOf("function");
  });

  it("puts the modal into link mode while editing", () => {
    expect(modalProps(true).linkMode).toBe(true);
    expect(modalProps(false).linkMode).toBe(false);
  });

  it("the picker button opens the modal", () => {
    const m = mountForm(true);
    expect(findOne(m.render().tree, byType(ModalStub)).props.open).toBe(false);
    const open = findAll(m.render().tree, byType(Button)).find(
      (b) => textOf(b.props.children) === "player.linkToRatingList",
    )!;
    (open.props.onClick as () => void)();
    expect(findOne(m.render().tree, byType(ModalStub)).props.open).toBe(true);
  });

  it("merges onto current form values in edit mode, full-resets in add mode", () => {
    const picked = { name: "Müller, Hans-Peter", nationalId: "C0101-123" };

    // Edit: the arbiter changed two fields the pick does not carry.
    const edit = openForm(true);
    edit.form.setValue("klassenstufe", "8");
    edit.form.setValue("group", "B");
    edit.form.reset.mockClear();
    (findOne(edit.tree, byType(ModalStub)).props.onSelect as (d: unknown) => void)(picked);
    expect(edit.form.reset).toHaveBeenCalledTimes(1);
    expect(edit.form.reset.mock.calls[0][0]).toMatchObject({
      ...picked,
      klassenstufe: "8",
      group: "B",
      pointsAdd: 0.5,
      ratingNational: 1850,
    });

    const add = openForm(false);
    add.form.setValue("klassenstufe", "7");
    add.form.reset.mockClear();
    (findOne(add.tree, byType(ModalStub)).props.onSelect as (d: unknown) => void)(picked);
    expect(add.form.reset.mock.calls[0][0]).toEqual({ name: picked.name, nationalId: picked.nationalId, ratingNational: 0, ratingInternational: 0 });
  });

  it("still saves an edit through the existing PUT route (freeze logic untouched)", async () => {
    openForm(true);
    vi.mocked(apiFetch).mockClear();
    const save = harness.submitHandlers.at(-1)!;
    await save({ name: "Müller, Hans", ratingNational: 1850, ratingInternational: 0 });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(apiFetch).mock.calls[0] as unknown as [string, { method: string }];
    expect(url).toBe("/api/tournaments/t1/players/p1");
    expect(init.method).toBe("PUT");
  });

  it("adds a new player with a POST to the players collection", async () => {
    openForm(false);
    vi.mocked(apiFetch).mockClear();
    const save = harness.submitHandlers.at(-1)!;
    await save({ name: "Neu, Nina", ratingNational: 0, ratingInternational: 0 });
    const [url, init] = vi.mocked(apiFetch).mock.calls[0] as unknown as [string, { method: string }];
    expect(url).toBe("/api/tournaments/t1/players");
    expect(init.method).toBe("POST");
  });
});

describe("player-search-modal.tsx link-mode affordances", () => {
  const ENTRY: SearchResult = {
    identityKey: "dsb:1",
    name: "Müller, Hans",
    title: null,
    fideId: null,
    nationalId: "C0101-123",
    pkz: null,
    birthDate: null,
    federation: "GER",
    sex: null,
    club: "SK Example",
    kFactor: null,
    dwzIndex: null,
    ratings: { DWZ: 1900 } as SearchResult["ratings"],
    sources: [],
  };

  type ModalProps = React.ComponentProps<typeof PlayerSearchModal>;

  function mountModal(props: Partial<ModalProps>): Mounted<ModalProps> {
    return mountComponent(PlayerSearchModal, { open: true, onOpenChange: () => {}, onSelect: () => {}, ...props });
  }

  function renderModal(props: Partial<ModalProps>): string {
    return mountModal(props).render().html;
  }

  function searchRequests(): string[] {
    return vi.mocked(apiFetch).mock.calls.map((call) => String(call[0]));
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("accepts an initialNameQuery: the name field opens with it", () => {
    expect(renderModal({ initialNameQuery: "Müller, Hans", linkMode: true })).toMatch(
      /<input[^>]*placeholder="playerSearch.searchPlaceholder"[^>]*value="Müller, Hans"|<input[^>]*value="Müller, Hans"[^>]*placeholder="playerSearch.searchPlaceholder"/,
    );
  });

  it("auto-runs the search once when opened with a seed", async () => {
    const m = mountModal({ initialNameQuery: "Müller, Hans", linkMode: true });
    // Two renders with their effects (a re-render of the open dialog): still one request.
    m.render();
    m.runEffects();
    await settle();
    m.render();
    m.runEffects();
    await settle();
    expect(searchRequests()).toHaveLength(1);
    expect(searchRequests()[0]).toMatch(/^\/api\/rating-lists\/search\?q=M%C3%BCller%2C\+Hans/);
  });

  it("does not search on its own without a seed, or while closed", () => {
    const unseeded = mountModal({ linkMode: false });
    unseeded.render();
    unseeded.runEffects();
    const closed = mountModal({ open: false, initialNameQuery: "Müller, Hans", linkMode: true });
    closed.render();
    closed.runEffects();
    expect(searchRequests()).toHaveLength(0);
  });

  it("renders the opt-in 'also update ratings' checkbox only in link mode, unchecked", () => {
    const link = renderModal({ linkMode: true });
    expect(link).toContain("playerSearch.alsoUpdateRatings");
    const checkbox = link.match(/<input[^>]*id="alsoUpdateRatings"[^>]*>/)?.[0];
    expect(checkbox).toBeDefined();
    // Unchecked by default: linking must not silently overwrite ratings.
    expect(checkbox).not.toMatch(/\bchecked\b/);
    expect(renderModal({ linkMode: false })).not.toContain("playerSearch.alsoUpdateRatings");
  });

  it("threads the (unchecked) opt-in into the selection: link mode picks identity only", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: true, status: 200, data: { entries: [ENTRY], hasMore: false } } as never);
    const buttonLabelled = (m: Mounted<ModalProps>, label: string) =>
      findAll(m.render().tree, byType(Button)).find((b) => textOf(b.props.children) === label);

    // Link mode: the seeded search (the modal's own effect) finds the row.
    const onLink = vi.fn();
    const link = mountModal({ linkMode: true, initialNameQuery: "Müller, Hans", onSelect: onLink });
    link.render();
    link.runEffects();
    await settle();
    expect(link.render().html).toContain("SK Example"); // the found row
    (buttonLabelled(link, "common.select")!.props.onClick as () => void)();
    expect(onLink).toHaveBeenCalledTimes(1);
    const linked = onLink.mock.calls[0][0] as Record<string, unknown>;
    expect(linked).toMatchObject({ name: "Müller, Hans", nationalId: "C0101-123" });
    expect(linked).not.toHaveProperty("ratingNational");

    // Add mode copies the ratings: typed name, the Search button.
    const onAdd = vi.fn();
    const add = mountModal({ linkMode: false, onSelect: onAdd });
    const [name] = findAll(add.render().tree, byType(Input));
    (name.props.onChange as (e: unknown) => void)({ target: { value: "Müller" } });
    await (buttonLabelled(add, "common.search")!.props.onClick as () => Promise<void>)();
    await settle();
    expect(searchRequests().at(-1)).toMatch(/^\/api\/rating-lists\/search\?q=M%C3%BCller&/);
    (buttonLabelled(add, "common.select")!.props.onClick as () => void)();
    expect(onAdd.mock.calls[0][0]).toMatchObject({ ratingNational: 1900 });
  });
});
