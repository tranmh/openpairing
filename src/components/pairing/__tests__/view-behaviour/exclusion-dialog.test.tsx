import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * ExclusionDialog (players sitting a round out) on its own, and where the
 * pairing editor offers it.
 */

vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
vi.mock("sonner", async () => (await import("./spies")).sonnerModule());
vi.mock("next/navigation", async () => (await import("./spies")).navigationModule());
vi.mock("next-intl", async () => (await import("./spies")).intlModule());

import { ExclusionDialog } from "../../exclusion-dialog";
import { PairingsView } from "../../pairings-view";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { findAll } from "@/test/element-tree";
import { T, blockBody, compactText, deferred, fakeApi, isDisabled, json, mountView, player, propsOf, treeText, type FakeApi } from "./fixtures";
import { resetSpies, toast } from "./spies";

let api: FakeApi;
beforeEach(() => {
  resetSpies();
  api = fakeApi();
});
afterEach(() => vi.unstubAllGlobals());

const PLAYERS = `${T}/players`;
const EXCLUSIONS = `${T}/rounds/3/exclusions`;
const SAVE = { label: "common.save" };

function servePlayers() {
  api.on("GET", PLAYERS, json(200, [
    { id: "a", name: "Anna", active: true },
    { id: "b", name: "Bert", active: true },
    { id: "w", name: "Wanda", active: false },
  ]));
  api.on("GET", EXCLUSIONS, json(200, { playerIds: ["b"] }));
}

async function openDialog(paired = new Set<string>(["a"])) {
  const v = mountView(ExclusionDialog, { tournamentId: "t1", roundNumber: 3, pairedPlayerIds: paired });
  await v.settle();
  (propsOf(v.tree, Dialog).onOpenChange as (open: boolean) => void)(true);
  await v.settle();
  return v;
}

/** [name, checked] of every row. */
const rows = (tree: unknown) =>
  findAll(tree as never, (el) => el.type === "label").map((el) => [
    compactText(el).replace(/exclusion\.inPairings$/, ""),
    (findAll(el, (c) => c.type === Checkbox)[0].props.checked as boolean),
  ]);
const checkbox = (tree: unknown, name: string) =>
  findAll(tree as never, (el) => el.type === "label" && compactText(el).startsWith(name)).flatMap((el) => findAll(el, (c) => c.type === Checkbox))[0];

