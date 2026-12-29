/**
 * A tiny host for driving ONE client component without a DOM
 * (docs/plans/entropy-refactoring-round-2.md, Issue 1). Its own tests:
 * src/test/__tests__/component-harness.test.tsx. For real clicks — open
 * popups, focus, keys, a child's state across renders — use the DOM
 * harness src/test/dom/ instead (src/components/CLAUDE.md, "Tests").
 *
 * `mountComponent(Component, props)` renders the component with
 * `react-dom/server`, inside a host component that calls it, so each
 * `render()` is a real React render and yields both:
 *
 * - `html`: the full static markup (every child rendered for real), and
 * - `tree`: the element tree the component itself returned, with every prop —
 *   the handlers of native elements (`<form onSubmit>`, `<button onClick>`)
 *   and of child components (`onChange`, `onValueChange`, …) included.
 *
 * A test calls a handler from `tree` (like a click), awaits it, and calls
 * `render()` again to see the next state.
 *
 * WHAT IS SIMULATED — for the mounted component's own hook calls, including
 * the hooks of custom hooks it calls (they share the host, as in React):
 *
 * - `useState` / `useReducer`: state kept between renders, updater functions,
 *   lazy initializers called once, stable setters. A setter called while the
 *   component renders makes React render it again (the "adjust state while
 *   rendering" pattern), until it settles; a render that never settles throws
 *   React's "Too many re-renders".
 * - `useEffect`: recorded, NOT run, by `render()`. `runEffects()` (or the
 *   `autoRunEffects` option) runs the effects of the last render whose
 *   dependencies changed since they last ran — every cleanup first, then the
 *   effects, as React commits. `unmount()` runs every cleanup. An effect that
 *   throws makes `runEffects()` throw. State an effect sets shows on the next
 *   `render()` (there is no automatic re-render).
 * - `useRef`: one object per call site for the life of the mount (`refs`).
 * - `useMemo` / `useCallback`: cached by call order, recomputed when a
 *   dependency changes (`Object.is`) or when there are no deps.
 * - Every other hook (`useId`, `useContext`, `useSyncExternalStore`, …) is
 *   React's own, inside the real render: adding one to a component never
 *   crashes a test. `useId` is stable from render to render.
 *
 * WHAT IS NOT SIMULATED — don't over-trust a passing test here:
 *
 * - No DOM. Refs on elements stay `null`; focus, layout, events, `document`
 *   do not exist. `useLayoutEffect` / `useInsertionEffect` /
 *   `useImperativeHandle` never run.
 * - Portals: `html` lacks what dialogs / sheets / popovers render into a
 *   portal (Base UI), so mock those to render inline when the markup matters.
 *   `tree` still holds their children as elements.
 * - Child components render for real once per `render()`, but their state,
 *   effects and memos are NOT kept between renders (react-dom/server). Mount
 *   the child itself to drive it, or `expandTree(tree, …)` to reach the
 *   controls a child renders (see there). The same holds for hooks of libraries that
 *   import React themselves (react-hook-form, TanStack Table): each render
 *   starts them afresh.
 * - Transitions, Suspense, `use()`, deferred values, batching and bail-outs
 *   are React's server behaviour, not the browser's.
 * - A setter called after `unmount()` still updates the slot and is logged in
 *   `setterCalls` (React would ignore it): a test can see that it happened.
 *
 * Usage — `vi.mock` is hoisted above imports, so the factory imports this
 * module itself:
 *
 *   vi.mock("react", async (importOriginal) =>
 *     (await import("@/test/component-harness")).harnessReact(await importOriginal()),
 *   );
 *
 * This module must not import "react" (the mock above would import itself).
 */
import { renderToStaticMarkup } from "react-dom/server";
import type { DependencyList, EffectCallback, ReactNode } from "react";

type ReactModule = typeof import("react");

export interface SetterCall {
  /** The state slot: its position among the component's own `useState` / `useReducer` calls. */
  slot: number;
  value: unknown;
}

interface PendingEffect {
  index: number;
  effect: EffectCallback;
  deps: DependencyList | undefined;
}

interface Host {
  states: unknown[];
  setters: Array<(next: unknown) => void>;
  refs: Array<{ current: unknown }>;
  memos: Array<{ deps: DependencyList | undefined; value: unknown }>;
  /** The effects that ran: their deps and cleanup, by call order. */
  ran: Array<{ deps: DependencyList | undefined; cleanup?: () => void } | undefined>;
  pending: PendingEffect[];
  stateIndex: number;
  refIndex: number;
  memoIndex: number;
  effectIndex: number;
  setterCalls: SetterCall[];
  /** True while the component's own body runs. */
  rendering: boolean;
  /** Makes react-dom/server render the host again (a render-phase update). */
  rerender: (() => void) | null;
  unmounted: boolean;
}

let actualReact: ReactModule | null = null;
let active: Host | null = null;

