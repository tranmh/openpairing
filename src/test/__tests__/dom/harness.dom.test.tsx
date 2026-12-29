// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";

/**
 * The DOM test harness itself (src/test/dom/index.tsx). Every test stands on
 * its own (passes under --sequence.shuffle): the before / after routines are
 * called inside the test where a test needs them.
 */

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  afterDomTest,
  beforeDomTest,
  chooseOption,
  dialogClosed,
  findDialog,
  lateRequestGuard,
  renderDom,
  rowOf,
  screen,
  stackRows,
  toast as toastSpy,
  within,
} from "@/test/dom";
import { fakeApi, stubConfirm } from "@/test/fake-api";

/** `fetch` as the file starts, before any test or hook ran. */
const fetchAtFileStart = globalThis.fetch;

const GUARD_ERROR = /request after test end \(or with no fakeApi\(\) in place\): GET \/api\/x/;

function Picker() {
  const t = useTranslations("demo");
  const [value, setValue] = useState("a");
  return (
    <table>
      <tbody>
        <tr>
          <td>{t("row", { n: 1 })}</td>
          <td>
            <Select value={value} onValueChange={(v) => v && (setValue(v), toast.success(`picked ${v}`))} items={{ a: "Alpha", b: "Bravo" }}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="a">Alpha</SelectItem>
                <SelectItem value="b">Bravo</SelectItem>
              </SelectContent>
            </Select>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

describe("src/test/dom", () => {
  it("renders, translates to namespace.key + params, picks a Select option through its portal, spies on toasts", async () => {
    const { user } = renderDom(<Picker />);
    const row = await rowOf('demo.row{"n":1}');
    const box = within(row).getByRole("combobox");
    expect(box.textContent).toContain("Alpha");
    await chooseOption(user, box, "Bravo");
    expect(box.textContent).toContain("Bravo");
    expect(toastSpy.success).toHaveBeenCalledWith("picked b");
  });

  it("before each test: the toast / router spies are reset", () => {
    toastSpy.error("left over");
    beforeDomTest();
    expect(toastSpy.error).not.toHaveBeenCalled();
  });

  it("after each test: unmounted, fakeApi / stubConfirm unstubbed back to the guard, spies restored", async () => {
    renderDom(<Picker />);
    const api = fakeApi();
    stubConfirm(false);
    stackRows("tr");
    await fetch("/api/x");
    expect(api.requests).toHaveLength(1);
    expect(document.createElement("div").getBoundingClientRect().height).toBe(40);

    afterDomTest();

    expect(document.body.innerHTML).toBe("");
    expect(globalThis.fetch).toBe(lateRequestGuard);
    await expect(fetch("/api/x")).rejects.toThrow(GUARD_ERROR);
    expect(api.requests).toHaveLength(1);
    expect(vi.isMockFunction(globalThis.confirm)).toBe(false);
    expect(document.createElement("div").getBoundingClientRect().height).toBe(0);
  });

  it("with no fakeApi in place, fetch rejects with a clear error and sends nothing — from the file's start", async () => {
    expect(fetchAtFileStart).toBe(lateRequestGuard);
    expect(globalThis.fetch).toBe(lateRequestGuard);
    await expect(fetch("/api/x")).rejects.toThrow(GUARD_ERROR);
  });

  it("a promise chain that outlives its test hits the guard, not the network", async () => {
    const api = fakeApi();
    const late = new Promise((r) => setTimeout(r, 10)).then(() => fetch("/api/x"));
    // The test ends before the chain sends.
    afterDomTest();
    await expect(late).rejects.toThrow(GUARD_ERROR);
    expect(api.requests).toEqual([]);
  });

  it("finds an open dialog by name and sees it close on Escape", async () => {
    const { user } = renderDom(
      <Dialog>
        <DialogTrigger>open</DialogTrigger>
        <DialogContent>
          <DialogTitle>title</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    await user.click(screen.getByRole("button", { name: "open" }));
    await findDialog("title");
    await user.keyboard("{Escape}");
    await dialogClosed("title");
  });

  it("stackRows lays rows out 40 px apart", () => {
    renderDom(
      <ol>
        <li>one</li>
        <li>two</li>
      </ol>,
    );
    stackRows("ol > li");
    expect(screen.getByText("one").getBoundingClientRect().top).toBe(0);
    expect(screen.getByText("two").getBoundingClientRect().top).toBe(40);
  });
});
