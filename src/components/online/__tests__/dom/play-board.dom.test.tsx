// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { findDialog, renderDom, screen } from "@/test/dom";
import { deriveBoardView } from "@/lib/online/board-view";
import type { Seat } from "@/lib/online/types";
import { PlayBoard } from "../../play-board";
import { gameView } from "../fixtures";

function square(container: HTMLElement, name: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-square="${name}"]`);
  if (!el) throw new Error(`no square ${name}`);
  return el;
}

function mount(seat: Seat, over: Parameters<typeof gameView>[0] = {}, interactive = true) {
  const onMove = vi.fn();
  const view = deriveBoardView(gameView(over), seat);
  const r = renderDom(
    <PlayBoard view={view} orientation={seat} onMove={interactive ? onMove : undefined} label="board" />,
  );
  return { ...r, onMove };
}

describe("PlayBoard", () => {
  it("moves by click: select a piece, its targets are marked, click a target", async () => {
    const { container, user, onMove } = mount("WHITE");
    await user.click(square(container, "e2"));
    expect(square(container, "e2").getAttribute("aria-selected")).toBe("true");
    expect(square(container, "e4").querySelector("[data-target]")).not.toBeNull();
    expect(square(container, "e5").querySelector("[data-target]")).toBeNull();
    await user.click(square(container, "e4"));
    expect(onMove).toHaveBeenCalledWith("e2e4");
  });

  it("names every square and its piece", () => {
    const { container } = mount("WHITE");
    expect(square(container, "e2").getAttribute("aria-label")).toBe(
      'online.play.square{"square":"e2","piece":"online.play.pieces.wP"}',
    );
    expect(square(container, "e4").getAttribute("aria-label")).toBe(
      'online.play.square{"square":"e4","piece":"online.play.emptySquare"}',
    );
  });

  it("ignores a click on a square the piece cannot reach", async () => {
    const { container, user, onMove } = mount("WHITE");
    await user.click(square(container, "e2"));
    await user.click(square(container, "e5"));
    expect(onMove).not.toHaveBeenCalled();
    expect(square(container, "e2").getAttribute("aria-selected")).toBe("false");
  });

  it("does nothing on the opponent's turn or when read-only", async () => {
    const black = mount("BLACK");
    await black.user.click(square(black.container, "e7"));
    await black.user.click(square(black.container, "e5"));
    expect(black.onMove).not.toHaveBeenCalled();
    black.unmount();

    const readOnly = mount("WHITE", {}, false);
    await readOnly.user.click(square(readOnly.container, "e2"));
    expect(square(readOnly.container, "e4").querySelector("[data-target]")).toBeNull();
  });

  it("asks for the promotion piece", async () => {
    const { container, user, onMove } = mount("WHITE", { startFen: "8/P7/8/8/8/8/8/k6K w - - 0 1" });
    await user.click(square(container, "a7"));
    await user.click(square(container, "a8"));
    expect(onMove).not.toHaveBeenCalled();
    const dialog = await findDialog("online.play.promotion.title");
    expect(dialog).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "online.play.promotion.n" }));
    expect(onMove).toHaveBeenCalledWith("a7a8n");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("moves by keyboard: arrows move the focus, Enter selects and moves", async () => {
    const { container, user, onMove } = mount("WHITE");
    // The roving tab stop starts at the bottom-left square (a1 for White).
    expect(square(container, "a1").tabIndex).toBe(0);
    await user.tab();
    expect(document.activeElement).toBe(square(container, "a1"));
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowUp}");
    expect(document.activeElement).toBe(square(container, "e2"));
    expect(square(container, "e2").tabIndex).toBe(0);
    expect(square(container, "a1").tabIndex).toBe(-1);
    await user.keyboard("{Enter}{ArrowUp}{ArrowUp}");
    expect(document.activeElement).toBe(square(container, "e4"));
    await user.keyboard(" ");
    expect(onMove).toHaveBeenCalledWith("e2e4");
  });

  it("flips the board for Black", () => {
    const { container } = mount("BLACK");
    const cells = Array.from(container.querySelectorAll<HTMLElement>("[data-square]")).map((c) => c.dataset.square);
    expect(cells[0]).toBe("h1");
    expect(cells[7]).toBe("a1");
    expect(cells[63]).toBe("a8");
    expect(square(container, "h8").tabIndex).toBe(0); // bottom-left for Black
    const white = Array.from(mount("WHITE").container.querySelectorAll<HTMLElement>("[data-square]")).map((c) => c.dataset.square);
    expect(white[0]).toBe("a8");
    expect(white[63]).toBe("h1");
  });
});
