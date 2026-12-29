/**
 * Shared fixtures of the pairing-view behaviour tests
 * (docs/plans/entropy-refactoring-round-2.md, Issue 4, step 0).
 *
 * The three pairing views are driven the way an arbiter uses them, and only
 * what the arbiter observes is asserted — the requests sent (method, URL,
 * body), the toasts (kind, key, options) and what renders — so the tests hold
 * while handlers move between the views, shared hooks and new child
 * components:
 *
 * - `mountView` mounts a view with `src/test/component-harness.ts` (its own and
 *   its hooks' state, effects run after every render like React commits).
 * - `view.tree` is the view's element tree EXPANDED through every child
 *   component (`expandTree`), so a control is found by its test id or label
 *   wherever it is rendered. `view.html` is the full markup (dialog content
 *   that Base UI portals is not in it: read dialogs from the tree).
 * - `fakeApi()` replaces the global `fetch`: `apiFetch` and the sort action
 *   both go through it, so a request is seen whichever module sends it.
 *
 * Never address state by hook index, never name a handler: find the control,
 * call what the user would trigger, let the requests answer, look again.
 */
import { expect } from "vitest";
import Link from "next/link";
import * as dndCore from "@dnd-kit/core";
import * as dndSortable from "@dnd-kit/sortable";
import type { ReactNode } from "react";
import { expandTree, mountComponent, type Mounted } from "@/test/component-harness";
import { findAll, findOne, isElement, textOf, type Element, type ElementPredicate } from "@/test/element-tree";

// ─── Which components are leaves (kept unrendered in the expanded tree) ─────

/** Every export of the shadcn/ui modules (Base UI primitives included): what tests drive by props. */
const UI_MODULES = import.meta.glob<Record<string, unknown>>(
  ["/src/components/ui/*.tsx", "!/src/components/ui/sonner.tsx"],
  { eager: true },
);
const LEAVES = new Set<unknown>([Link, ...Object.values(dndCore), ...Object.values(dndSortable)]);
for (const mod of Object.values(UI_MODULES)) for (const value of Object.values(mod)) LEAVES.add(value);

/** The expanded tree of a view: every app component rendered, ui / library components kept as leaves. */
export function expand(tree: ReactNode): ReactNode {
  return expandTree(tree, { isLeaf: (type) => LEAVES.has(type) });
}

// ─── Fake API (src/test/fake-api.ts) and data builders (./builders) ─────────

export { fakeApi, json, networkError, deferred, stubConfirm } from "@/test/fake-api";
export type { ApiRequest, Reply, FakeApi } from "@/test/fake-api";
export { player, block, blockBody, readiness, previewData, T, READINESS } from "./builders";

// ─── Driving a mounted view ─────────────────────────────────────────────────

/** Let pending fetches, `.json()` reads and their continuations run. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 0));
}

const FAKE_EVENT = { preventDefault() {}, stopPropagation() {} };

export interface View<P> {
  readonly mounted: Mounted<P>;
  /** Render once (effects run) and expand. */
  render(props?: P): { html: string; tree: ReactNode };
  /** Render, let the requests answer, render again — until quiet. */
  settle(props?: P): Promise<{ html: string; tree: ReactNode }>;
  /** The last settled / rendered markup and expanded tree. */
  readonly html: string;
  readonly tree: ReactNode;
  /** Press the one enabled control matching `which` (test id, label or predicate), then settle. */
  click(which: Which, from?: ReactNode): Promise<void>;
  /** Pick `value` in the Select found by `which` (a predicate on the Select element), then settle. */
  choose(select: Element, value: string): Promise<void>;
}

export type Which = { testId: string } | { label: string | RegExp } | ElementPredicate;

/** Text of an element without whitespace (immune to how JSX splits its text). */
export const compactText = (node: unknown) => textOf(node).replace(/\s+/g, "");

export function predicateOf(which: Which): ElementPredicate {
  if (typeof which === "function") return which;
  if ("testId" in which) return (el) => el.props["data-testid"] === which.testId;
  const { label } = which;
  const want = typeof label === "string" ? label.replace(/\s+/g, "") : null;
  return (el) =>
    typeof el.props.onClick === "function" &&
    (want !== null ? compactText(el) === want : (label as RegExp).test(compactText(el)));
}

const describeWhich = (which: Which) =>
  typeof which === "function" ? "control (predicate)" : "testId" in which ? `[data-testid=${which.testId}]` : `control labelled ${String(which.label)}`;

/** The controls matching `which` in `tree`. */
export function controls(tree: ReactNode, which: Which): Element[] {
  return findAll(tree, predicateOf(which));
}

/** True when a control matching `which` is rendered (enabled or not). */
export function has(tree: ReactNode, which: Which): boolean {
  return controls(tree, which).length > 0;
}

