/**
 * "Notify me" (docs/plans/web-push-notifications.md §6): the dialog body of
 * every state, the button, the player page's bell link, and the i18n keys
 * they use. No jsdom here: components are rendered with react-dom/server
 * (the body is exported for that; the dialog itself is a portal) and
 * `useTranslations` answers "namespace.key" (src/test/setup-intl.ts). The
 * browser half (axe, the click flow) is e2e/tests/ui/push/notify-me.spec.ts.
 */
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import de from "../../../../../messages/de.json";
import en from "../../../../../messages/en.json";
import { NotifyDialogBody, type NotifyDialogBodyProps } from "../notify-dialog";
import { NotifyButton, type NotifyButtonProps } from "../notify-button";
import { FollowPlayerLink, followPlayerHref } from "../follow-player-link";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, scroll: _scroll, ...rest }: { href: string; scroll?: boolean; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const players = Array.from({ length: 60 }, (_, i) => ({
  id: `p${i + 1}`,
  name: `Player ${i + 1}`,
  startingRank: i + 1,
  teamName: i === 0 ? "SK Altbach" : null,
}));

function props(overrides: Partial<NotifyDialogBodyProps> = {}): NotifyDialogBodyProps {
  return {
    phase: "ready",
    listStatus: "ready",
    onRetryList: () => undefined,
    isTeam: false,
    players,
    teams: [],
    saved: [],
    selected: [],
    query: "",
    refused: false,
    busy: false,
    onQueryChange: () => undefined,
    onToggle: () => undefined,
    onSave: () => undefined,
    onStopAll: () => undefined,
    ...overrides,
  };
}

const render = (overrides: Partial<NotifyDialogBodyProps> = {}) =>
  renderToStaticMarkup(<NotifyDialogBody {...props(overrides)} />);

describe("NotifyDialogBody states", () => {
  it("checking: a status line only", () => {
    const html = render({ phase: "checking" });
    expect(html).toContain('data-testid="notify-state-checking"');
    expect(html).toContain('role="status"');
    expect(html).not.toContain("notify-picker");
  });

  it("unsupported (Journey E): the explanation, no picker", () => {
    const html = render({ phase: "unsupported" });
    expect(html).toContain("publicPush.unsupported.title");
    expect(html).toContain("publicPush.unsupported.body");
    expect(html).not.toContain("notify-picker");
  });

  it("ios-needs-install (Journey D): three numbered steps instead of the picker", () => {
    const html = render({ phase: "ios-needs-install" });
    expect(html).toContain("<ol");
    expect(html.match(/<li>/g)).toHaveLength(3);
    for (const step of ["step1", "step2", "step3"]) expect(html).toContain(`publicPush.ios.${step}`);
    expect(html).not.toContain("notify-picker");
  });

  it("denied: how to re-allow, per platform", () => {
    const html = render({ phase: "denied" });
    for (const key of ["title", "body", "android", "desktop", "iphone", "reload"]) {
      expect(html).toContain(`publicPush.denied.${key}`);
    }
    expect(html).not.toContain("notify-picker");
  });

  it("error (worker never ready): an alert", () => {
    const html = render({ phase: "error" });
    expect(html).toContain('role="alert"');
    expect(html).toContain("publicPush.error.body");
  });

  it.each(["ready", "subscribed"] as const)("%s: the picker", (phase) => {
    const html = render({ phase });
    expect(html).toContain('data-testid="notify-picker"');
    expect(html).toContain('data-testid="notify-search"');
    expect(html).toContain("publicPush.wholeTournament");
  });
});

describe("the name list (loaded when the dialog is first opened)", () => {
  it("loading: a status line instead of the picker's lists", () => {
    const html = render({ listStatus: "loading" });
    expect(html).toContain('data-testid="notify-list-loading"');
    expect(html).toMatch(/role="status"[^>]*data-testid="notify-list-loading"/);
    expect(html).toContain("publicPush.listLoading");
    expect(html).not.toContain('data-testid="notify-player-checkbox"');
    expect(html).not.toContain('data-testid="notify-save"');
  });

  it("error: an alert with a retry button", () => {
    const html = render({ listStatus: "error" });
    expect(html).toMatch(/role="alert"[^>]*data-testid="notify-list-error"/);
    expect(html).toContain("publicPush.listError");
    expect(html).toMatch(/<button[^>]*data-testid="notify-list-retry"[^>]*>publicPush.listRetry<\/button>/);
    expect(html).not.toContain('data-testid="notify-player-checkbox"');
  });

  it("ready: the lists, no loading or error line", () => {
    const html = render({ listStatus: "ready" });
    expect(html).toContain('data-testid="notify-player-checkbox"');
    expect(html).not.toContain("notify-list-loading");
    expect(html).not.toContain("notify-list-error");
  });

  it("a state without the picker ignores the list status", () => {
    expect(render({ phase: "denied", listStatus: "loading" })).not.toContain("notify-list-loading");
  });
});

describe("the picker", () => {
  it("renders 50 players and says how many more match (no silent cap)", () => {
    const html = render();
    expect(html.match(/data-testid="notify-player-checkbox"/g)).toHaveLength(50);
    expect(html).toContain('data-testid="notify-more-matches"');
    expect(html).toContain("publicPush.moreMatches");
  });

  it("filters by the query", () => {
    const html = render({ query: "Player 1" });
    // Player 1, 10–19 = 11 matches.
    expect(html.match(/data-testid="notify-player-checkbox"/g)).toHaveLength(11);
    expect(html).not.toContain("notify-more-matches");
  });

  it("an empty result says so", () => {
    expect(render({ query: "zzz" })).toContain("publicPush.noMatch");
  });

  it("every checkbox has an accessible name", () => {
    const html = render({ query: "Player 2" });
    const labelled = html.match(/role="checkbox"[^>]*aria-labelledby="([^"]+)"/g) ?? [];
    expect(labelled.length).toBeGreaterThan(0);
    for (const tag of labelled) {
      const id = tag.match(/aria-labelledby="([^"]+)"/)![1];
      expect(html).toContain(`id="${id}"`);
    }
  });

  it("shows the selection as removable chips and the counter in a live region", () => {
    const html = render({
      selected: [{ playerId: "p1", name: "Player 1" }, { tournament: true }],
    });
    expect(html).toContain('data-testid="notify-chips"');
    expect(html).toContain('aria-label="publicPush.removeChip"');
    expect(html).toMatch(/role="status" aria-live="polite"[^>]*data-testid="notify-counter"/);
    expect(html).toContain("publicPush.counter");
    expect(html).not.toContain("publicPush.limitReached");
  });

  it("at the limit: the message, and unticked boxes are disabled", () => {
    const full = players.slice(0, 20).map((p) => ({ playerId: p.id, name: p.name }));
    const html = render({ selected: full });
    expect(html).toContain("publicPush.limitReached");
    expect(html).toMatch(/data-disabled=""[^>]*data-testid="notify-player-checkbox"|data-testid="notify-player-checkbox"[^>]*data-disabled/);
  });

  it("a refused add (the ?follow= player did not fit) is explained", () => {
    expect(render({ selected: [], refused: true })).toContain("publicPush.limitReached");
  });

  it("team tournaments get the teams section", () => {
    const html = render({ isTeam: true, teams: [{ id: "t1", name: "SK Altbach" }] });
    expect(html).toContain("publicPush.teamsHeading");
    expect(html).toContain("SK Altbach");
    expect(html).toContain("publicPush.searchLabelTeam");
    expect(render()).not.toContain("publicPush.teamsHeading");
  });

  it("Save is disabled until the selection differs from the saved set", () => {
    const disabled = (html: string) => / disabled=""/.test(html.match(/<button[^>]*data-testid="notify-save"[^>]*>/)![0]);
    expect(disabled(render())).toBe(true);
    expect(disabled(render({ selected: [{ tournament: true }] }))).toBe(false);
    const same = [{ playerId: "p1", name: "Player 1" }];
    expect(disabled(render({ saved: same, selected: same }))).toBe(true);
    expect(disabled(render({ selected: [{ tournament: true }], busy: true }))).toBe(true);
  });

  it("Stop all is offered only when the device follows something here", () => {
    expect(render()).not.toContain("notify-stop-all");
    expect(render({ saved: [{ tournament: true }], selected: [{ tournament: true }] })).toContain("notify-stop-all");
  });
});

