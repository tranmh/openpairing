// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * PairingsView with real clicks: what the no-DOM view-behaviour tests
 * (../view-behaviour/pairings-view.test.tsx) reach only by calling a
 * handler from the element tree — the Select's popup, the confirmation
 * dialogs Base UI portals into the body, the keyboard.
 */

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { PairingsView } from "../../pairings-view";
import { chooseOption, dialogClosed, findDialog, renderDom, rowOf, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json, stubConfirm, type FakeApi } from "@/test/fake-api";
import { READINESS, T, blockBody, player, readiness } from "../view-behaviour/builders";

type Props = Parameters<typeof PairingsView>[0];

const ANNA = player("a", "Anna", 2200, 1);
const BERT = player("b", "Bert", 2100, 2);
const CLEO = player("c", "Cleo", 2000, 3);
const DIRK = player("d", "Dirk", 1900, 4);

function indRound(n: number, status = "PAIRED", r1 = "NOT_PLAYED", r2 = "NOT_PLAYED") {
  return {
    id: `r${n}`,
    roundNumber: n,
    status,
    pairings: [
      { id: `p${n}-1`, boardNumber: 1, result: r1, whitePlayer: ANNA, blackPlayer: BERT },
      { id: `p${n}-2`, boardNumber: 2, result: r2, whitePlayer: CLEO, blackPlayer: DIRK },
    ],
    scoresBefore: {},
  };
}
const summary = (n: number, status = "PAIRED") => ({ id: `r${n}`, roundNumber: n, status });

let api: FakeApi;
beforeEach(() => {
  api = fakeApi();
  api.on("GET", READINESS, json(200, readiness()));
  stubConfirm(true);
});

function renderPv(props: Partial<Props> = {}) {
  return renderDom(
    <PairingsView
      {...({
        tournamentId: "t1",
        tournamentType: "SWISS",
        totalRounds: 5,
        initialRounds: [],
        sortingDisplay: "NATIONAL_RATING",
        ...props,
      } as Props)}
    />,
  );
}

/** Rendered with `rounds` served and listed, the last one on show. */
async function withRounds(rounds: ReturnType<typeof indRound>[], props: Partial<Props> = {}) {
  for (const r of rounds) api.on("GET", `${T}/rounds/${r.roundNumber}`, json(200, r));
  const view = renderPv({ initialRounds: rounds.map((r) => summary(r.roundNumber, r.status)), ...props });
  await screen.findByText("Anna");
  return view;
}

const mutations = () => api.mutations().map((r) => `${r.method} ${r.url}`);
const resultBox = async (name: string) => within(await rowOf(name)).getByRole("combobox");

