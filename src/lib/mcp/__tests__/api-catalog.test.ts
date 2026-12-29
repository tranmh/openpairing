import { isDestructiveApiRoute } from "@/lib/api-token/scope";
import {
  API_CATALOG,
  EXCLUDED_ROUTES,
  findExcludedRoute,
  findRoute,
  isWellFormedTemplate,
  listCatalog,
  matchTemplate,
  resolveApiRoute,
  samplePathFor,
  summarizeBody,
} from "../api-catalog";
import { ALL_TOOLS } from "../registry";

describe("findRoute", () => {
  it("matches templates with dynamic segments", () => {
    const e = findRoute("PATCH", "/api/tournaments/abc123/rounds/4");
    expect(e?.path).toBe("/api/tournaments/{id}/rounds/{roundNumber}");
    expect(e?.method).toBe("PATCH");
  });

  it("is case-insensitive on the method", () => {
    expect(findRoute("get", "/api/tournaments/abc")?.path).toBe("/api/tournaments/{id}");
  });

  it("matches literal segments with a .json / .pgn suffix", () => {
    expect(findRoute("GET", "/api/public/tournaments/my-open-2026/standings.json")?.path).toBe(
      "/api/public/tournaments/{slugOrId}/standings.json",
    );
    expect(findRoute("GET", "/api/public/tournaments/x/games.pgn")?.response).toBe("text");
    expect(findRoute("GET", "/api/public/tournaments/x/players/p1/player.json")?.path).toBe(
      "/api/public/tournaments/{slugOrId}/players/{playerId}/player.json",
    );
  });

  it("prefers a static segment over a dynamic one (App Router precedence)", () => {
    expect(findRoute("GET", "/api/public/clubs/export.json")?.path).toBe("/api/public/clubs/export.json");
    expect(findRoute("GET", "/api/public/clubs/sc-musterstadt")?.path).toBe("/api/public/clubs/{slugOrId}");
    expect(findRoute("GET", "/api/me/aliases/suggest")?.path).toBe("/api/me/aliases/suggest");
    expect(findRoute("POST", "/api/tournaments/import")?.path).toBe("/api/tournaments/import");
    expect(findRoute("POST", "/api/tournaments/t1/players/bulk")?.path).toBe("/api/tournaments/{id}/players/bulk");
  });

  it("resolves the route file first, then the method (no fallback to a dynamic sibling)", () => {
    // /api/admin/jobs/backup-purge has only POST; GET must not fall back to /api/admin/jobs/{id}.
    expect(findRoute("GET", "/api/admin/jobs/backup-purge")).toBeUndefined();
    expect(resolveApiRoute("GET", "/api/admin/jobs/backup-purge")).toEqual({
      kind: "method_not_allowed",
      path: "/api/admin/jobs/backup-purge",
      allowed: ["POST"],
    });
    expect(findRoute("GET", "/api/admin/jobs/job_1")?.path).toBe("/api/admin/jobs/{id}");
  });

  it("ignores a trailing slash, duplicate slashes and a query string", () => {
    expect(findRoute("GET", "/api/tournaments/t1/standings/")?.path).toBe("/api/tournaments/{id}/standings");
    expect(findRoute("GET", "/api/tournaments/t1/standings?round=2")?.path).toBe("/api/tournaments/{id}/standings");
  });

  it("returns undefined for unknown, partial and over-long paths", () => {
    expect(findRoute("GET", "/api/nope")).toBeUndefined();
    expect(findRoute("GET", "/api/tournaments/t1/rounds")).toBeUndefined(); // only POST exists
    expect(findRoute("GET", "/api/tournaments/t1/standings/extra")).toBeUndefined();
    expect(findRoute("GET", "/other/tournaments")).toBeUndefined();
  });

  it("refuses an encoded slash inside a segment", () => {
    expect(findRoute("GET", "/api/public/clubs/a%2Fb")).toBeUndefined();
    expect(matchTemplate("/api/public/clubs/a%2Fb")).toBeUndefined();
  });

  it("decodes params per segment", () => {
    expect(matchTemplate("/api/public/events/m%C3%BCnchen")).toEqual({
      path: "/api/public/events/{slug}",
      params: { slug: "münchen" },
    });
  });

  it("never returns excluded routes but reports them via findExcludedRoute", () => {
    expect(findRoute("POST", "/api/rating-lists/dwz-sync")).toBeUndefined();
    expect(findExcludedRoute("POST", "/api/rating-lists/dwz-sync")?.reason).toBe("duplicate");
    expect(findExcludedRoute("GET", "/api/auth/session")?.reason).toBe("auth-bootstrap");
    expect(findExcludedRoute("GET", "/api/auth/callback/credentials")?.reason).toBe("auth-bootstrap");
    expect(findExcludedRoute("POST", "/api/mcp")?.reason).toBe("self");
    expect(findExcludedRoute("GET", "/api/admin/jobs/j1/stream")?.reason).toBe("sse");
    expect(findExcludedRoute("POST", "/api/me/tokens")?.reason).toBe("auth-bootstrap");
    // ...while the other methods on the same file stay catalogued.
    expect(findRoute("GET", "/api/me/tokens")?.tier).toBe("player");
  });

  it("resolves every catalogue entry's own sample path back to itself", () => {
    for (const e of API_CATALOG) {
      expect(findRoute(e.method, samplePathFor(e.path)), `${e.method} ${e.path}`).toBe(e);
    }
  });
});

