import { describe, test, expect } from "vitest";
import type { ReactElement } from "react";

// LiveGameBadge has zero test coverage. It has no hooks at all, so it can be
// called directly as a plain function — same direct-call technique as
// impersonation-banner.test.tsx — without rendering via ReactDOM (no jsdom here).

import { LiveGameBadge } from "../live-game-badge";

function flatten(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flatten).join("");
  const el = node as ReactElement;
  if (typeof el === "object" && "props" in el) {
    const props = (el as ReactElement<{ children?: unknown }>).props;
    return flatten(props?.children);
  }
  return "";
}

describe("LiveGameBadge", () => {
  test("live=true renders the live label with the live tag variant", () => {
    const out = LiveGameBadge({
      live: true,
      liveLabel: "LIVE",
      gameLabel: "Game 3",
    });
    expect(flatten(out)).toContain("LIVE");
    expect(flatten(out)).not.toContain("Game 3");
  });

  test("live=false renders the finished-game label with the muted tag variant", () => {
    const out = LiveGameBadge({
      live: false,
      liveLabel: "LIVE",
      gameLabel: "Game 3",
    });
    expect(flatten(out)).toContain("Game 3");
    expect(flatten(out)).not.toContain("LIVE");
  });

  test("without an href, renders the bare tag (no Link wrapper)", () => {
    const out = LiveGameBadge({
      live: true,
      liveLabel: "LIVE",
      gameLabel: "Game 3",
    }) as ReactElement<{ type?: unknown }>;
    const type = out.type as unknown;
    const name = typeof type === "string" ? type : (type as { name?: string })?.name;
    expect(name).not.toBe("Link");
  });

  test("with an href, wraps the tag in a Link pointing at the game viewer", () => {
    const out = LiveGameBadge({
      live: true,
      href: "/public/tournaments/x/games/42",
      liveLabel: "LIVE",
      gameLabel: "Game 3",
    }) as ReactElement<{ href?: string }>;
    expect(out.props.href).toBe("/public/tournaments/x/games/42");
  });

  test("href=null behaves the same as href omitted (bare tag, no Link)", () => {
    const out = LiveGameBadge({
      live: false,
      href: null,
      liveLabel: "LIVE",
      gameLabel: "Game 3",
    }) as ReactElement<{ type?: unknown; props?: { href?: string } }>;
    // If it had wrapped in a Link, `.props.href` would exist; a bare Tag
    // element has no href prop at all.
    expect((out as unknown as { props: { href?: string } }).props.href).toBeUndefined();
  });

  test("aria-label on the Link mirrors the live/finished state, not a fixed string", () => {
    const liveOut = LiveGameBadge({
      live: true,
      href: "/x",
      liveLabel: "Live now",
      gameLabel: "Finished",
    }) as ReactElement<{ ["aria-label"]?: string }>;
    expect(liveOut.props["aria-label"]).toBe("Live now");

    const doneOut = LiveGameBadge({
      live: false,
      href: "/x",
      liveLabel: "Live now",
      gameLabel: "Finished",
    }) as ReactElement<{ ["aria-label"]?: string }>;
    expect(doneOut.props["aria-label"]).toBe("Finished");
  });
});
