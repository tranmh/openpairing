/**
 * Walk a React element tree (what a component or a server page returned) in
 * a unit test: find elements, read their text. The one walker behind
 * `@/test/component-harness` and `@/test/server-page`
 * (docs/plans/entropy-refactoring-round-2.md, Issue 1).
 *
 * The tree is NOT rendered: child components are not called, so an element of
 * a child component carries the props its parent handed it (handlers
 * included). Elements are searched in `children` and in every other prop that
 * holds an element or an array (`render={<Button />}`,
 * `actions={[<a key="x" />]}`), depth first.
 *
 * This module must not import "react" at runtime: `component-harness.ts`
 * re-exports it and is itself imported from inside `vi.mock("react", …)`.
 */
import type { ReactElement, ReactNode } from "react";

export type Element = ReactElement<Record<string, unknown>>;
export type ElementPredicate = (el: Element) => boolean;

const ELEMENT_TYPES = new Set<unknown>([
  Symbol.for("react.transitional.element"), // React 19
  Symbol.for("react.element"), // React ≤ 18
]);

/** True for a React element (what JSX / `createElement` returns). */
export function isElement(node: unknown): node is Element {
  return (
    typeof node === "object" &&
    node !== null &&
    ELEMENT_TYPES.has((node as { $$typeof?: unknown }).$$typeof) &&
    typeof (node as { props?: unknown }).props === "object"
  );
}

/** Every element in `tree` matching `predicate`, depth first (document order). */
export function findAll(tree: unknown, predicate: ElementPredicate): Element[] {
  const out: Element[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!isElement(node)) return;
    if (predicate(node)) out.push(node);
    for (const value of Object.values(node.props)) visit(value);
  };
  visit(tree);
  return out;
}

/** The one element matching `predicate`; throws on none or several. */
export function findOne(tree: unknown, predicate: ElementPredicate, what = "element"): Element {
  const found = findAll(tree, predicate);
  if (found.length !== 1) throw new Error(`expected exactly one ${what}, found ${found.length}`);
  return found[0];
}

/** Predicate: an element of this component / tag type. */
export const byType =
  (type: unknown): ElementPredicate =>
  (el) =>
    el.type === type;

/** Predicate: an element with this `data-testid`. */
export const byTestId =
  (id: string): ElementPredicate =>
  (el) =>
    el.props["data-testid"] === id;

export interface TextOptions {
  /** Joins the text pieces (default: one space). */
  separator?: string;
}

/**
 * The text of a tree: the strings and numbers held in `children` (at any
 * depth, also below elements passed in other props), joined by `separator`.
 * Attributes (`title`, `aria-label`, `className`, …) are not text.
 */
export function textOf(tree: ReactNode | unknown, { separator = " " }: TextOptions = {}): string {
  const parts: string[] = [];
  const visit = (node: unknown, isChild: boolean): void => {
    if (typeof node === "string" || typeof node === "number") {
      if (isChild) parts.push(String(node));
    } else if (Array.isArray(node)) {
      node.forEach((child) => visit(child, isChild));
    } else if (isElement(node)) {
      for (const [key, value] of Object.entries(node.props)) visit(value, key === "children");
    }
  };
  visit(tree, true);
  return parts.join(separator);
}
