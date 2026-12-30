// @vitest-environment happy-dom
/** Quick result entry: 1 = left wins, 0 = right wins, 2 or 5 = draw, then the next field. */
import { describe, expect, it, vi } from "vitest";
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
import { renderDom } from "@/test/dom";
import { QuickResults, quickResultProps } from "../../quick-results";

function mount(results: string[], drawsAllowed = true) {
  const enter = vi.fn();
  const view = renderDom(
    <QuickResults enabled>
      {results.map((r, i) => (
        <button key={i} type="button" {...quickResultProps(r, (next) => enter(i, next), { drawsAllowed })}>{`game ${i}`}</button>
      ))}
    </QuickResults>,
  );
  return { enter, user: view.user };
}

describe("quick result entry", () => {
  it("is always on: the first key goes to the first open game, then it jumps on", async () => {
    const { enter, user } = mount(["WHITE_WIN", "NOT_PLAYED", "NOT_PLAYED", "NOT_PLAYED", "NOT_PLAYED"]);
    expect(document.querySelector("[data-quick-next]")?.textContent).toBe("game 1");
    await user.keyboard("1025");
    expect(enter.mock.calls).toEqual([[1, "WHITE_WIN"], [2, "BLACK_WIN"], [3, "DRAW"], [4, "DRAW"]]);
  });
  it("other keys do nothing; Ctrl+1 stays the browser's", async () => {
    const { enter, user } = mount(["NOT_PLAYED"]);
    await user.keyboard("37{Control>}1{/Control}");
    expect(enter).not.toHaveBeenCalled();
  });
  it("no draw where none is allowed", async () => {
    const { enter, user } = mount(["NOT_PLAYED"], false);
    await user.keyboard("2");
    expect(enter).not.toHaveBeenCalled();
  });
  it("not while typing, nor behind a dialog", async () => {
    const { enter, user } = mount(["NOT_PLAYED"]);
    const input = document.body.appendChild(document.createElement("input"));
    input.focus();
    await user.keyboard("1");
    input.remove();
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    await user.keyboard("1");
    dialog.remove();
    expect(enter).not.toHaveBeenCalled();
    // A closed menu that stays in the page, hidden, is no obstacle.
    const menu = document.body.appendChild(document.createElement("div"));
    menu.hidden = true;
    menu.innerHTML = '<div role="listbox"></div>';
    await user.keyboard("1");
    menu.remove();
    expect(enter).toHaveBeenCalledWith(0, "WHITE_WIN");
  });
});
