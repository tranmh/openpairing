import { describe, test, expect } from "vitest";
import type { ReactElement } from "react";

// PortalPlayerSwitcher has zero test coverage and no hooks at all, so it's
// callable directly as a plain function.

import { PortalPlayerSwitcher } from "../portal-player-switcher";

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

function collectButtons(node: unknown, out: ReactElement<{ className?: string; ["aria-pressed"]?: boolean; children?: unknown }>[] = []) {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => collectButtons(n, out));
    return out;
  }
  const el = node as ReactElement<{ children?: unknown }>;
  if ("type" in el && el.type === "button") {
    out.push(el as ReactElement<{ className?: string; ["aria-pressed"]?: boolean; children?: unknown }>);
  }
  if ("props" in el) collectButtons(el.props?.children, out);
  return out;
}

describe("PortalPlayerSwitcher", () => {
  test("renders null with fewer than 2 players (nothing to switch between)", () => {
    expect(
      PortalPlayerSwitcher({ players: [], activePlayerId: "", onChange: () => {} }),
    ).toBeNull();
    expect(
      PortalPlayerSwitcher({
        players: [{ id: "p1", name: "Alice" }],
        activePlayerId: "p1",
        onChange: () => {},
      }),
    ).toBeNull();
  });

  test("renders one button per player when there are 2+", () => {
    const out = PortalPlayerSwitcher({
      players: [
        { id: "p1", name: "Alice" },
        { id: "p2", name: "Bob" },
      ],
      activePlayerId: "p1",
      onChange: () => {},
    });
    const buttons = collectButtons(out);
    expect(buttons.length).toBe(2);
  });

  test("marks exactly the active player's button with aria-pressed and the 'on' class", () => {
    const out = PortalPlayerSwitcher({
      players: [
        { id: "p1", name: "Alice" },
        { id: "p2", name: "Bob" },
      ],
      activePlayerId: "p2",
      onChange: () => {},
    });
    const buttons = collectButtons(out);
    const alice = buttons.find((b) => flatten(b).includes("Alice"))!;
    const bob = buttons.find((b) => flatten(b).includes("Bob"))!;
    expect(alice.props["aria-pressed"]).toBe(false);
    expect(alice.props.className).toBe("bg-chip");
    expect(bob.props["aria-pressed"]).toBe(true);
    expect(bob.props.className).toBe("bg-chip on");
  });

  test("clicking a player's button calls onChange with that player's id", () => {
    const calls: string[] = [];
    const out = PortalPlayerSwitcher({
      players: [
        { id: "p1", name: "Alice" },
        { id: "p2", name: "Bob" },
      ],
      activePlayerId: "p1",
      onChange: (id) => calls.push(id),
    });
    const buttons = collectButtons(out) as ReactElement<{ onClick?: () => void; children?: unknown }>[];
    const bob = buttons.find((b) => flatten(b).includes("Bob"))!;
    bob.props.onClick?.();
    expect(calls).toEqual(["p2"]);
  });
});
