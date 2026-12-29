// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * Two children whose own state the no-DOM harness cannot keep across
 * renders (../view-behaviour/exclusion-dialog.test.tsx drives
 * ExclusionDialog's handlers one render at a time): the exclusion ticks of
 * ExclusionDialog and the seed order of SeedingEditor, each changed by real
 * clicks and then saved.
 */

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { ExclusionDialog } from "../../exclusion-dialog";
import { SeedingEditor, type SeedingEditorPlayer } from "../../seeding-editor";
import { dialogClosed, findDialog, renderDom, router, screen, stackRows, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { T, blockBody } from "../view-behaviour/builders";

let api: FakeApi;
beforeEach(() => {
  api = fakeApi();
});

// ─── ExclusionDialog ────────────────────────────────────────────────────────

describe("ExclusionDialog", () => {
  const PLAYERS = `${T}/players`;
  const EXCLUSIONS = `${T}/rounds/3/exclusions`;
  const TITLE = 'exclusion.title{"round":3}';

  beforeEach(() => {
    api.on("GET", PLAYERS, json(200, [
      { id: "a", name: "Anna", active: true },
      { id: "b", name: "Bert", active: true },
      { id: "c", name: "Cleo", active: true },
      { id: "w", name: "Wanda", active: false },
    ]));
    api.on("GET", EXCLUSIONS, json(200, { playerIds: ["b"] }));
  });

  /** Rendered, opened with its trigger, the list loaded. */
  async function open(paired: string[] = []) {
    const view = renderDom(<ExclusionDialog tournamentId="t1" roundNumber={3} pairedPlayerIds={new Set(paired)} />);
    expect(api.requests).toEqual([]);
    await view.user.click(screen.getByRole("button", { name: "exclusion.manageExclusions" }));
    const dialog = await findDialog(TITLE);
    await within(dialog).findByText("Anna");
    return { ...view, dialog };
  }
  const box = (dialog: HTMLElement, name: string) => within(within(dialog).getByText(name).closest("label")!).getByRole("checkbox");
  const ticked = (dialog: HTMLElement) =>
    within(dialog).getAllByRole("checkbox").filter((c) => c.getAttribute("aria-checked") === "true").map((c) => c.closest("label")!.textContent);

  it("ticks and unticks across renders, then saves the whole set and closes", async () => {
    api.on("PUT", EXCLUSIONS, { status: 204 });
    const { user, dialog } = await open();
    expect(ticked(dialog)).toEqual(["Bert"]);
    await user.click(box(dialog, "Anna"));
    await user.click(box(dialog, "Cleo"));
    await user.click(box(dialog, "Bert"));
    expect(ticked(dialog)).toEqual(["Anna", "Cleo"]);
    await user.click(box(dialog, "Cleo"));
    expect(ticked(dialog)).toEqual(["Anna"]);
    await user.click(within(dialog).getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(api.sent("PUT", EXCLUSIONS)).toHaveLength(1));
    expect(api.sent("PUT", EXCLUSIONS)[0].body).toEqual({ playerIds: ["a"], pendingPlayerIds: [] });
    await dialogClosed(TITLE);
  });

  // Decision D7-3: a player's own pending bye request is shown ticked; the save
  // names the pending requests shown, so an unticked one is rejected (server).
  it("a pending bye request is shown ticked and sent back as shown", async () => {
    api.on("GET", EXCLUSIONS, json(200, { playerIds: ["b"], pendingPlayerIds: ["c"] }));
    api.on("PUT", EXCLUSIONS, { status: 204 });
    const { user, dialog } = await open();
    expect(ticked(dialog)).toEqual(["Bert", "Cleo"]);
    await user.click(box(dialog, "Cleo"));
    await user.click(within(dialog).getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(api.sent("PUT", EXCLUSIONS)).toHaveLength(1));
    expect(api.sent("PUT", EXCLUSIONS)[0].body).toEqual({ playerIds: ["b"], pendingPlayerIds: ["c"] });
  });

  it("a click on the player's name (the label) ticks the box once", async () => {
    const { user, dialog } = await open();
    await user.click(within(dialog).getByText("Anna"));
    expect(ticked(dialog)).toEqual(["Anna", "Bert"]);
    await user.click(within(dialog).getByText("Anna"));
    expect(ticked(dialog)).toEqual(["Bert"]);
  });

  it("ticking a player already paired this round shows the hint at once", async () => {
    const { user, dialog } = await open(["a"]);
    expect(within(dialog).queryByText("exclusion.inPairings")).toBeNull();
    await user.click(box(dialog, "Anna"));
    expect(within(box(dialog, "Anna").closest("label")!).getByText("exclusion.inPairings")).toBeTruthy();
  });

  it("a refused save toasts and keeps the dialog open with the ticks", async () => {
    api.on("PUT", EXCLUSIONS, json(400, { error: "locked" }));
    const { user, dialog } = await open();
    await user.click(box(dialog, "Anna"));
    await user.click(within(dialog).getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("locked"));
    expect(await findDialog(TITLE)).toBe(dialog);
    expect(ticked(dialog)).toEqual(["Anna", "Bert"]);
  });

  it("an explained 409 opens the blocked dialog above it; closing that leaves the exclusions open with the ticks", async () => {
    api.on("PUT", EXCLUSIONS, json(409, blockBody("EXCLUSIONS_ROUND_STARTED")));
    const { user, dialog } = await open();
    await user.click(box(dialog, "Cleo"));
    await user.click(within(dialog).getByRole("button", { name: "common.save" }));
    const blocked = await findDialog("blocks.dialog.title");
    expect(toast.error).not.toHaveBeenCalled();
    await user.click(within(blocked).getByRole("button", { name: "blocks.dialog.cancel" }));
    await dialogClosed("blocks.dialog.title");
    expect(await findDialog(TITLE)).toBe(dialog);
    expect(ticked(dialog)).toEqual(["Bert", "Cleo"]);
  });

  it("Escape closes it without saving; reopening loads the saved state again", async () => {
    const { user, dialog } = await open();
    await user.click(box(dialog, "Anna"));
    await user.keyboard("{Escape}");
    await dialogClosed(TITLE);
    expect(api.mutations()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "exclusion.manageExclusions" }));
    const again = await findDialog(TITLE);
    await waitFor(() => expect(ticked(again)).toEqual(["Bert"]));
  });
});

