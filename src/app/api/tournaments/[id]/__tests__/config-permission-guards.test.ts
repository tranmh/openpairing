import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { handlerSource, type HttpMethod } from "@/test/route-source";

/**
 * These tests verify that all configuration routes enforce the permission guard
 * so OPERATIONS collaborators cannot modify tournament configuration.
 */

// The tournament PUT (requireConfigPermission) and DELETE
// (requireOwnerPermission) are driven through their handlers instead:
// route-characterization/tournament-put-actions ("an OPERATIONS collaborator:
// 403 requiresFullAccess before any write") and tournament-get-delete (a FULL
// or OPERATIONS collaborator: 403, nothing written).
const configRoutes = [
  {
    name: "tiebreaks PUT",
    path: join(__dirname, "..", "tiebreaks", "route.ts"),
    methods: ["PUT"],
    guard: "requireConfigPermission",
  },
  {
    name: "categories PUT",
    path: join(__dirname, "..", "categories", "route.ts"),
    methods: ["PUT"],
    guard: "requireConfigPermission",
  },
  {
    name: "prizes PUT",
    path: join(__dirname, "..", "prizes", "route.ts"),
    methods: ["PUT"],
    guard: "requireConfigPermission",
  },
  {
    name: "report-layouts POST",
    path: join(__dirname, "..", "report-layouts", "route.ts"),
    methods: ["POST"],
    guard: "requireConfigPermission",
  },
  {
    name: "report-layouts/[layoutId] PATCH",
    path: join(__dirname, "..", "report-layouts", "[layoutId]", "route.ts"),
    methods: ["PATCH"],
    guard: "requireConfigPermission",
  },
  {
    name: "report-layouts/[layoutId] DELETE",
    path: join(__dirname, "..", "report-layouts", "[layoutId]", "route.ts"),
    methods: ["DELETE"],
    guard: "requireConfigPermission",
  },
  {
    name: "schedule PUT",
    path: join(__dirname, "..", "schedule", "route.ts"),
    methods: ["PUT"],
    guard: "requireConfigPermission",
  },
  {
    name: "forbidden-pairs PUT",
    path: join(__dirname, "..", "forbidden-pairs", "route.ts"),
    methods: ["PUT"],
    guard: "requireConfigPermission",
  },
  {
    name: "invite-token POST",
    path: join(__dirname, "..", "invite-token", "route.ts"),
    methods: ["POST"],
    guard: "requireConfigPermission",
  },
  {
    name: "invite-token DELETE",
    path: join(__dirname, "..", "invite-token", "route.ts"),
    methods: ["DELETE"],
    guard: "requireConfigPermission",
  },
  {
    name: "copy POST",
    path: join(__dirname, "..", "copy", "route.ts"),
    methods: ["POST"],
    guard: "requireConfigPermission",
  },
  {
    name: "split POST",
    path: join(__dirname, "..", "split", "route.ts"),
    methods: ["POST"],
    guard: "requireConfigPermission",
  },
  {
    name: "restore POST",
    path: join(__dirname, "..", "restore", "route.ts"),
    methods: ["POST"],
    guard: "requireConfigPermission",
  },
  {
    name: "reset POST",
    path: join(__dirname, "..", "reset", "route.ts"),
    methods: ["POST"],
    guard: "requireOwnerPermission",
  },
];

describe("configuration route permission guards", () => {
  for (const route of configRoutes) {
    it(`${route.name} imports and uses ${route.guard}`, () => {
      const source = readFileSync(route.path, "utf-8");

      // Verify the file imports the guard
      expect(source).toContain(route.guard);

      // Verify each guarded method calls the guard
      for (const method of route.methods) {
        const handler = handlerSource(source, method as HttpMethod);
        expect(handler, `${method} handler not found in ${route.name}`).not.toBeNull();
        expect(handler!).toContain(route.guard);
      }
    });
  }
});

/**
 * Verify that operations routes do NOT have config permission guards.
 * These should be accessible to OPERATIONS collaborators.
 */
const operationsRoutes = [
  { name: "rounds POST", path: join(__dirname, "..", "rounds", "route.ts") },
  { name: "players POST", path: join(__dirname, "..", "players", "route.ts") },
  { name: "registrations GET", path: join(__dirname, "..", "registrations", "route.ts") },
  { name: "standings GET", path: join(__dirname, "..", "standings", "route.ts") },
];

describe("operations routes do NOT have config permission guards", () => {
  for (const route of operationsRoutes) {
    it(`${route.name} does not use requireConfigPermission`, () => {
      const source = readFileSync(route.path, "utf-8");
      expect(source).not.toContain("requireConfigPermission");
    });

    it(`${route.name} does not use requireOwnerPermission`, () => {
      const source = readFileSync(route.path, "utf-8");
      expect(source).not.toContain("requireOwnerPermission");
    });
  }
});
