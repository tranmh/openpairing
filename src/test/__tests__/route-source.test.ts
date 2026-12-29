import { describe, it, expect } from "vitest";
import { exportedHandlers, handlerSource, hasHandler, requireHandlerSource } from "../route-source";

const functionForm = `
import { x } from "y";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const a = requireTournamentReadAccess(id);
}

async function helper() {}

export async function PATCH(request: Request) {
  requireConfigPermission(p);
}
`;

const wrapperForm = `
import { route } from "@/lib/api/route";

export const GET = route<Params>("GET /api/x", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentReadAccess(id));
});

export const PATCH = route<Params>("PATCH /api/x", { ns: "common" }, async (request, { id }) => {
  pass(await requireConfigPermission(p));
});
`;

const mixed = `
export const GET = route("GET /api/x", { ns: "apiError" }, async () => {
  one();
});
export async function DELETE() {
  two();
}
`;

describe("route-source", () => {
  it("lists exported handlers in both forms", () => {
    expect(exportedHandlers(functionForm)).toEqual(["GET", "PATCH"]);
    expect(exportedHandlers(wrapperForm)).toEqual(["GET", "PATCH"]);
    expect(exportedHandlers(mixed)).toEqual(["GET", "DELETE"]);
    expect(hasHandler(functionForm, "DELETE")).toBe(false);
  });

  it("slices a function-form handler up to the next handler", () => {
    const get = handlerSource(functionForm, "GET")!;
    expect(get).toContain("requireTournamentReadAccess");
    expect(get).toContain("async function helper");
    expect(get).not.toContain("requireConfigPermission");
    expect(handlerSource(functionForm, "PATCH")).toContain("requireConfigPermission");
  });

  it("slices a route()-form handler up to the next handler", () => {
    const get = handlerSource(wrapperForm, "GET")!;
    expect(get.startsWith("export const GET = route")).toBe(true);
    expect(get).toContain("requireTournamentReadAccess");
    expect(get).not.toContain("requireConfigPermission");
    expect(handlerSource(wrapperForm, "PATCH")).toContain("requireConfigPermission");
  });

  it("handles a file mixing both forms", () => {
    expect(handlerSource(mixed, "GET")).toContain("one()");
    expect(handlerSource(mixed, "GET")).not.toContain("two()");
    expect(handlerSource(mixed, "DELETE")).toContain("two()");
  });

  it("returns null / throws for a missing handler", () => {
    expect(handlerSource(functionForm, "PUT")).toBeNull();
    expect(() => requireHandlerSource(functionForm, "PUT", "x.ts")).toThrow(/PUT handler not found in x\.ts/);
  });
});