describe("ExclusionDialog", () => {
  it("loads nothing until opened; then the active players with this round's exclusions ticked", async () => {
    servePlayers();
    const v = mountView(ExclusionDialog, { tournamentId: "t1", roundNumber: 3, pairedPlayerIds: new Set<string>() });
    await v.settle();
    expect(api.requests).toEqual([]);
    (propsOf(v.tree, Dialog).onOpenChange as (open: boolean) => void)(true);
    await v.settle();
    expect(api.requests.map((r) => `${r.method} ${r.url}`).sort()).toEqual([`GET ${PLAYERS}`, `GET ${EXCLUSIONS}`]);
    expect(rows(v.tree)).toEqual([
      ["Anna", false],
      ["Bert", true],
    ]);
  });

  it("a tick toggles both ways", async () => {
    servePlayers();
    const v = await openDialog();
    (checkbox(v.tree, "Anna").props.onCheckedChange as () => void)();
    v.render();
    (checkbox(v.tree, "Bert").props.onCheckedChange as () => void)();
    v.render();
    expect(rows(v.tree)).toEqual([
      ["Anna", true],
      ["Bert", false],
    ]);
    (checkbox(v.tree, "Anna").props.onCheckedChange as () => void)();
    v.render();
    expect(rows(v.tree)).toEqual([
      ["Anna", false],
      ["Bert", false],
    ]);
  });

  it("excluding a player already paired this round says so", async () => {
    servePlayers();
    const v = await openDialog(new Set(["a"]));
    const hint = () => findAll(v.tree, (el) => el.type === "label" && compactText(el) === "Annaexclusion.inPairings").length;
    expect(hint()).toBe(0);
    // Bert is excluded but not paired: nothing to re-pair, no hint.
    expect(findAll(v.tree, (el) => el.type === "label" && compactText(el).includes("inPairings"))).toHaveLength(0);
    (checkbox(v.tree, "Anna").props.onCheckedChange as () => void)();
    v.render();
    expect(hint()).toBe(1);
  });

  it("save waits for the list to load", async () => {
    const players = deferred();
    api.on("GET", PLAYERS, () => players.promise);
    api.on("GET", EXCLUSIONS, json(200, { playerIds: [] }));
    const v = mountView(ExclusionDialog, { tournamentId: "t1", roundNumber: 3, pairedPlayerIds: new Set<string>() });
    await v.settle();
    (propsOf(v.tree, Dialog).onOpenChange as (open: boolean) => void)(true);
    await v.settle();
    expect(treeText(v.tree)).toContain("common.loading");
    expect(isDisabled(v.tree, SAVE)).toBe(true);
    players.resolve(json(200, []));
    await v.settle();
    expect(isDisabled(v.tree, SAVE)).toBe(false);
  });

  it("save PUTs the whole set and closes; a refusal toasts (message, else common.actionFailed) and stays open", async () => {
    servePlayers();
    api.once("PUT", EXCLUSIONS, json(400, { error: "locked" }));
    api.once("PUT", EXCLUSIONS, json(400, {}));
    api.on("PUT", EXCLUSIONS, { status: 204 });
    const v = await openDialog();
    (checkbox(v.tree, "Anna").props.onCheckedChange as () => void)();
    v.render();
    await v.click(SAVE);
    await v.click(SAVE);
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["locked", "common.actionFailed"]);
    expect(propsOf(v.tree, Dialog).open).toBe(true);
    await v.click(SAVE);
    expect(api.sent("PUT", EXCLUSIONS).map((r) => (r.body as { playerIds: string[] }).playerIds.sort())).toEqual([
      ["a", "b"],
      ["a", "b"],
      ["a", "b"],
    ]);
    expect(propsOf(v.tree, Dialog).open).toBe(false);
  });

  it("an explained 409 (exclusions without effect) opens the blocked dialog above it, no toast", async () => {
    servePlayers();
    api.on("PUT", EXCLUSIONS, json(409, blockBody("EXCLUSIONS_ROUND_STARTED")));
    const v = await openDialog();
    await v.click(SAVE);
    expect(propsOf(v.tree, BlockedActionDialog).block).toMatchObject({ code: "EXCLUSIONS_ROUND_STARTED" });
    expect(toast.error).not.toHaveBeenCalled();
    expect(propsOf(v.tree, Dialog).open).toBe(true);
  });
});

describe("where the pairing editor offers it", () => {
  const ANNA = player("a", "Anna", 2200, 1);
  const BERT = player("b", "Bert", 2100, 2);
  const round = (status: string) => ({
    id: "r1",
    roundNumber: 1,
    status,
    pairings: [{ id: "p1", boardNumber: 1, result: "NOT_PLAYED", whitePlayer: ANNA, blackPlayer: BERT }],
    scoresBefore: {},
  });

  it.each([
    ["SWISS", undefined, "PAIRED", true],
    ["ROUND_ROBIN", "manual", "PAIRED", true],
    ["SWISS", undefined, "IN_PROGRESS", false],
    ["ROUND_ROBIN", "standard", "PAIRED", false],
    ["WAM", undefined, "PAIRED", false],
  ] as const)("%s %s, a %s round: %s", async (type, rrMode, status, offered) => {
    api.on("GET", `${T}/rounds/1`, json(200, round(status)));
    const v = mountView(PairingsView, { tournamentId: "t1", tournamentType: type, rrMode, totalRounds: 5, sortingDisplay: "NATIONAL_RATING", initialRounds: [{ id: "r1", roundNumber: 1, status }] } as never);
    await v.settle();
    await v.click({ label: "pairing.editPairings" });
    const dialogs = findAll(v.tree, (el) => el.type === ExclusionDialog);
    expect(dialogs.length > 0).toBe(offered);
    if (offered) expect([...(dialogs[0].props.pairedPlayerIds as Set<string>)].sort()).toEqual(["a", "b"]);
  });
});
