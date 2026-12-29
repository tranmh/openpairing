/**
 * Finding 53 (docs/plans/offline-single-binary.md): every mutating route of
 * the platform is classified for a checked-out tournament. The routes under
 * `/api/tournaments/{id}` and `/api/public/tournaments/{slugOrId}` are proven
 * by behaviour (`checkout-routes.integration.test.ts`); every other one must
 * be in `OTHER_ROUTE_RULES` with its reason. The enumeration is the MCP
 * catalogue (`API_CATALOG` + `EXCLUDED_ROUTES`), which its completeness test
 * pins to the route files on disk — no source text is read here.
 */
import { describe, expect, test } from "vitest";
import { API_CATALOG, EXCLUDED_ROUTES } from "@/lib/mcp/api-catalog";
import { isMutatingMethod } from "@/lib/api-token/scope";
import { ARBITER_PREFIX, OTHER_ROUTE_RULES, PORTAL_PREFIX } from "../checkout-routes";

const inTournamentScope = (path: string) =>
  path === "/api/tournaments/{id}" || path.startsWith(ARBITER_PREFIX) || path.startsWith(PORTAL_PREFIX);

function otherMutatingRoutes(): string[] {
  const out = new Set<string>();
  for (const e of API_CATALOG) if (isMutatingMethod(e.method) && !inTournamentScope(e.path)) out.add(`${e.method} ${e.path}`);
  for (const e of EXCLUDED_ROUTES) {
    if (inTournamentScope(e.path)) continue;
    if (!e.method) out.add(`* ${e.path}`);
    else if (isMutatingMethod(e.method)) out.add(`${e.method} ${e.path}`);
  }
  return [...out].sort();
}

describe("OTHER_ROUTE_RULES", () => {
  test("classifies every mutating route outside the tournament paths", () => {
    const routes = otherMutatingRoutes();
    expect(routes.length).toBeGreaterThan(40);
    expect(routes.filter((r) => !OTHER_ROUTE_RULES[r]), "classify the route in OTHER_ROUTE_RULES").toEqual([]);
  });

  test("has no stale entry", () => {
    const routes = new Set(otherMutatingRoutes());
    expect(Object.keys(OTHER_ROUTE_RULES).filter((k) => !routes.has(k))).toEqual([]);
  });

  test("every rule says why", () => {
    for (const [k, r] of Object.entries(OTHER_ROUTE_RULES)) expect(r.why.length, k).toBeGreaterThan(15);
  });

  test("the event delete and the external re-sync are blocked; the holder's account changes are decided", () => {
    expect(OTHER_ROUTE_RULES["DELETE /api/events/{id}"].kind).toBe("blocked");
    expect(OTHER_ROUTE_RULES["POST /api/admin/ingest-feeds/{id}/sync"].kind).toBe("blocked");
    expect(OTHER_ROUTE_RULES["DELETE /api/admin/users/{id}"].kind).toBe("allowed");
    expect(OTHER_ROUTE_RULES["PATCH /api/admin/users/{id}"].kind).toBe("allowed");
  });
});
