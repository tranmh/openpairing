/**
 * Drive a Next.js server component (a `page.tsx` / `layout.tsx` default
 * export) in a unit test, instead of scanning its source
 * (docs/plans/entropy-refactoring-round-2.md, Issue 1).
 *
 * The page function is called directly with `params`; its `redirect()` /
 * `notFound()` throw (as they do in Next), and `runPage` turns those throws
 * into an outcome. A rendered page is the element tree the function returns —
 * child components are NOT rendered, so `findElements` can read the props a
 * page passes to them.
 *
 *   vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
 *   vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
 *
 * `createDbStub()` answers every `db.<model>.<method>` with a `vi.fn`
 * (`findMany` / `groupBy` → `[]`, `count` → `0`, anything else → `null`);
 * set the rows a test needs with `vi.mocked(db.tournament.findUnique)`.
 * `vi.resetAllMocks()` restores those defaults.
 */
import type { ReactElement } from "react";
import { byType, findAll } from "@/test/element-tree";
import { vi, type Mock } from "vitest";
import type { DashboardAccess } from "@/lib/tournament-access";

const REDIRECT = "NEXT_REDIRECT ";
const NOT_FOUND = "NEXT_NOT_FOUND";

/** Body for `vi.mock("next/navigation", …)`: `redirect` / `notFound` throw like Next's. */
export function nextNavigationMock() {
  return {
    redirect: vi.fn((url: string) => {
      throw new Error(`${REDIRECT}${url}`);
    }),
    permanentRedirect: vi.fn((url: string) => {
      throw new Error(`${REDIRECT}${url}`);
    }),
    notFound: vi.fn(() => {
      throw new Error(NOT_FOUND);
    }),
    useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, prefetch() {} }),
    usePathname: () => "/",
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({}),
  };
}

export type PageOutcome =
  | { redirect: string }
  | { notFound: true }
  | { rendered: unknown };

/** Run a page / layout and report whether it redirected, 404ed or rendered. */
export async function runPage(render: () => unknown): Promise<PageOutcome> {
  try {
    return { rendered: await render() };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith(REDIRECT)) {
      return { redirect: error.message.slice(REDIRECT.length) };
    }
    if (error instanceof Error && error.message === NOT_FOUND) return { notFound: true };
    throw error;
  }
}

/** The tree a page rendered; fails the test when it redirected or 404ed. */
export function rendered(outcome: PageOutcome): unknown {
  if (!("rendered" in outcome)) {
    throw new Error(`expected the page to render, got ${JSON.stringify(outcome)}`);
  }
  return outcome.rendered;
}

/**
 * Every element of `type` in a returned element tree (children and element-
 * valued props, depth first). Child components are not called. The walker is
 * `@/test/element-tree`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function findElements<P = any>(node: unknown, type: unknown): ReactElement<P>[] {
  return findAll(node, byType(type)) as unknown as ReactElement<P>[];
}

/** The single element of `type` in the tree; fails when there is none or several. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function findElement<P = any>(node: unknown, type: unknown): ReactElement<P> {
  const all = findElements<P>(node, type);
  if (all.length !== 1) throw new Error(`expected one element, found ${all.length}`);
  return all[0];
}

/**
 * The text children of a returned element tree (strings and numbers), joined
 * by spaces. Attributes (`title`, `className`, …) are not text; elements in
 * other props (`actions={<Link …/>}`) are searched too.
 */
export { textOf } from "@/test/element-tree";

function defaultResult(method: string): unknown {
  if (method === "findMany" || method === "groupBy") return [];
  if (method === "count") return 0;
  return null;
}

/** A Prisma client stand-in: every `db.<model>.<method>` is a `vi.fn` with an empty default. */
export function createDbStub(): Record<string, Record<string, Mock>> {
  const models = new Map<string, Record<string, Mock>>();
  return new Proxy({} as Record<string, Record<string, Mock>>, {
    get(_target, model) {
      if (typeof model !== "string" || model === "then") return undefined;
      let methods = models.get(model);
      if (!methods) {
        const fns = new Map<string, Mock>();
        methods = new Proxy({} as Record<string, Mock>, {
          get(_t, method) {
            if (typeof method !== "string" || method === "then") return undefined;
            let fn = fns.get(method);
            if (!fn) {
              fn = vi.fn(async () => defaultResult(method));
              fns.set(method, fn);
            }
            return fn;
          },
        });
        models.set(model, methods);
      }
      return methods;
    },
  });
}

/** A `getTournamentAccess` result: the owner by default, patched per test. */
export function dashboardAccess(patch: Partial<DashboardAccess> = {}): DashboardAccess {
  return { access: "OWNER", readOnly: false, canAccessConfig: true, userId: "u1", ...patch };
}

/** The foreign arbiter's `getTournamentAccess` result. */
export const READ_ONLY_ACCESS: DashboardAccess = {
  access: "READ_ONLY",
  readOnly: true,
  canAccessConfig: false,
  userId: "u2",
};