describe("destructive derivation", () => {
  it("agrees with scope.ts for every entry (template and sample path)", () => {
    for (const e of API_CATALOG) {
      expect(e.destructive, `${e.method} ${e.path}`).toBe(isDestructiveApiRoute(e.method, samplePathFor(e.path)));
      expect(e.destructive, `${e.method} ${e.path}`).toBe(isDestructiveApiRoute(e.method, e.path));
    }
  });

  it.each([
    ["DELETE", "/api/tournaments/{id}", true],
    ["POST", "/api/tournaments/{id}/reset", true],
    ["DELETE", "/api/tournaments/{id}/rounds/{roundNumber}", true],
    ["POST", "/api/tournaments/{id}/stages/from-preset", true],
    ["POST", "/api/admin/jobs/backup-purge", true],
    ["POST", "/api/admin/users/{id}/reset-password", true],
    ["POST", "/api/admin/users", true],
    ["PATCH", "/api/admin/users/{id}", true],
    ["POST", "/api/tournaments/{id}/rounds/{roundNumber}/regenerate", false],
    ["DELETE", "/api/tournaments/{id}/report-layouts/{layoutId}", false],
    ["PATCH", "/api/tournaments/{id}/rounds/{roundNumber}", false],
    ["GET", "/api/tournaments/{id}", false],
  ] as const)("%s %s → destructive=%s", (method, path, expected) => {
    const e = API_CATALOG.find((x) => x.method === method && x.path === path);
    expect(e).toBeDefined();
    expect(e!.destructive).toBe(expected);
  });

  it("only derives destructive for mutating methods", () => {
    expect(API_CATALOG.filter((e) => e.method === "GET" && e.destructive)).toEqual([]);
  });
});

describe("tiers", () => {
  it("public routes are tier public; /api/admin routes are admin or super_admin", () => {
    for (const e of API_CATALOG) {
      if (e.path.startsWith("/api/public/")) expect(e.tier, e.path).toBe("public");
      if (e.path.startsWith("/api/admin/")) expect(["admin", "super_admin"], e.path).toContain(e.tier);
    }
  });

  it("tournament-scoped GETs are read and mutations write", () => {
    for (const e of API_CATALOG.filter((x) => x.path.startsWith("/api/tournaments/{id}"))) {
      expect(e.tier, `${e.method} ${e.path}`).toBe(e.method === "GET" ? "read" : "write");
    }
  });

  it("super_admin-only routes match the REST guard", () => {
    const superOnly = API_CATALOG.filter((e) => e.tier === "super_admin").map((e) => `${e.method} ${e.path}`);
    expect(superOnly).toEqual(
      expect.arrayContaining(["GET /api/admin/system", "POST /api/admin/jobs/backup-purge", "GET /api/admin/ingest-feeds"]),
    );
  });
});

describe("summarizeBody", () => {
  it("returns a JSON schema for Zod bodies, 'multipart' for uploads and null otherwise", () => {
    const post = findRoute("POST", "/api/tournaments/t1/players")!;
    const schema = summarizeBody(post);
    expect(schema).toMatchObject({ type: "object" });
    expect(summarizeBody(findRoute("POST", "/api/tournaments/trf-import")!)).toBe("multipart");
    expect(summarizeBody(findRoute("GET", "/api/tournaments/t1")!)).toBeNull();
    expect(summarizeBody(findRoute("POST", "/api/tournaments/t1/copy")!)).toMatchObject({ type: "object" });
    expect(summarizeBody(findRoute("POST", "/api/tournaments/t1/split")!)).toBeNull();
  });

  it("returns null instead of throwing for an unconvertible schema", () => {
    const bad = { body: { _zod: { def: { type: "nonsense" } } } as never };
    expect(() => summarizeBody(bad)).not.toThrow();
    expect(summarizeBody(bad)).toBeNull();
  });
});

