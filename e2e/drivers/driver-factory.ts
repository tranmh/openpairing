import type { APIRequestContext, Page } from "@playwright/test";
import type { TournamentDriver } from "./tournament-driver";
import type { PortalDriver } from "./portal-driver";
import { ApiDriver } from "./api-driver";
import { ApiPortalDriver } from "./api-portal-driver";
import { UiDriver } from "./ui-driver";
import { UiPortalDriver } from "./ui-portal-driver";

/**
 * `push-firefox` / `push-chromium` (the real-delivery web push projects,
 * tests/push-real) drive the tournament through the API; their browser page
 * is the follower's.
 */
const RAW_DRIVER_TYPE = process.env.E2E_DRIVER || "api";
const DRIVER_TYPE = RAW_DRIVER_TYPE.startsWith("push-") ? "api" : RAW_DRIVER_TYPE;

export function createDriver(
  context: APIRequestContext,
  baseUrl: string,
  page?: Page
): TournamentDriver {
  if (DRIVER_TYPE === "api") {
    return new ApiDriver(context, baseUrl);
  }
  if (DRIVER_TYPE === "ui") {
    if (!page) throw new Error("UI driver requires a Playwright page");
    return new UiDriver(page, baseUrl);
  }
  throw new Error(`Unknown driver type: ${DRIVER_TYPE}`);
}

export function createPortalDriver(
  context: APIRequestContext,
  baseUrl: string,
  page?: Page
): PortalDriver {
  if (DRIVER_TYPE === "api") {
    return new ApiPortalDriver(context, baseUrl);
  }
  if (DRIVER_TYPE === "ui") {
    if (!page) throw new Error("UI portal driver requires a Playwright page");
    return new UiPortalDriver(page, baseUrl);
  }
  throw new Error(`Unknown driver type: ${DRIVER_TYPE}`);
}