function depsChanged(prev: DependencyList | undefined, next: DependencyList | undefined): boolean {
  if (!prev || !next || prev.length !== next.length) return true;
  return next.some((dep, i) => !Object.is(dep, prev[i]));
}

function stateSlot<S>(host: Host, init: () => S, reduce: (prev: S, action: unknown) => S) {
  const slot = host.stateIndex++;
  if (slot >= host.states.length) {
    host.states.push(init());
    host.setters.push((action: unknown) => {
      const value = reduce(host.states[slot] as S, action);
      host.states[slot] = value;
      host.setterCalls.push({ slot, value });
      if (host.rendering) host.rerender?.();
    });
  }
  return [host.states[slot] as S, host.setters[slot]] as const;
}

function memoSlot<T>(host: Host, factory: () => T, deps: DependencyList | undefined): T {
  const index = host.memoIndex++;
  const cached = host.memos[index];
  if (cached && deps && !depsChanged(cached.deps, deps)) return cached.value as T;
  const value = factory();
  host.memos[index] = { deps, value };
  return value;
}

/** The `react` mock: the hooks of a mounted component are answered by its host. */
export function harnessReact(actual: ReactModule): ReactModule {
  actualReact = actual;

  function useState<S>(initial: S | (() => S)) {
    const host = active;
    if (!host) return actual.useState(initial);
    return stateSlot<S>(
      host,
      () => (typeof initial === "function" ? (initial as () => S)() : initial),
      (prev, next) => (typeof next === "function" ? (next as (p: S) => S)(prev) : (next as S)),
    );
  }

  function useReducer(reducer: (state: unknown, action: unknown) => unknown, initialArg: unknown, init?: (arg: unknown) => unknown) {
    const host = active;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (!host) return (actual.useReducer as any)(reducer, initialArg, init);
    return stateSlot(host, () => (init ? init(initialArg) : initialArg), reducer);
  }

  function useEffect(effect: EffectCallback, deps?: DependencyList) {
    const host = active;
    if (!host) return actual.useEffect(effect, deps);
    const index = host.effectIndex++;
    const ran = host.ran[index];
    if (!ran || depsChanged(ran.deps, deps)) host.pending.push({ index, effect, deps });
  }

  function useRef<T>(initial: T) {
    const host = active;
    if (!host) return actual.useRef(initial);
    const index = host.refIndex++;
    if (index >= host.refs.length) host.refs.push({ current: initial });
    return host.refs[index] as { current: T };
  }

  function useMemo<T>(factory: () => T, deps: DependencyList | undefined): T {
    const host = active;
    if (!host) return actual.useMemo(factory, deps as DependencyList);
    return memoSlot(host, factory, deps);
  }

  function useCallback<T>(callback: T, deps: DependencyList): T {
    const host = active;
    if (!host) return actual.useCallback(callback as never, deps) as T;
    return memoSlot(host, () => callback, deps);
  }

  return { ...actual, useState, useReducer, useEffect, useRef, useMemo, useCallback } as unknown as ReactModule;
}

/**
 * True while the mounted component's own function body runs (not while its
 * children render) — for mocks that must tell its hooks from theirs.
 */
export function insideMountedComponent(): boolean {
  return active !== null;
}

export interface MountOptions {
  /** Run the effects after every `render()` (default: only on `runEffects()`). */
  autoRunEffects?: boolean;
}

export interface Mounted<P = unknown> {
  /**
   * Render with the current state (and `props`, when given: they replace the
   * previous ones, like a parent re-rendering with new props). Returns the
   * full markup and the component's own element tree.
   */
  render(props?: P): { html: string; tree: ReactNode };
  /** Run the last render's effects whose deps changed (cleanups first). Throws what an effect throws. */
  runEffects(): void;
  /** Run every effect cleanup; `render()` throws afterwards. */
  unmount(): void;
  /** The component's state values (`useState` / `useReducer`), in call order. Live. */
  readonly slots: unknown[];
  /** The component's `useRef` objects, in call order. Live. */
  readonly refs: Array<{ current: unknown }>;
  /** Every setter call since mounting, in order. */
  readonly setterCalls: SetterCall[];
}