describe("listCatalog", () => {
  it("returns every entry without filters, without schemas", () => {
    const all = listCatalog();
    expect(all).toHaveLength(API_CATALOG.length);
    expect(all.every((i) => i.schema === undefined)).toBe(true);
  });

  it("filters by group, method and search (path, description, curated name)", () => {
    const rounds = listCatalog({ group: "rounds" });
    expect(rounds.length).toBeGreaterThan(5);
    expect(rounds.every((i) => i.group === "rounds")).toBe(true);

    const deletes = listCatalog({ method: "delete" });
    expect(deletes.length).toBeGreaterThan(5);
    expect(deletes.every((i) => i.method === "DELETE")).toBe(true);

    expect(listCatalog({ search: "swap-colors" }).map((i) => i.path)).toEqual([
      "/api/tournaments/{id}/rounds/{roundNumber}/pairings/swap-colors",
    ]);
    expect(listCatalog({ search: "RESOLVE_TIED_MATCH" }).map((i) => i.path)).toEqual([
      "/api/tournaments/{id}/rounds/{roundNumber}/resolve-tied-match",
    ]);
    expect(listCatalog({ group: "admin", method: "GET", search: "system" })).toHaveLength(1);
  });

  it("adds schemas on request", () => {
    const items = listCatalog({ group: "teams", includeSchemas: true });
    const create = items.find((i) => i.method === "POST" && i.path === "/api/tournaments/{id}/teams");
    expect(create?.schema).toMatchObject({ type: "object" });
    const list = items.find((i) => i.method === "GET" && i.path === "/api/tournaments/{id}/teams");
    expect(list?.schema).toBeNull();
  });

  it("reports hand-validated bodies as json with a hint", () => {
    const reset = listCatalog({ search: "/reset" }).find((i) => i.path === "/api/tournaments/{id}/reset");
    expect(reset).toMatchObject({ body: "json", destructive: true });
    expect(reset?.bodyHint).toContain("confirmSlug");
  });
});

describe("templates", () => {
  it("accepts App Router style templates and rejects malformed ones", () => {
    expect(isWellFormedTemplate("/api/tournaments/{id}")).toBe(true);
    expect(isWellFormedTemplate("/api/auth/{...nextauth}")).toBe(true);
    expect(isWellFormedTemplate("/api/public/tournaments/{slugOrId}/standings.json")).toBe(true);
    expect(isWellFormedTemplate("/api/tournaments/:id")).toBe(false);
    expect(isWellFormedTemplate("/api/tournaments/{id}/")).toBe(false);
    expect(isWellFormedTemplate("/api/{...a}/b")).toBe(false);
    expect(isWellFormedTemplate("/api/tournaments/{i d}")).toBe(false);
    expect(isWellFormedTemplate("tournaments")).toBe(false);
  });

  it("exclusions never shadow a catalogue entry", () => {
    for (const x of EXCLUDED_ROUTES) {
      const shadowed = API_CATALOG.filter((e) => e.path === x.path && (!x.method || x.method === e.method));
      expect(shadowed, `${x.method ?? "*"} ${x.path}`).toEqual([]);
    }
  });
});

describe("catalogue ↔ registry cross-reference (registered tools only)", () => {
  // The full "every curated[] name exists" check lands once every B3 module
  // is registered; until then, validate the tools that already exist.
  const registered = new Map(ALL_TOOLS.map((t) => [t.name, t]));

  it("every registered tool's rest[] resolves to a catalogue entry that lists the tool as curated", () => {
    const problems: string[] = [];
    for (const t of ALL_TOOLS) {
      for (const r of t.rest) {
        const e = findRoute(r.method, r.path);
        if (!e) problems.push(`${t.name}: ${r.method} ${r.path} is not in the catalogue`);
        else if (!e.curated?.includes(t.name)) problems.push(`${t.name}: ${e.method} ${e.path} does not list it as curated`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("every curated name that is registered wraps that route", () => {
    const problems: string[] = [];
    for (const e of API_CATALOG) {
      for (const name of e.curated ?? []) {
        const t = registered.get(name);
        if (!t) continue;
        if (!t.rest.some((r) => findRoute(r.method, r.path) === e)) {
          problems.push(`${name}: curated on ${e.method} ${e.path} but its rest[] does not include it`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