// ─── SeedingEditor ──────────────────────────────────────────────────────────

describe("SeedingEditor", () => {
  const SEEDING = `${T}/players/seeding`;
  const p = (id: string, name: string, startingRank: number, rating: number): SeedingEditorPlayer => ({
    id,
    name,
    startingRank,
    ratingNational: rating,
    ratingInternational: rating,
  });
  // Seeded by starting rank; the ratings say otherwise.
  const PLAYERS = [p("a", "Anna", 1, 1800), p("b", "Bert", 2, 2200), p("c", "Cleo", 3, 2000), p("d", "Dirk", 4, 2100)];

  /** The names in seed order (the sortable list). */
  const seedList = () => Array.from(document.querySelectorAll("ol > li")).map((li) => li.querySelector(".flex-1")!.textContent);
  /** The bracket preview's pairs, "top – bottom". */
  const preview = () =>
    within(screen.getByText("knockout.seeding.preview").parentElement!)
      .getAllByRole("listitem")
      .map((li) => li.textContent!.replace("knockout.seeding.vs", " – "));

  it("'apply by rating' reorders the list and the preview; save sends that order and refreshes", async () => {
    api.on("PATCH", SEEDING, { status: 204 });
    const { user } = renderDom(<SeedingEditor tournamentId="t1" initialPlayers={PLAYERS} />);
    expect(seedList()).toEqual(["Anna", "Bert", "Cleo", "Dirk"]);
    expect(preview()).toEqual(["1. Anna – Dirk", "2. Bert – Cleo"]);
    await user.click(screen.getByRole("button", { name: "knockout.seeding.applyByRating" }));
    expect(seedList()).toEqual(["Bert", "Dirk", "Cleo", "Anna"]);
    expect(preview()).toEqual(["1. Bert – Anna", "2. Dirk – Cleo"]);
    await user.click(screen.getByRole("button", { name: "knockout.seeding.saveSeeds" }));
    await waitFor(() => expect(api.sent("PATCH", SEEDING)).toHaveLength(1));
    expect(api.sent("PATCH", SEEDING)[0].body).toEqual({ playerIds: ["b", "d", "c", "a"] });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("knockout.seeding.savedToast"));
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("'randomize' shuffles (the draw stubbed); the order is kept until the page sends new players", async () => {
    // Math.random() → 0 always swaps with the first: [A,B,C,D] → [B,C,D,A].
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { user, rerender } = renderDom(<SeedingEditor tournamentId="t1" initialPlayers={PLAYERS} />);
    await user.click(screen.getByRole("button", { name: "knockout.seeding.randomize" }));
    vi.mocked(Math.random).mockRestore();
    expect(seedList()).toEqual(["Bert", "Cleo", "Dirk", "Anna"]);
    // The same props again (a parent re-render): the local order stays.
    rerender(<SeedingEditor tournamentId="t1" initialPlayers={PLAYERS} />);
    expect(seedList()).toEqual(["Bert", "Cleo", "Dirk", "Anna"]);
    // New players from the server (after router.refresh): their seeds win.
    rerender(<SeedingEditor tournamentId="t1" initialPlayers={[...PLAYERS]} />);
    expect(seedList()).toEqual(["Anna", "Bert", "Cleo", "Dirk"]);
  });

  it("a refused save toasts the server's message, keeps the order and re-enables the button", async () => {
    api.on("PATCH", SEEDING, json(400, { error: "started" }));
    const { user } = renderDom(<SeedingEditor tournamentId="t1" initialPlayers={PLAYERS} />);
    await user.click(screen.getByRole("button", { name: "knockout.seeding.applyByRating" }));
    const save = screen.getByRole("button", { name: "knockout.seeding.saveSeeds" }) as HTMLButtonElement;
    await user.click(save);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("started"));
    await waitFor(() => expect(save.disabled).toBe(false));
    expect(seedList()).toEqual(["Bert", "Dirk", "Cleo", "Anna"]);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("by keyboard: Space lifts a row, ArrowDown moves it, Space drops it; save sends that order", async () => {
    api.on("PATCH", SEEDING, { status: 204 });
    stackRows("ol > li");
    const { user } = renderDom(<SeedingEditor tournamentId="t1" initialPlayers={PLAYERS} />);
    // The drag handle's name is translated (knockout.seeding.dragToReorder).
    screen.getAllByRole("button", { name: "knockout.seeding.dragToReorder" })[0].focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{ArrowDown}");
    await user.keyboard(" ");
    await waitFor(() => expect(seedList()).toEqual(["Bert", "Cleo", "Anna", "Dirk"]));
    await user.click(screen.getByRole("button", { name: "knockout.seeding.saveSeeds" }));
    await waitFor(() => expect(api.sent("PATCH", SEEDING)).toHaveLength(1));
    expect(api.sent("PATCH", SEEDING)[0].body).toEqual({ playerIds: ["b", "c", "a", "d"] });
  });

  it("by keyboard: Escape cancels a lifted row", async () => {
    stackRows("ol > li");
    const { user } = renderDom(<SeedingEditor tournamentId="t1" initialPlayers={PLAYERS} />);
    screen.getAllByRole("button", { name: "knockout.seeding.dragToReorder" })[0].focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(seedList()).toEqual(["Anna", "Bert", "Cleo", "Dirk"]));
  });

  it("read-only: no reorder or save controls, the list and preview stay", () => {
    const editable = renderDom(<SeedingEditor tournamentId="t1" initialPlayers={PLAYERS} />);
    expect(screen.queryAllByRole("button").length).toBeGreaterThan(0);
    editable.unmount();
    renderDom(<SeedingEditor tournamentId="t1" initialPlayers={PLAYERS} readOnly />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(seedList()).toEqual(["Anna", "Bert", "Cleo", "Dirk"]);
    expect(preview()).toHaveLength(2);
  });
});
