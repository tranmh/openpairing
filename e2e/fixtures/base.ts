import { test as base, expect, type APIRequestContext, type Page } from "@playwright/test";
import type { TournamentDriver } from "../drivers/tournament-driver";
import type { PortalDriver } from "../drivers/portal-driver";
import { createDriver, createPortalDriver } from "../drivers/driver-factory";
import { uniqueId } from "../helpers/unique-id";
import { promoteToArbiter } from "../helpers/db-admin";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const DRIVER_TYPE = process.env.E2E_DRIVER || "api";

export interface ArbiterIdentity {
  driver: TournamentDriver;
  email: string;
  name: string;
}

type E2EFixtures = {
  driver: TournamentDriver;
  /** The first arbiter's identity (matches `driver`). Useful when a spec
   *  needs to remember the email/name without piping it through state. */
  arbiter: ArbiterIdentity;
  /** Factory that registers + logs in a fresh ARBITER user and returns the
   *  driver bound to that session. Use for collaboration tests where you
   *  need a second (or third) arbiter alongside `driver`. */
  arbiterFactory: () => Promise<ArbiterIdentity>;
  /** Single portal driver instance. For multi-player tests, use portalDriverFactory. */
  portalDriver: PortalDriver;
  /** Creates a fresh portal driver per call — use for tests needing multiple player identities. */
  portalDriverFactory: () => PortalDriver;
};

async function makeArbiter(
  request: APIRequestContext,
  page: Page,
): Promise<ArbiterIdentity> {
  const unique = uniqueId();
  const driver = createDriver(
    request,
    BASE_URL,
    DRIVER_TYPE === "ui" ? page : undefined,
  );
  const email = `${unique}@test.local`;
  const name = `User ${unique}`;
  await driver.registerUser(name, email, "Test123!");
  await promoteToArbiter(email);
  await driver.login(email, "Test123!");
  return { driver, email, name };
}

export const test = base.extend<E2EFixtures>({
  arbiter: async ({ request, page }, use) => {
    const id = await makeArbiter(request, page);
    await use(id);
  },
  // `driver` is the same identity as `arbiter` — the depender keeps the
  // existing single-driver shape used by hundreds of specs while specs that
  // also need the email/name can pull `arbiter`.
  driver: async ({ arbiter }, use) => {
    await use(arbiter.driver);
  },
  arbiterFactory: async ({ playwright }, use) => {
    // Each second/third arbiter needs its OWN APIRequestContext so the
    // session cookies live independently from the primary `driver`. We
    // can't reuse a single `request` context — the existing api driver
    // merges Set-Cookie into a per-instance string, so a fresh
    // APIRequestContext is the cleanest isolation boundary.
    //
    // In UI mode the primary `driver` drives the BROWSER page, but the
    // factory's purpose is to mint *additional* arbiters whose sessions
    // must stay independent of the browser page (e.g., a collaborator
    // alongside the page-driven owner). Always use the API driver here —
    // sharing the single Playwright `page` would clobber the browser's
    // cookie jar every time the factory is invoked.
    const { ApiDriver } = await import("../drivers/api-driver");
    const contexts: APIRequestContext[] = [];
    await use(async () => {
      const ctx = await playwright.request.newContext({
        baseURL: BASE_URL,
        extraHTTPHeaders: { Accept: "application/json" },
      });
      contexts.push(ctx);
      const unique = uniqueId();
      const driver = new ApiDriver(ctx, BASE_URL);
      const email = `${unique}@test.local`;
      const name = `User ${unique}`;
      await driver.registerUser(name, email, "Test123!");
      await promoteToArbiter(email);
      await driver.login(email, "Test123!");
      return { driver, email, name };
    });
    for (const ctx of contexts) await ctx.dispose();
  },
  portalDriverFactory: async ({ request, page }, use) => {
    await use(() =>
      createPortalDriver(
        request,
        BASE_URL,
        DRIVER_TYPE === "ui" ? page : undefined,
      ),
    );
  },
  portalDriver: async ({ portalDriverFactory }, use) => {
    await use(portalDriverFactory());
  },
});

export { expect };
