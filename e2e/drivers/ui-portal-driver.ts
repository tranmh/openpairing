import { request, type APIRequestContext, type Page } from "@playwright/test";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PortalDriver, PortalData, PortalTeamRegistration } from "./portal-driver";
import type { RegistrationData, ResultSubmissionData } from "./tournament-driver";
import { fromOwnAddress } from "./own-address";

/**
 * Read AUTH_SECRET (or legacy NEXTAUTH_SECRET) from process.env, falling
 * back to the .env file at the project root when Playwright didn't pre-load
 * it. The portal cookie is HMAC-signed with this secret server-side
 * (see src/lib/portal-auth.ts) — the driver MUST sign with the same value.
 *
 * Duplicated from api-portal-driver.ts so both implementations remain
 * standalone — Playwright loads driver modules independently and a shared
 * helper that reads .env at import time would tangle dependency order.
 */
function readAuthSecret(): string {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  if (process.env.NEXTAUTH_SECRET) return process.env.NEXTAUTH_SECRET;
  try {
    const envText = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    for (const line of envText.split("\n")) {
      const m = line.match(/^(?:AUTH_SECRET|NEXTAUTH_SECRET)=(.*)$/);
      if (m) return m[1].replace(/^"|"$/g, "");
    }
  } catch {
    // ignore — rethrow below
  }
  throw new Error(
    "AUTH_SECRET / NEXTAUTH_SECRET is not configured for the e2e harness",
  );
}

function signPortalCookie(payload: {
  email?: string;
  playerId?: string;
  userId?: string;
  expires: string;
}): string {
  const json = JSON.stringify(payload);
  const sig = crypto
    .createHmac("sha256", readAuthSecret())
    .update(json)
    .digest("base64url");
  return `${Buffer.from(json).toString("base64url")}.${sig}`;
}

/**
 * UI-based implementation of PortalDriver.
 *
 * Uses the browser page context for cookie-based portal authentication
 * and `page.request` for API calls (inherits browser cookies).
 */
export class UiPortalDriver implements PortalDriver {
  private page: Page;
  private baseUrl: string;

  constructor(page: Page, baseUrl: string) {
    this.page = page;
    this.baseUrl = baseUrl;
  }

  private get api() {
    return this.page.request;
  }

  /**
   * The visitor without the account signed in on the same page: a registration
   * belongs to the account, if there is one (docs/plans/self-registration-v2.md).
   */
  private async asVisitor<T>(send: (api: APIRequestContext) => Promise<T>): Promise<T> {
    const cookies = (await this.page.context().cookies()).filter((c) => c.name.startsWith("__portal_") || c.name === "NEXT_LOCALE");
    const api = await request.newContext({ storageState: { cookies, origins: [] } });
    try {
      return await send(api);
    } finally {
      await api.dispose();
    }
  }

  private headers(): Record<string, string> {
    return { "Content-Type": "application/json" };
  }