describe("NotifyButton", () => {
  it("server render: the bell with its label, inactive, nothing requested", () => {
    const html = renderToStaticMarkup(
      <NotifyButton slugOrId="stadt" vapidPublicKey="BKey" isTeam={false} />,
    );
    expect(html).toContain('data-testid="notify-button"');
    expect(html).toContain('aria-label="publicPush.button"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('data-active="false"');
    expect(html).toContain("print:hidden");
    expect(html).not.toContain("notify-count");
  });
});

describe("FollowPlayerLink", () => {
  it("links to the same page with ?follow=", async () => {
    const html = renderToStaticMarkup(
      await FollowPlayerLink({ playerPagePath: "/public/tournaments/s/players/p1", playerId: "p1", playerName: "Anna" }),
    );
    expect(html).toContain('href="/public/tournaments/s/players/p1?follow=p1"');
    expect(html).toContain('aria-label="publicPush.followPlayerLabel"');
    expect(followPlayerHref("/x", "a b")).toBe("/x?follow=a%20b");
  });
});

describe("i18n", () => {
  // Every state rendered; `useTranslations` answers "publicPush.<key>", so
  // the markup names each key the components ask for.
  const markup = [
    ...(["checking", "unsupported", "ios-needs-install", "denied", "error"] as const).map((phase) => render({ phase })),
    render({ listStatus: "loading" }),
    render({ listStatus: "error" }),
    render({ query: "zzz" }),
    render({ refused: true }),
    render({ isTeam: true, teams: [{ id: "t1", name: "SK Altbach" }], query: "Altbach" }),
    render({ saved: [{ tournament: true }], selected: [{ tournament: true }, { playerId: "p1", name: "Player 1" }] }),
    render({ selected: players.slice(0, 20).map((p) => ({ playerId: p.id, name: p.name })) }),
    renderToStaticMarkup(<NotifyButton slugOrId="stadt" vapidPublicKey="BKey" isTeam={false} />),
  ].join("\n");
  const keys = [...new Set([...markup.matchAll(/publicPush\.([A-Za-z0-9.]+[A-Za-z0-9])/g)].map((m) => m[1]))];

  function lookup(bundle: Record<string, unknown>, key: string): unknown {
    return key.split(".").reduce<unknown>((node, part) => (node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined), bundle.publicPush);
  }

  it("the rendered states ask for keys of every part of the dialog", () => {
    expect(keys).toEqual(expect.arrayContaining(["button", "ios.step3", "moreMatches", "listLoading", "listError", "listRetry"]));
  });

  it.each([
    ["de", de],
    ["en", en],
  ] as const)("every rendered publicPush key exists in %s", (_name, bundle) => {
    for (const key of keys) expect(typeof lookup(bundle as Record<string, unknown>, key), key).toBe("string");
  });

  it("no hardcoded user-facing English in the markup", () => {
    expect(markup).not.toMatch(/>\s*(Notify me|Save|Search|Players|Teams)\s*</);
  });
});

describe("NotifyButtonProps", () => {
  // The public layout renders on every page view: the button takes the push
  // config only; the name list is loaded when the dialog is first opened.
  it("carries no player or team list", () => {
    expectTypeOf<keyof NotifyButtonProps>().toEqualTypeOf<"slugOrId" | "vapidPublicKey" | "isTeam">();
  });
});