describe("result entry through the result Select", () => {
  it("opens the popup, picks 1 - 0: the PATCH is sent and the round shows the server's answer", async () => {
    // The answer also carries board 2's draw, entered meanwhile elsewhere:
    // only the server's snapshot can show it.
    api.on("PATCH", `${T}/rounds/1`, json(200, indRound(1, "IN_PROGRESS", "WHITE_WIN", "DRAW")));
    const { user } = await withRounds([indRound(1)]);
    const box = await resultBox("Anna");
    const board2 = await resultBox("Cleo");
    expect(board2.textContent).toContain("—");
    await chooseOption(user, box, "1 - 0");
    await waitFor(() => expect(api.sent("PATCH", `${T}/rounds/1`)).toHaveLength(1));
    expect(api.sent("PATCH", `${T}/rounds/1`)[0].body).toEqual({ results: [{ pairingId: "p1-1", result: "WHITE_WIN" }] });
    await waitFor(() => expect(board2.textContent).toContain("½ - ½"));
    expect(box.textContent).toContain("1 - 0");
  });

  it("a refused save rolls the cell back and toasts", async () => {
    api.on("PATCH", `${T}/rounds/1`, json(400, { error: "closed" }));
    const { user } = await withRounds([indRound(1)]);
    const box = await resultBox("Anna");
    const before = box.textContent;
    await chooseOption(user, box, "½ - ½");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("closed"));
    await waitFor(() => expect(box.textContent).toBe(before));
  });

  it("by keyboard: focus the Select, open it with Enter, move with the arrows, pick with Enter", async () => {
    api.on("PATCH", `${T}/rounds/1`, json(200, indRound(1, "IN_PROGRESS", "WHITE_WIN")));
    const { user } = await withRounds([indRound(1)]);
    const box = await resultBox("Anna");
    box.focus();
    await user.keyboard("{Enter}");
    const listbox = await screen.findByRole("listbox");
    // Opened on the current result ("—"); one step down is 1 - 0.
    const highlighted = () => within(listbox).queryAllByRole("option").find((o) => o.hasAttribute("data-highlighted"))?.textContent;
    await waitFor(() => expect(highlighted()).toBe("—"));
    await user.keyboard("{ArrowDown}");
    await waitFor(() => expect(highlighted()).toBe("1 - 0"));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(api.sent("PATCH", `${T}/rounds/1`)).toHaveLength(1));
    expect(api.sent("PATCH", `${T}/rounds/1`)[0].body).toEqual({ results: [{ pairingId: "p1-1", result: "WHITE_WIN" }] });
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await waitFor(() => expect(box.textContent).toContain("1 - 0"));
  });

  it("a completed round's Select does not open (the unfinished round's does)", async () => {
    const { user } = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW"), indRound(2)]);
    // Round 2 (paired) on show: its Select opens.
    await user.click(await resultBox("Anna"));
    expect(await screen.findByRole("listbox")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    // Round 1 (completed): the same click opens nothing.
    await user.click(screen.getByRole("button", { name: /^common\.round 1\b/ }));
    await waitFor(async () => expect((await resultBox("Anna")).textContent).toContain("½ - ½"));
    await user.click(await resultBox("Anna"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

describe("colour swap", () => {
  it("the swap button opens the confirmation; confirming POSTs swap-colors and the row shows the new colours", async () => {
    const swapped = indRound(1);
    swapped.pairings[0] = { ...swapped.pairings[0], whitePlayer: BERT, blackPlayer: ANNA };
    api.on("POST", `${T}/rounds/1/pairings/swap-colors`, json(200, swapped));
    const { user } = await withRounds([indRound(1)], { canReopenRound: true });
    await user.click(within(await rowOf("Anna")).getByRole("button", { name: "pairing.swapColors" }));
    const dialog = await findDialog("pairing.swapColorsConfirmTitle");
    expect(mutations()).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "pairing.swapColors" }));
    await waitFor(() => expect(mutations()).toEqual([`POST ${T}/rounds/1/pairings/swap-colors`]));
    expect(api.mutations()[0].body).toEqual({ pairingIds: ["p1-1"] });
    await dialogClosed("pairing.swapColorsConfirmTitle");
    await waitFor(async () => expect((await rowOf("Anna")).textContent).toMatch(/Bert.*Anna/));
  });

  it("Escape closes the confirmation without a request", async () => {
    const { user } = await withRounds([indRound(1)], { canReopenRound: true });
    await user.click(within(await rowOf("Anna")).getByRole("button", { name: "pairing.swapColors" }));
    await findDialog("pairing.swapColorsConfirmTitle");
    await user.keyboard("{Escape}");
    await dialogClosed("pairing.swapColorsConfirmTitle");
    expect(mutations()).toEqual([]);
  });
});

describe("delete round through the confirmation dialog", () => {
  it("cancel sends nothing; confirm DELETEs and shows the round before", async () => {
    api.on("DELETE", `${T}/rounds/2`, json(200, { scope: "single" }));
    const { user } = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW"), indRound(2)]);
    const chip2 = () => screen.queryByRole("button", { name: /^common\.round 2\b/ });
    expect(chip2()).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "pairing.deleteRound" }));
    let dialog = await findDialog("pairing.deleteRound 2?");
    await user.click(within(dialog).getByRole("button", { name: "common.cancel" }));
    await dialogClosed("pairing.deleteRound 2?");
    expect(mutations()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "pairing.deleteRound" }));
    dialog = await findDialog("pairing.deleteRound 2?");
    await user.click(within(dialog).getByRole("button", { name: "common.delete" }));
    await waitFor(() => expect(mutations()).toEqual([`DELETE ${T}/rounds/2`]));
    await waitFor(() => expect(chip2()).toBeNull());
    // Round 1 (completed, DRAW) is on show again: its Select shows the draw.
    await waitFor(async () => expect((await resultBox("Anna")).textContent).toContain("½ - ½"));
  });

  it("Escape closes the confirmation without a request; focus moves into the dialog and back to the trigger", async () => {
    const { user } = await withRounds([indRound(1)]);
    const trigger = screen.getByRole("button", { name: "pairing.deleteRound" });
    await user.click(trigger);
    const dialog = await findDialog("pairing.deleteRound 1?");
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Escape}");
    await dialogClosed("pairing.deleteRound 1?");
    expect(mutations()).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});

describe("reopen asks with confirm()", () => {
  it("declined sends nothing; accepted PATCHes reopen and the round is open again", async () => {
    api.on("PATCH", `${T}/rounds/1`, json(200, indRound(1, "IN_PROGRESS", "DRAW", "DRAW")));
    const { user } = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")], { canReopenRound: true });
    const reopen = () => screen.queryByRole("button", { name: "pairing.reopenRound" });
    const declined = stubConfirm(false);
    await user.click(reopen()!);
    expect(declined).toHaveBeenCalledWith("pairing.reopenRoundConfirm");
    expect(mutations()).toEqual([]);
    const accepted = stubConfirm(true);
    await user.click(reopen()!);
    expect(accepted).toHaveBeenCalledWith("pairing.reopenRoundConfirm");
    await waitFor(() => expect(api.mutations()).toEqual([{ method: "PATCH", url: `${T}/rounds/1`, body: { action: "reopen" } }]));
    await waitFor(() => expect(reopen()).toBeNull());
  });
});