  private async json<T>(res: {
    ok(): boolean;
    status(): number;
    json(): Promise<T>;
    text(): Promise<string>;
  }): Promise<T> {
    if (!res.ok()) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status()}: ${text}`);
    }
    return res.json();
  }

  async authenticateAsPlayer(
    slugOrId: string,
    email: string,
    tournamentId?: string
  ): Promise<void> {
    const tid = tournamentId || slugOrId;
    const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    // Server-side cookies have been HMAC-signed since commit f7e72bd
    // (security: portal-auth). Must produce the same shape the server
    // verifies, otherwise the portal route returns 401 every request.
    const cookieValue = signPortalCookie({
      email: email.toLowerCase().trim(),
      expires,
    });
    const cookieName = `__portal_${tid}`;

    // Set the portal cookie in the browser context
    const url = new URL(this.baseUrl);
    await this.page.context().addCookies([
      {
        name: cookieName,
        value: encodeURIComponent(cookieValue),
        domain: url.hostname,
        path: "/",
      },
    ]);
  }

  async submitRegistration(
    slugOrId: string,
    data: Record<string, unknown>
  ): Promise<RegistrationData> {
    // Player journey bundle: privacy gate is enforced server-side. Drivers
    // auto-inject acceptedPrivacyVersion so existing e2e fixtures don't have
    // to set it explicitly.
    const enriched = {
      acceptedPrivacyVersion: "1.0",
      ...data,
    };
    return this.asVisitor(async (api) => this.json(await api.post(
      `${this.baseUrl}/api/public/tournaments/${slugOrId}/register`,
      { data: enriched, headers: fromOwnAddress(this.headers()) }
    )));
  }


  async submitTeamRegistration(
    slugOrId: string,
    data: Record<string, unknown>
  ): Promise<{ id: string; status: string; teamName: string }> {
    // Auto-inject the consent block (same convenience as submitRegistration);
    // tests exercising the consent gates pass `consents` explicitly.
    const enriched = {
      ...data,
      consents: {
        acceptedPrivacyVersion: "1.0",
        photoConsent: false,
        profileConsent: false,
        ...((data.consents as Record<string, unknown> | undefined) ?? {}),
      },
    };
    return this.asVisitor(async (api) => this.json(await api.post(
      `${this.baseUrl}/api/public/tournaments/${slugOrId}/register-team`,
      { data: enriched, headers: fromOwnAddress(this.headers()) }
    )));
  }

  async getTeamRegistrations(
    slugOrId: string
  ): Promise<{ teamRegistrations: PortalTeamRegistration[] }> {
    return this.asVisitor(async (api) => this.json(await api.get(
      `${this.baseUrl}/api/public/tournaments/${slugOrId}/register-team`,
      { headers: this.headers() }
    )));
  }

  async getPortalData(slugOrId: string): Promise<PortalData> {
    const res = await this.api.get(
      `${this.baseUrl}/api/public/tournaments/${slugOrId}/portal`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  async selfCheckIn(slugOrId: string, playerId: string): Promise<unknown> {
    const res = await this.api.post(
      `${this.baseUrl}/api/public/tournaments/${slugOrId}/check-in`,
      { data: { playerId }, headers: this.headers() }
    );
    return this.json(res);
  }

  async submitResult(
    slugOrId: string,
    pairingId: string,
    playerId: string,
    claimedResult: string
  ): Promise<ResultSubmissionData> {
    const res = await this.api.post(
      `${this.baseUrl}/api/public/tournaments/${slugOrId}/results`,
      {
        data: { pairingId, playerId, claimedResult },
        headers: this.headers(),
      }
    );
    return this.json(res);
  }

  async confirmResult(
    slugOrId: string,
    resultSubmissionId: string
  ): Promise<{ status: string }> {
    const res = await this.api.post(
      `${this.baseUrl}/api/public/tournaments/${slugOrId}/results/confirm`,
      {
        data: { resultSubmissionId },
        headers: this.headers(),
      }
    );
    return this.json(res);
  }

  async disputeResult(
    slugOrId: string,
    resultSubmissionId: string
  ): Promise<{ status: string }> {
    const res = await this.api.post(
      `${this.baseUrl}/api/public/tournaments/${slugOrId}/results/dispute`,
      {
        data: { resultSubmissionId },
        headers: this.headers(),
      }
    );
    return this.json(res);
  }

  async rawRequest(
    method: string,
    path: string,
    data?: unknown
  ): Promise<{ status: number; body: unknown }> {
    if (/\/api\/public\/tournaments\/[^/]+\/register/.test(path)) return this.asVisitor((api) => this.send(api, method, path, data));
    return this.send(this.api, method, path, data);
  }

  private async send(
    api: APIRequestContext,
    method: string,
    path: string,
    data?: unknown
  ): Promise<{ status: number; body: unknown }> {
    const url = `${this.baseUrl}${path}`;
    const opts: Record<string, unknown> = { headers: this.headers() };
    if (data) opts.data = data;

    let res;
    switch (method.toUpperCase()) {
      case "GET":
        res = await api.get(url, opts);
        break;
      case "POST":
        res = await api.post(url, opts);
        break;
      case "PUT":
        res = await api.put(url, opts);
        break;
      case "PATCH":
        res = await api.patch(url, opts);
        break;
      case "DELETE":
        res = await api.delete(url, opts);
        break;
      default:
        throw new Error(`Unsupported method: ${method}`);
    }

    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = await res.text();
    }
    return { status: res.status(), body };
  }
}
