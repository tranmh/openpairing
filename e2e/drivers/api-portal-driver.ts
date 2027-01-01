import type { APIRequestContext } from "@playwright/test";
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

export function signPortalCookie(payload: {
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
 * API implementation of PortalDriver.
 *
 * Each instance represents ONE player's portal session at a time.
 * Call authenticateAsPlayer() to switch identity. For tests that need
 * two players acting concurrently, create two separate ApiPortalDriver
 * instances (via the fixture factory or directly).
 */
export class ApiPortalDriver implements PortalDriver {
  private api: APIRequestContext;
  private baseUrl: string;
  /** Current portal cookie string, or empty if not authenticated. */
  private currentCookie = "";

  constructor(api: APIRequestContext, baseUrl: string) {
    this.api = api;
    this.baseUrl = baseUrl;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (this.currentCookie) h["cookie"] = this.currentCookie;
    return h;
  }

  /**
   * Simulate magic link authentication by setting the portal cookie directly.
   * Replaces any previous authentication — one identity at a time.
   *
   * @param slugOrId - The tournament slug or ID used in URLs
   * @param email - The player's email
   * @param tournamentId - The actual tournament ID (needed for cookie name). If omitted, slugOrId is used.
   */
  async authenticateAsPlayer(
    slugOrId: string,
    email: string,
    tournamentId?: string
  ): Promise<void> {
    const tid = tournamentId || slugOrId;
    const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    // Server-side cookies have been HMAC-signed since commit f7e72bd
    // (security: portal-auth). We must produce the same shape the server
    // verifies, otherwise the portal route returns 401 every request.
    const cookieValue = signPortalCookie({
      email: email.toLowerCase().trim(),
      expires,
    });
    const cookieName = `__portal_${tid}`;
    this.currentCookie = `${cookieName}=${encodeURIComponent(cookieValue)}`;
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

  async submitRegistration(
    slugOrId: string,
    data: Record<string, unknown>
  ): Promise<RegistrationData> {
    // Player journey bundle: privacy gate is enforced server-side. Drivers
    // auto-inject acceptedPrivacyVersion so existing e2e fixtures don't have
    // to set it explicitly. Tests that need to verify the gate failing should
    // pass acceptedPrivacyVersion explicitly.
    const enriched = {
      acceptedPrivacyVersion: "1.0",
      ...data,
    };
    const res = await this.api.post(
      `${this.baseUrl}/api/public/tournaments/${slugOrId}/register`,
      { data: enriched, headers: fromOwnAddress(this.headers()) }
    );
    return this.json(res);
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
    const res = await this.api.post(
      `${this.baseUrl}/api/public/tournaments/${slugOrId}/register-team`,
      { data: enriched, headers: fromOwnAddress(this.headers()) }
    );
    return this.json(res);
  }

  async getTeamRegistrations(
    slugOrId: string
  ): Promise<{ teamRegistrations: PortalTeamRegistration[] }> {
    const res = await this.api.get(
      `${this.baseUrl}/api/public/tournaments/${slugOrId}/register-team`,
      { headers: this.headers() }
    );
    return this.json(res);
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
    const url = `${this.baseUrl}${path}`;
    const opts: Record<string, unknown> = { headers: this.headers() };
    if (data) opts.data = data;

    let res;
    switch (method.toUpperCase()) {
      case "GET":
        res = await this.api.get(url, opts);
        break;
      case "POST":
        res = await this.api.post(url, opts);
        break;
      case "PUT":
        res = await this.api.put(url, opts);
        break;
      case "PATCH":
        res = await this.api.patch(url, opts);
        break;
      case "DELETE":
        res = await this.api.delete(url, opts);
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