describe("the blocked-action dialog", () => {
  it("accept resends the generation with ?ack= and the new round shows", async () => {
    api.once("POST", `${T}/rounds`, json(409, blockBody("LATE_ENTRY", { overridable: true })));
    api.on("POST", `${T}/rounds?ack=LATE_ENTRY`, json(201, indRound(1)));
    const { user } = renderPv();
    await user.click(await screen.findByRole("button", { name: "pairing.generateRound1" }));
    const dialog = await findDialog("blocks.dialog.title");
    expect(within(dialog).getByText("reason of LATE_ENTRY")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "blocks.dialog.accept" }));
    await waitFor(() => expect(mutations()).toEqual([`POST ${T}/rounds`, `POST ${T}/rounds?ack=LATE_ENTRY`]));
    await dialogClosed("blocks.dialog.title");
    expect(await screen.findByText("Anna")).toBeTruthy();
  });

  it("a workaround button (pair manually) closes the dialog and makes the round by hand", async () => {
    api.once("POST", `${T}/rounds`, json(409, blockBody("SOME_BLOCK", { workarounds: [{ id: "pairManually" }] })));
    api.on("POST", `${T}/rounds?manual=1`, json(201, indRound(1)));
    const { user } = renderPv();
    await user.click(await screen.findByRole("button", { name: "pairing.generateRound1" }));
    const dialog = await findDialog("blocks.dialog.title");
    // Not overridable: the footer has its cancel, but no accept.
    expect(within(dialog).getByRole("button", { name: "blocks.dialog.cancel" })).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "blocks.dialog.accept" })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "label pairManually" }));
    await waitFor(() => expect(mutations()).toEqual([`POST ${T}/rounds`, `POST ${T}/rounds?manual=1`]));
    await dialogClosed("blocks.dialog.title");
  });

  it("Escape (cancel) closes it without a second request", async () => {
    api.on("POST", `${T}/rounds`, json(409, blockBody("LATE_ENTRY", { overridable: true })));
    const { user } = renderPv();
    await user.click(await screen.findByRole("button", { name: "pairing.generateRound1" }));
    await findDialog("blocks.dialog.title");
    await user.keyboard("{Escape}");
    await dialogClosed("blocks.dialog.title");
    expect(mutations()).toEqual([`POST ${T}/rounds`]);
  });
});

describe("generation dialogs", () => {
  it("sort warning: 'sort now and continue' resorts, then generates; no toast", async () => {
    api.once("POST", `${T}/rounds`, json(409, { code: "PARTICIPANTS_NOT_SORTED", violations: { players: true } }));
    api.on("POST", `${T}/players/resort`, json(200, {}));
    api.on("POST", `${T}/rounds`, json(201, indRound(1)));
    const { user } = renderPv();
    await user.click(await screen.findByRole("button", { name: "pairing.generateRound1" }));
    const dialog = await findDialog("pairing.participantsNotSortedTitle");
    await user.click(within(dialog).getByRole("button", { name: "pairing.sortNowAndContinue" }));
    await waitFor(() => expect(mutations()).toEqual([`POST ${T}/rounds`, `POST ${T}/players/resort`, `POST ${T}/rounds`]));
    await dialogClosed("pairing.participantsNotSortedTitle");
    expect(await screen.findByText("Anna")).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("unrated lottery: confirming generates with ?unratedLottery=1 and says so", async () => {
    api.once("POST", `${T}/rounds`, json(400, { code: "NO_RATING_FOR_DISPLAY", count: 2 }));
    api.on("POST", `${T}/rounds?unratedLottery=1`, json(201, indRound(1)));
    const { user } = renderPv();
    await user.click(await screen.findByRole("button", { name: "pairing.generateRound1" }));
    const dialog = await findDialog("pairing.unratedLotteryTitle");
    await user.click(within(dialog).getByRole("button", { name: "pairing.unratedLotteryConfirm" }));
    await waitFor(() => expect(mutations()).toEqual([`POST ${T}/rounds`, `POST ${T}/rounds?unratedLottery=1`]));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("pairing.unratedLotteryApplied"));
    await dialogClosed("pairing.unratedLotteryTitle");
  });

  it("Escape closes the unrated lottery without a request", async () => {
    api.once("POST", `${T}/rounds`, json(400, { code: "NO_RATING_FOR_DISPLAY", count: 2 }));
    const { user } = renderPv();
    await user.click(await screen.findByRole("button", { name: "pairing.generateRound1" }));
    await findDialog("pairing.unratedLotteryTitle");
    await user.keyboard("{Escape}");
    await dialogClosed("pairing.unratedLotteryTitle");
    expect(mutations()).toEqual([`POST ${T}/rounds`]);
  });
});
