import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * The narrow colour swap (POST …/pairings/swap-colors) belongs to the
 * individual view only: the team and knockout views must never offer it nor
 * send it, wherever their code ends up living (the request module they share
 * with PairingsView defines it). Every control of those views is pressed and
 * every select changed, one per fresh mount, against a server that refuses
 * every change; no swap-colors request may go out and no swap control may show.
 */

// Its timer reads `document`; the harness has none.
vi.mock("@/components/pairing/use-page-refresh", () => ({ usePageRefresh: () => {} }));
vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
vi.mock("sonner", async () => (await import("./spies")).sonnerModule());
vi.mock("next/navigation", async () => (await import("./spies")).navigationModule());
vi.mock("next-intl", async () => (await import("./spies")).intlModule());

import type { ReactNode } from "react";
import { TeamPairingsView } from "../../team-pairings-view";
import { KnockoutView } from "../../knockout-view";
import { findAll, type Element } from "@/test/element-tree";
import { T, fakeApi, json, mountView, stubConfirm, type FakeApi } from "./fixtures";
import { resetSpies } from "./spies";
import { semis } from "./ko-data";
import { summary, teamRound } from "./team-data";

let api: FakeApi;
beforeEach(() => {
  resetSpies();
  api = fakeApi();
  stubConfirm(true);
  // Every mutation is refused (the views' error paths render no foreign
  // data); what matters is which requests a press sends at all.
  for (const method of ["POST", "PATCH", "DELETE", "PUT"]) api.on(method, /.*/, json(400, {}));
});
afterEach(() => vi.unstubAllGlobals());

const FAKE_EVENT = { preventDefault() {}, stopPropagation() {} };
const isSwapControl = (el: Element) =>
  [el.props["aria-label"], el.props.title].includes("pairing.swapColors");
const buttons = (tree: ReactNode) => findAll(tree, (el) => typeof el.props.onClick === "function");
const selects = (tree: ReactNode) => findAll(tree, (el) => typeof el.props.onValueChange === "function");
const valuesOf = (select: Element): string[] => {
  const items = select.props.items;
  if (Array.isArray(items)) return items.map((i) => (typeof i === "object" && i ? String((i as { value: unknown }).value) : String(i)));
  if (items && typeof items === "object") return Object.keys(items);
  return [];
};

type Setup = { name: string; mount: () => ReturnType<typeof mountView>; prepare?: (v: ReturnType<typeof mountView>) => Promise<void> };

const teamSetup = (type: string, status: string): Setup => ({
  name: `TeamPairingsView ${type} ${status}`,
  mount: () => {
    api.on("GET", `${T}/rounds/1`, json(200, teamRound(1, { status })));
    return mountView(TeamPairingsView, {
      tournamentId: "t1",
      tournamentType: type,
      totalRounds: 5,
      sortingDisplay: "NATIONAL_RATING",
      initialRounds: [summary(1, status)],
      canReopenRound: true,
      isTestCopy: true,
    } as never) as ReturnType<typeof mountView>;
  },
});

const koSetup = (status: string, isTeam: boolean): Setup => ({
  name: `KnockoutView ${isTeam ? "team" : "individual"} ${status}`,
  mount: () => {
    const s = semis(status, status === "COMPLETED" ? "WHITE_WIN" : "NOT_PLAYED", status === "COMPLETED" ? "BLACK_WIN" : "NOT_PLAYED");
    return mountView(KnockoutView, {
      tournamentId: "t1",
      initialRounds: [s.round],
      initialPairings: [s.pairings],
      canReopenRound: true,
      isTestCopy: true,
      isTeam,
    } as never) as ReturnType<typeof mountView>;
  },
  // The round list (result entry, delete / reopen, the editor) is a tab away.
  prepare: async (v) => {
    await v.click({ label: "pairing.listView" });
  },
});

const SETUPS: Setup[] = [
  teamSetup("SWISS_TEAM", "PAIRED"),
  teamSetup("SWISS_TEAM", "COMPLETED"),
  teamSetup("RR_TEAM", "IN_PROGRESS"),
  teamSetup("KNOCKOUT_TEAM", "PAIRED"),
  koSetup("PAIRED", false),
  koSetup("COMPLETED", false),
  koSetup("PAIRED", true),
];

describe("the team and knockout views never swap colours", () => {
  it.each(SETUPS.map((s) => [s.name, s] as const))("%s: no swap control, no swap-colors request whatever is pressed", async (_name, setup) => {
    const fresh = async () => {
      const v = setup.mount();
      await v.settle();
      if (setup.prepare) await setup.prepare(v);
      return v;
    };
    const first = await fresh();
    const nButtons = buttons(first.tree).length;
    const nSelects = selects(first.tree).length;
    expect(nButtons, "controls to press").toBeGreaterThan(3);
    let pressed = 0;
    for (let i = 0; i < nButtons; i += 1) {
      const v = await fresh();
      const el = buttons(v.tree)[i];
      if (!el || el.props.disabled) continue;
      try {
        await (el.props.onClick as (e: unknown) => unknown)(FAKE_EVENT);
        await v.settle();
        pressed += 1;
      } catch {
        // A control that needs a real DOM event: its request (if any) is still recorded.
      }
      expect(findAll(v.tree, isSwapControl), `after pressing control ${i}`).toEqual([]);
    }
    for (let i = 0; i < nSelects; i += 1) {
      // Two other values per select: a result, a team-mate for the board order.
      const current = selects(first.tree)[i].props.value;
      for (const value of valuesOf(selects(first.tree)[i]).filter((x) => x !== current).slice(0, 2)) {
        const v = await fresh();
        const el = selects(v.tree)[i];
        if (!el || el.props.disabled) continue;
        await (el.props.onValueChange as (x: string, e: unknown) => unknown)(value, FAKE_EVENT);
        await v.settle();
      }
    }
    expect(pressed, "controls pressed").toBeGreaterThan(3);
    expect(api.requests.filter((r) => r.method !== "GET").length, "mutations sent").toBeGreaterThan(0);
    expect(api.requests.filter((r) => r.url.includes("swap-colors"))).toEqual([]);
    expect(findAll(first.tree, isSwapControl)).toEqual([]);
  }, 60_000);
});
