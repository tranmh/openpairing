import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * A kiosk tab polls JSON snapshots whose shape can grow (open issues A12
 * added `variant: "grouped"`). A tab still running an older bundle must not
 * crash on a variant it does not know: the shell shows a neutral "please
 * reload" state and reloads the page once (the new bundle knows the shape);
 * if the reload did not help, it stays on the notice instead of looping.
 */

vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
vi.mock("sonner", () => ({ Toaster: () => null, toast: {} }));
vi.mock("@/lib/client/api-fetch", () => ({ apiFetch: vi.fn(async () => ({ ok: false })) }));

import { mountComponent } from "@/test/component-harness";
import { findOne } from "@/test/element-tree";
import { KioskShell } from "../kiosk-shell";
import type { KioskConfig } from "@/lib/kiosk/parse-config";
import type { KioskInitialSnapshots } from "../kiosk-shell";

const TOURNAMENT = {
  id: "t1",
  publicSlug: "group-open",
  name: "Group Open",
  type: "ROUND_ROBIN",
  currentRoundNumber: 2,
};

const CONFIG: KioskConfig = {
  views: [
    { kind: "builtin", token: "standings" },
    { kind: "builtin", token: "crosstable" },
  ],
  rotate: false,
  interval: 30,
  title: null,
  submit: false,
  showHeader: false,
};

/** A snapshot of a shape this bundle does not know (a later deploy's variant). */
const FUTURE = {
  variant: "some-future-variant",
  tournamentName: "Group Open",
  tournamentType: "ROUND_ROBIN",
  updatedAt: "2026-03-15T12:00:00.000Z",
  sections: [],
} as unknown as NonNullable<KioskInitialSnapshots["standings"]>;

let reload: ReturnType<typeof vi.fn>;
let storage: Map<string, string>;

beforeEach(() => {
  vi.useFakeTimers();
  reload = vi.fn();
  storage = new Map();
  vi.stubGlobal("window", {
    location: { reload },
    sessionStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mount(initialSnapshots: KioskInitialSnapshots) {
  return mountComponent(KioskShell, { tournament: TOURNAMENT, config: CONFIG, initialSnapshots });
}

describe("KioskShell with a snapshot variant it does not know", () => {
  it("standings: shows the reload notice instead of throwing, and reloads once", () => {
    const shell = mount({ standings: FUTURE });
    const { html } = shell.render();
    expect(html).toContain('data-testid="kiosk-reload-notice"');
    expect(html).toContain("kiosk.reloadNeeded");
    shell.runEffects();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("crosstable: the same notice", () => {
    const shell = mount({ crosstable: FUTURE as never });
    // The first view is standings (no snapshot yet): switch to the crosstable tab.
    const { html, tree } = shell.render();
    expect(html).not.toContain('data-testid="kiosk-reload-notice"');
    const tab = findOne(
      tree,
      (el) => el.type === "button" && el.props.children === "kiosk.viewCrosstable",
      "crosstable tab",
    );
    (tab.props.onClick as () => void)();
    expect(shell.render().html).toContain('data-testid="kiosk-reload-notice"');
  });

  it("a reload that did not help: the notice stays, no reload loop", () => {
    const first = mount({ standings: FUTURE });
    first.render();
    first.runEffects();
    expect(reload).toHaveBeenCalledTimes(1);
    // The page came back with the same bundle (sessionStorage survives a reload).
    const second = mount({ standings: FUTURE });
    expect(second.render().html).toContain('data-testid="kiosk-reload-notice"');
    second.runEffects();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a known variant renders as before and clears the reload marker", () => {
    storage.set("kiosk-reload-attempted", "1");
    const shell = mount({
      standings: {
        variant: "individual",
        tournamentName: "Group Open",
        tournamentType: "ROUND_ROBIN",
        ratedFide: false,
        fideRatingType: "STANDARD",
        updatedAt: "2026-03-15T12:00:00.000Z",
        round: 2,
        totalRounds: 5,
        rows: [],
        tiebreakColumns: [],
      } as unknown as NonNullable<KioskInitialSnapshots["standings"]>,
    });
    expect(shell.render().html).not.toContain('data-testid="kiosk-reload-notice"');
    shell.runEffects();
    expect(reload).not.toHaveBeenCalled();
    expect(storage.has("kiosk-reload-attempted")).toBe(false);
  });
});

/**
 * Online play (docs/plans/online-play.md): the games produce the results, so
 * a kiosk configured with result submission offers none for an online
 * tournament (the route answers 409 ONLINE_PLAY_RESULTS).
 */
describe("KioskShell — result submission and online play", () => {
  const withSubmit = { ...CONFIG, submit: true, showHeader: true };
  const html = (onlinePlay: boolean) =>
    mountComponent(KioskShell, {
      tournament: { ...TOURNAMENT, type: "SWISS", onlinePlay },
      config: withSubmit,
      initialSnapshots: {},
    }).render().html;

  it("offered without online play", () => {
    expect(html(false)).toContain("kiosk.submitResult");
  });

  it("hidden with online play", () => {
    expect(html(true)).not.toContain("kiosk.submitResult");
  });
});