/** Mount `Component` with `props`; state starts at the hooks' initial values. */
export function mountComponent<P extends object>(
  Component: (props: P) => ReactNode,
  props: P,
  options: MountOptions = {},
): Mounted<P> {
  const host: Host = {
    states: [],
    setters: [],
    refs: [],
    memos: [],
    ran: [],
    pending: [],
    stateIndex: 0,
    refIndex: 0,
    memoIndex: 0,
    effectIndex: 0,
    setterCalls: [],
    rendering: false,
    rerender: null,
    unmounted: false,
  };
  let currentProps = props;

  function runEffects() {
    const pending = host.pending;
    host.pending = [];
    for (const { index } of pending) {
      const cleanup = host.ran[index]?.cleanup;
      host.ran[index] = undefined;
      cleanup?.();
    }
    for (const { index, effect, deps } of pending) {
      const cleanup = effect();
      host.ran[index] = { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined };
    }
  }

  return {
    slots: host.states,
    refs: host.refs,
    setterCalls: host.setterCalls,
    runEffects,
    unmount() {
      host.unmounted = true;
      host.pending = [];
      for (const ran of host.ran) ran?.cleanup?.();
      host.ran = [];
    },
    render(nextProps?: P) {
      const react = actualReact;
      if (!react) {
        throw new Error('mountComponent needs vi.mock("react", … harnessReact(…)) in the test file');
      }
      if (host.unmounted) throw new Error("render() of an unmounted component: mount it again");
      if (nextProps !== undefined) currentProps = nextProps;
      let tree: ReactNode = null;
      function Host() {
        // React's own state, only to re-render the host on a render-phase update.
        const [, bump] = react!.useState(0);
        host.rerender = () => bump((n) => n + 1);
        host.stateIndex = host.refIndex = host.memoIndex = host.effectIndex = 0;
        host.pending = [];
        const outer = active;
        active = host;
        host.rendering = true;
        try {
          tree = Component(currentProps);
        } finally {
          host.rendering = false;
          active = outer;
        }
        return tree;
      }
      const html = renderToStaticMarkup(react.createElement(Host));
      if (options.autoRunEffects) runEffects();
      return { html, tree };
    },
  };
}

export interface ExpandOptions {
  /**
   * Function components kept as they are, unrendered: the shadcn/ui wrappers
   * and library components (Base UI, next/link, dnd-kit) whose props are what
   * a test drives (`<Select onValueChange>`, `<AlertDialogAction onClick>`).
   */
  isLeaf: (type: (...args: never[]) => unknown) => boolean;
  /** Nesting guard (default 30). */
  maxDepth?: number;
}

function holdsElement(value: unknown): boolean {
  return isElementNode(value) || (Array.isArray(value) && value.some(holdsElement));
}

function isElementNode(node: unknown): node is { type: unknown; props: Record<string, unknown> } {
  return (
    typeof node === "object" &&
    node !== null &&
    typeof (node as { props?: unknown }).props === "object" &&
    (node as { $$typeof?: unknown }).$$typeof !== undefined
  );
}

function isClassComponent(type: unknown): boolean {
  return typeof type === "function" && Boolean((type as { prototype?: { isReactComponent?: unknown } }).prototype?.isReactComponent);
}

/**
 * The tree a user's controls live in, whichever child component renders
 * them: every element of a function component that is not a leaf is replaced
 * by a copy whose `children` is what that component rendered (mounted on its
 * own with `mountComponent`, its own state starting fresh, effects not run),
 * expanded again. The copy keeps the component's type and its non-element
 * props (handlers, data), so `byType(Child)` still finds it; element-valued
 * props are dropped (what the child rendered of them is in `children`).
 *
 * This lets a test find a button by its test id or label and call its handler
 * the same way whether the button sits in the mounted component or in a child
 * it was split into. A child's own state does not survive the next render
 * (as with any child here): drive a stateful child's flow through its props,
 * or mount the child itself. Context a parent provides is not seen by an
 * expanded child (it renders as a root).
 */
export function expandTree(tree: ReactNode, options: ExpandOptions): ReactNode {
  const maxDepth = options.maxDepth ?? 30;
  const visit = (node: unknown, depth: number): unknown => {
    if (Array.isArray(node)) return node.map((child) => visit(child, depth));
    if (!isElementNode(node)) return node;
    const { type } = node;
    if (typeof type === "function" && !isClassComponent(type) && !options.isLeaf(type as never)) {
      const name = (type as { displayName?: string; name?: string }).displayName ?? type.name ?? "anonymous";
      if (depth >= maxDepth) throw new Error(`expandTree: nested deeper than ${maxDepth} at <${name}>`);
      let output: ReactNode;
      try {
        output = mountComponent(type as (props: object) => ReactNode, node.props).render().tree;
      } catch (error) {
        throw new Error(
          `expandTree: <${name}> failed to render on its own (mark it a leaf?): ${(error as Error).message}`,
          { cause: error },
        );
      }
      const kept: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(node.props)) {
        if (key !== "children" && !holdsElement(value)) kept[key] = value;
      }
      kept.children = visit(output, depth + 1);
      return { ...node, props: kept };
    }
    let changed = false;
    const props: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node.props)) {
      const next = holdsElement(value) ? visit(value, depth) : value;
      if (next !== value) changed = true;
      props[key] = next;
    }
    return changed ? { ...node, props } : node;
  };
  return visit(tree, 0) as ReactNode;
}

/** The element-tree walker (one implementation: `@/test/element-tree`). */
export { byTestId, byType, findAll, findOne, isElement, textOf } from "@/test/element-tree";
