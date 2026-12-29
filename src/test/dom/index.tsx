/**
 * DOM tests: a client component rendered into a real DOM (happy-dom) and
 * driven with real clicks and keys (@testing-library/react + user-event).
 * The other harness, src/test/component-harness.ts, mounts without a DOM; the
 * two coexist — see src/components/CLAUDE.md, "Tests", for when to use which.
 *
 * A DOM test opts in per file; the rest of the suite keeps the node
 * environment (vitest.config.ts is unchanged). Put DOM tests, named
 * `*.dom.test.tsx`, in a `dom/` folder under `__tests__/` (this harness's
 * own: src/test/__tests__/dom/harness.dom.test.tsx), start the file with the
 * pragma, mock the three modules through src/test/dom/mocks.ts, then import
 * this module:
 *
 *   // @vitest-environment happy-dom
 *   vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
 *   vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
 *   vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
 *   import { renderDom, screen } from "@/test/dom";
 *
 * Importing this module installs, for every test of the file:
 * - BEFORE each test, the reset of the toast / router spies (`beforeDomTest`);
 * - AFTER each test (`afterDomTest`), the unmount (`cleanup`; Testing Library
 *   also registers it itself under vitest's globals — called here so it holds
 *   with RTL_SKIP_AUTO_CLEANUP too), `vi.unstubAllGlobals()` (so a
 *   `fakeApi()` / `stubConfirm()` of src/test/fake-api.ts never leaks into the
 *   next test), `vi.restoreAllMocks()` (a `vi.spyOn`, `stackRows`);
 * - for the whole file, a `fetch` guard (`lateRequestGuard`): with no
 *   `fakeApi()` in place — a promise chain that outlived its test, or a test
 *   that forgot to stub — `fetch` rejects with a clear error instead of
 *   reaching happy-dom's real `fetch` (vitest's happy-dom page is
 *   http://localhost:3000, where a dev server often runs). It is the value
 *   `fakeApi()`'s `vi.stubGlobal` replaces and `vi.unstubAllGlobals()`
 *   restores.
 *
 * No polyfill was needed: Base UI's Select, Dialog and AlertDialog (portals,
 * focus trap, Escape, exit animations) and user-event's pointer and keyboard
 * events run on happy-dom as they are. What it lacks is layout (every rect is
 * zero): see `stackRows` below.
 *
 * Requests: `fakeApi()` (src/test/fake-api.ts) in `beforeEach`, then wait for
 * them with `waitFor` — never `setTimeout` sleeps. Texts: the translator of
 * ./mocks shows `namespace.key` (+ params as JSON), so query by key.
 */
import { afterEach, beforeEach, expect, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, render, screen, waitFor, within, type RenderResult } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { resetDomSpies } from "./mocks";

/** `fetch` while no `fakeApi()` is in place: rejects, never sends. */
export const lateRequestGuard = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  return Promise.reject(
    new Error(
      `request after test end (or with no fakeApi() in place): ${method} ${url} — ` +
        "await the request inside its test, or stub fetch with fakeApi()",
    ),
  );
};

function installLateRequestGuard(): void {
  const scopes = [globalThis, (globalThis as { window?: typeof globalThis }).window].filter(Boolean) as (typeof globalThis)[];
  for (const scope of scopes) scope.fetch = lateRequestGuard as typeof fetch;
}
installLateRequestGuard();

/** What runs before each DOM test (exported for the harness's own test). */
export function beforeDomTest(): void {
  resetDomSpies();
}

/** What runs after each DOM test (exported for the harness's own test). */
export function afterDomTest(): void {
  cleanup();
  vi.unstubAllGlobals();
  installLateRequestGuard();
  vi.restoreAllMocks();
}

beforeEach(beforeDomTest);
afterEach(afterDomTest);

export interface DomRender extends RenderResult {
  /** A user-event session: `await user.click(el)`, `await user.keyboard("{Escape}")`. */
  user: UserEvent;
}

/** Render `ui` into the document with a fresh user-event session. */
export function renderDom(ui: ReactElement): DomRender {
  const user = userEvent.setup();
  return { user, ...render(ui) };
}

/** The table row (`<tr>`) showing `text` (a player, a team, a board label). */
export async function rowOf(text: string | RegExp): Promise<HTMLTableRowElement> {
  const cells = await screen.findAllByText(text);
  const rows = [...new Set(cells.map((c) => c.closest("tr")).filter((r): r is HTMLTableRowElement => r !== null))];
  expect(rows, `one row showing ${String(text)}`).toHaveLength(1);
  return rows[0];
}

/**
 * Pick `option` in a Select: click its trigger (`combobox`), wait for the
 * listbox Base UI portals into the body, click the option.
 */
export async function chooseOption(user: UserEvent, combobox: HTMLElement, option: string | RegExp): Promise<void> {
  await user.click(combobox);
  const listbox = await screen.findByRole("listbox");
  await user.click(within(listbox).getByRole("option", { name: option }));
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
}

/** The open dialog (`dialog` or `alertdialog`) named `name`. */
export async function findDialog(name: string | RegExp): Promise<HTMLElement> {
  const all = await waitFor(() => {
    const found = [...screen.queryAllByRole("dialog", { name }), ...screen.queryAllByRole("alertdialog", { name })];
    expect(found, `an open dialog named ${String(name)}`).not.toHaveLength(0);
    return found;
  });
  expect(all, `one dialog named ${String(name)}`).toHaveLength(1);
  return all[0];
}

/** Wait until no dialog named `name` is open (Base UI unmounts it after its exit animation). */
export async function dialogClosed(name: string | RegExp): Promise<void> {
  await waitFor(() =>
    expect([...screen.queryAllByRole("dialog", { name }), ...screen.queryAllByRole("alertdialog", { name })]).toHaveLength(0),
  );
}

/**
 * happy-dom has no layout: every `getBoundingClientRect()` is zero, so a
 * library that moves by geometry (dnd-kit's keyboard sorting) finds nothing
 * to move to. This stacks the elements matching `rowSelector` (and whatever
 * they contain) `height` px apart, in document order, for the rest of the
 * test (`vi.restoreAllMocks()` or the next file undoes it). Use it only for
 * keyboard reordering of a vertical list.
 */
export function stackRows(rowSelector: string, height = 40): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const row = this.closest(rowSelector);
    const index = row?.parentElement ? Array.from(row.parentElement.children).indexOf(row) : 0;
    const top = index * height;
    return { x: 0, y: top, top, left: 0, right: 300, bottom: top + height, width: 300, height, toJSON: () => ({}) } as DOMRect;
  });
}

// Re-exported with `from`: a bare `export { screen }` of the imported binding
// came out as happy-dom's `window.screen` under vitest's module transform.
export { screen, waitFor, within } from "@testing-library/react";
export { toast, router } from "./mocks";