/** The one control matching `which`; fails when it is missing, ambiguous or disabled. */
export function enabledControl(tree: ReactNode, which: Which): Element {
  const el = findOne(tree, predicateOf(which), describeWhich(which));
  expect(el.props.disabled, `${describeWhich(which)} is disabled`).toBeFalsy();
  return el;
}

/** Whether the one control matching `which` is disabled. */
export function isDisabled(tree: ReactNode, which: Which): boolean {
  return Boolean(findOne(tree, predicateOf(which), describeWhich(which)).props.disabled);
}

export function mountView<P extends object>(Component: (props: P) => ReactNode, props: P): View<P> {
  const mounted = mountComponent(Component, props, { autoRunEffects: true });
  let last = { html: "", tree: null as ReactNode };
  const render = (next?: P) => {
    const { html, tree } = mounted.render(next);
    last = { html, tree: expand(tree) };
    return last;
  };
  const settle = async (next?: P) => {
    render(next);
    for (let i = 0; i < 4; i += 1) {
      await flush();
      render();
    }
    return last;
  };
  return {
    mounted,
    render,
    settle,
    get html() {
      return last.html;
    },
    get tree() {
      return last.tree;
    },
    async click(which, from) {
      const el = enabledControl(from ?? last.tree, which);
      await (el.props.onClick as (e: unknown) => unknown)(FAKE_EVENT);
      await settle();
    },
    async choose(select, value) {
      await (select.props.onValueChange as (v: string, e?: unknown) => unknown)(value, FAKE_EVENT);
      await settle();
    },
  };
}

// ─── Reading what the arbiter sees ─────────────────────────────────────────

/** The innermost table rows whose text contains every one of `texts`. */
export function rowsWith(tree: ReactNode, ...texts: string[]): Element[] {
  const rows = findAll(tree, (el) => el.type === "tr" && texts.every((t) => compactText(el).includes(t.replace(/\s+/g, ""))));
  return rows.filter((row) => !rows.some((other) => other !== row && findAll(row.props.children, (el) => el === other).length > 0));
}

/** The one row showing `texts`. */
export function rowWith(tree: ReactNode, ...texts: string[]): Element {
  const rows = rowsWith(tree, ...texts);
  if (rows.length !== 1) throw new Error(`expected one row with ${texts.join(" + ")}, found ${rows.length}`);
  return rows[0];
}

/** The table rows (`<tr>`) whose first cell reads `first` (a board number, a match label). */
export function rowsByFirstCell(tree: ReactNode, first: string): Element[] {
  return findAll(tree, (el) => {
    if (el.type !== "tr") return false;
    const cells = findAll(el.props.children, (c) => c.type === "td" || c.type === "th");
    if (cells.length === 0) return false;
    const text = compactText(cells[0]);
    return text === first || (text.startsWith(first) && !/^\d/.test(text.slice(first.length)));
  });
}

/** The one row whose first cell reads `first`. */
export function boardRow(tree: ReactNode, first: string | number): Element {
  const rows = rowsByFirstCell(tree, String(first));
  if (rows.length !== 1) throw new Error(`expected one row ${first}, found ${rows.length}`);
  return rows[0];
}

/** The Select of `row` whose options are the game results (not a player list). */
export function resultSelect(row: unknown): Element {
  const found = selectsIn(row).filter((s) => findAll(s, (el) => el.props.value === "WHITE_WIN").length > 0);
  if (found.length !== 1) throw new Error(`expected one result select, found ${found.length}`);
  return found[0];
}

/** The Selects of `row` that offer players (the board-order swaps). */
export function playerSelects(row: unknown): Element[] {
  return selectsIn(row).filter((s) => findAll(s, (el) => el.props.value === "WHITE_WIN").length === 0);
}

/** Elements carrying an `onValueChange` (the Selects) inside `tree`. */
export function selectsIn(tree: unknown): Element[] {
  return findAll(tree, (el) => typeof el.props.onValueChange === "function");
}

/** The props of the one element of component `type` (an open dialog's inputs, a child's data). */
export function propsOf(tree: ReactNode, type: unknown): Record<string, unknown> {
  return findOne(tree, (el) => el.type === type, typeof type === "function" ? type.name : String(type)).props;
}

/** Text of the whole tree (dialog content included), whitespace removed. */
export const treeText = (tree: ReactNode) => compactText(tree);

/** The `onClick` of a toast's action (`toast.error(msg, { action })`). */
export function toastAction(call: unknown[] | undefined): { label: string; onClick: () => unknown } | undefined {
  return (call?.[1] as { action?: { label: string; onClick: () => unknown } } | undefined)?.action;
}

export { isElement, textOf };
