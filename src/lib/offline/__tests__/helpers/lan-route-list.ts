/**
 * Every route of the app for the LAN ratchet (finding 88): API routes and their
 * methods from the MCP catalogue (`API_CATALOG` + `EXCLUDED_ROUTES`, pinned to
 * the `route.ts` files by its completeness test — the enumeration of the
 * checkout-lock table), and every `page.tsx` / `route.tsx` / non-API
 * `route.ts` from the directory tree (names only, no source read). Shared by
 * `lan-routes.test.ts` and the binary's LAN pass (`e2e/tests/binary/lan-sweep.spec.ts`).
 */
import { API_CATALOG, EXCLUDED_ROUTES } from "../../../mcp/api-catalog";
import { APP_DIR, appFiles } from "./app-tree";

export { APP_DIR };

export interface AppRoute {
  path: string;
  /** The methods it answers (pages: GET, and POST — a Server Action posts to a page URL). */
  methods: string[];
  kind: "api" | "page" | "other";
}

export function allAppRoutes(appDir = APP_DIR): AppRoute[] {
  const byPath = new Map<string, Set<string>>();
  for (const e of [...API_CATALOG, ...EXCLUDED_ROUTES]) {
    const set = byPath.get(e.path) ?? new Set<string>();
    set.add(e.method ?? "GET");
    byPath.set(e.path, set);
  }
  const out: AppRoute[] = [...byPath].map(([p, m]) => ({ path: p, methods: [...m], kind: "api" as const }));
  for (const f of appFiles(appDir)) {
    if (f.kind === "api") continue; // in the catalogue (its completeness test pins it to the files)
    out.push({ path: f.path, methods: f.kind === "page" ? ["GET", "POST"] : ["GET"], kind: f.kind });
  }
  return out;
}
