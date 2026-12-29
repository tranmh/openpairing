import type { Page } from "@playwright/test";
import type {
  TournamentDriver,
  TournamentData,
  PlayerData,
  TeamData,
  MemberAssignment,
  RoundData,
  PairingData,
  PairingEdits,
  ResultEntry,
  BoardResultEntry,
  StandingEntry,
  TiebreakEntry,
  CategoryEntry,
  ForbiddenPairEntry,
  SubgroupData,
  PrizeEntry,
  RegistrationData,
  TeamRegistrationData,
  CheckInPlayer,
  ResultSubmissionData,
} from "./tournament-driver";

/**
 * UI-based implementation of TournamentDriver.
 *
 * Uses the Playwright `page` for browser-based authentication (register/login),
 * then delegates data operations to `page.request` which inherits the browser's
 * session cookies automatically. This exercises the real browser auth flow while
 * keeping data operations reliable and fast.
 */
export class UiDriver implements TournamentDriver {
  private page: Page;
  private baseUrl: string;

  constructor(page: Page, baseUrl: string) {
    this.page = page;
    this.baseUrl = baseUrl;
  }

  private get api() {
    return this.page.request;
  }

  private headers(): Record<string, string> {
    return { "Content-Type": "application/json" };
  }

  /**
   * Snapshot the browser's cookie jar as a single `cookie:` header string.
   * Tests that need to make multipart uploads through Playwright's `request`
   * fixture (which is an isolated APIRequestContext with no cookies) can
   * borrow this so the upload carries the arbiter's session. NextAuth
   * cookies are HttpOnly, so we have to ask the BrowserContext for them
   * directly rather than reading document.cookie.
   *
   * Exposed as a public helper rather than a private member so the
   * upload-test escape hatch in `e2e/tests/api/tournament-description.spec.ts`
   * can call it without `as unknown as`. Marked `async` because
   * BrowserContext.cookies() is a Promise — callers must `await`.
   */
  async cookieHeader(): Promise<string> {
    const cookies = await this.page.context().cookies();
    return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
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

  // ── Auth (browser-based) ──

  async registerUser(
    name: string,
    email: string,
    password: string
  ): Promise<void> {
    // Registration is rate-limited per IP (5/15min). Spoofing the X-Forwarded-
    // For header is only possible on the API request, NOT from the browser
    // address bar — so we hit /api/auth/register via page.request (which
    // shares the browser cookie jar) instead of driving the browser through
    // the /register form. This mirrors the ApiDriver.registerUser behavior
    // and stops fixture inits from cascading into 429s.
    const fakeIp = `10.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`;
    const res = await this.page.request.post(
      `${this.baseUrl}/api/auth/register`,
      {
        data: { name, email, password },
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": fakeIp,
        },
      },
    );
    if (!res.ok()) {
      const text = await res.text();
      throw new Error(`Register failed: ${res.status()} ${text}`);
    }
    // The register endpoint does NOT establish a session; callers always
    // follow up with `login()` to authenticate. We do not sign-in here on
    // purpose — many flows promote the user (e.g. promoteToArbiter) before
    // logging in, and a stale session cookie set by the register flow can
    // mask role-change bugs.
  }

  async login(email: string, password: string): Promise<void> {
    await this.page.goto(`${this.baseUrl}/login`);
    // Login defaults to the magic-link tab; switch to the password form.
    // The new Board Grid login uses <button role="tab"> for the segmented
    // toggle, so we must query by the "tab" role — getByRole("button") no
    // longer matches.
    await this.page
      .getByRole("tab", { name: /^(Passwort|Password)$/ })
      .click();
    await this.page.locator("#email").fill(email);
    await this.page.locator("#password").fill(password);
    await this.page.locator('button[type="submit"]').click();
    // Wait for redirect to the role-aware dashboard: ADMIN/SUPER_ADMIN →
    // /admin, ARBITER/fallback → /tournaments, PLAYER → /me.
    //
    // The 60s budget covers the worst case of Turbopack compiling four
    // NextAuth routes (csrf + providers + callback/credentials + session)
    // on a cold dev server while two UI workers race for compile slots.
    // 20s was empirically too tight; under parallel admin spec load the
    // signIn() Promise can hang past 25s waiting for /api/auth/callback/
    // credentials to finish compiling. Spec test timeout is 60s, so this
    // matches the upper bound — a true hang surfaces as a normal test
    // timeout, and a slow-compile case still completes.
    await this.page.waitForURL(/\/(tournaments|me|admin)/, { timeout: 60_000 });
  }

  // ── Tournament CRUD ──

  async createTournament(
    config: Record<string, unknown>
  ): Promise<TournamentData> {
    const res = await this.api.post(`${this.baseUrl}/api/tournaments`, {
      data: config,
      headers: this.headers(),
    });
    return this.json(res);
  }

  async getTournament(id: string): Promise<TournamentData> {
    const res = await this.api.get(`${this.baseUrl}/api/tournaments/${id}`, {
      headers: this.headers(),
    });
    return this.json(res);
  }

  async updateTournament(
    id: string,
    updates: Record<string, unknown>
  ): Promise<TournamentData> {
    const current = await this.getTournament(id);
    const merged = { ...current, ...updates };
    for (const key of Object.keys(merged)) {
      if (merged[key] === null) delete merged[key];
    }
    const res = await this.api.put(`${this.baseUrl}/api/tournaments/${id}`, {
      data: merged,
      headers: this.headers(),
    });
    return this.json(res);
  }

  async deleteTournament(id: string): Promise<void> {
    // Tournament DELETE requires a `confirmSlug` query param matching the
    // tournament's publicSlug — a guardrail against accidental deletion
    // (commit ec91734, "danger zone"). Fetch the slug first.
    const fetched = await this.api.get(
      `${this.baseUrl}/api/tournaments/${id}`,
      { headers: this.headers() }
    );
    if (!fetched.ok()) {
      throw new Error(`Delete prep (GET) failed: ${fetched.status()}`);
    }
    const body = (await fetched.json()) as { publicSlug?: string };
    if (!body.publicSlug) {
      throw new Error(`Delete prep: tournament ${id} has no publicSlug`);
    }
    const res = await this.api.delete(
      `${this.baseUrl}/api/tournaments/${id}?confirmSlug=${encodeURIComponent(
        body.publicSlug
      )}`,
      { headers: this.headers() }
    );
    if (!res.ok()) throw new Error(`Delete failed: ${res.status()}`);
  }

  // ── Players ──

  async addPlayer(
    tid: string,
    player: Record<string, unknown>
  ): Promise<PlayerData> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/players`,
      { data: player, headers: this.headers() }
    );
    return this.json(res);
  }

  async addPlayersBulk(
    tid: string,
    players: Record<string, unknown>[]
  ): Promise<{ imported: number }> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/players/bulk`,
      { data: { players }, headers: this.headers() }
    );
    return this.json(res);
  }

  async getPlayers(tid: string): Promise<PlayerData[]> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/players`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  async updatePlayer(
    tid: string,
    pid: string,
    updates: Record<string, unknown>
  ): Promise<PlayerData> {
    const res = await this.api.put(
      `${this.baseUrl}/api/tournaments/${tid}/players/${pid}`,
      { data: updates, headers: this.headers() }
    );
    return this.json(res);
  }

  async deletePlayer(tid: string, pid: string): Promise<void> {
    const res = await this.api.delete(
      `${this.baseUrl}/api/tournaments/${tid}/players/${pid}`,
      { headers: this.headers() }
    );
    if (!res.ok()) throw new Error(`Delete player failed: ${res.status()}`);
  }

  async resortPlayers(
    tid: string,
    opts?: { confirmSlug?: string },
  ): Promise<{ ok: boolean; status: number; error?: string }> {
    const requestOpts: { headers: Record<string, string>; data?: unknown } = {
      headers: this.headers(),
    };
    if (opts?.confirmSlug !== undefined) {
      requestOpts.data = { confirmSlug: opts.confirmSlug };
    }
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/players/resort`,
      requestOpts,
    );
    const status = res.status();
    if (!res.ok()) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, status, error: body.error };
    }
    return { ok: true, status };
  }

  // ── Teams ──

  async createTeam(
    tid: string,
    data: { name: string; shortName?: string }
  ): Promise<TeamData> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/teams`,
      { data, headers: this.headers() }
    );
    return this.json(res);
  }

  async getTeams(tid: string): Promise<TeamData[]> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/teams`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  async updateTeam(
    tid: string,
    teamId: string,
    data: Record<string, unknown>
  ): Promise<TeamData> {
    const res = await this.api.patch(
      `${this.baseUrl}/api/tournaments/${tid}/teams/${teamId}`,
      { data, headers: this.headers() }
    );
    return this.json(res);
  }

  async deleteTeam(tid: string, teamId: string): Promise<void> {
    const res = await this.api.delete(
      `${this.baseUrl}/api/tournaments/${tid}/teams/${teamId}`,
      { headers: this.headers() }
    );
    if (!res.ok()) throw new Error(`Delete team failed: ${res.status()}`);
  }

  async assignMembers(
    tid: string,
    teamId: string,
    members: MemberAssignment[]
  ): Promise<TeamData> {
    const res = await this.api.put(
      `${this.baseUrl}/api/tournaments/${tid}/teams/${teamId}/members`,
      { data: { members }, headers: this.headers() }
    );
    return this.json(res);
  }

  async sortTeams(tid: string): Promise<void> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/teams/sort`,
      { headers: this.headers() }
    );
    if (!res.ok()) throw new Error(`Sort teams failed: ${res.status()}`);
  }

  // ── Rounds & Pairings ──

  async generateRound(tid: string): Promise<RoundData> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/rounds`,
      { headers: this.headers() }
    );
    const data = await this.json<RoundData | RoundData[]>(res);
    return Array.isArray(data) ? data[0] : data;
  }

  async getRound(tid: string, roundNumber: number): Promise<RoundData> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/rounds/${roundNumber}`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  async deleteRound(tid: string, roundNumber: number): Promise<void> {
    const res = await this.api.delete(
      `${this.baseUrl}/api/tournaments/${tid}/rounds/${roundNumber}`,
      { headers: this.headers() }
    );
    if (!res.ok()) throw new Error(`Delete round failed: ${res.status()}`);
  }

  async getPairings(
    tid: string,
    roundNumber: number
  ): Promise<PairingData[]> {
    // /rounds/:n/pairings is PATCH-only (manual edits); pairings are read
    // off the parent round resource.
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/rounds/${roundNumber}`,
      { headers: this.headers() }
    );
    const round = await this.json<{ pairings?: PairingData[] }>(res);
    return round.pairings ?? [];
  }

  async editPairings(
    tid: string,
    roundNumber: number,
    edits: PairingEdits
  ): Promise<RoundData> {
    const res = await this.api.patch(
      `${this.baseUrl}/api/tournaments/${tid}/rounds/${roundNumber}/pairings`,
      { data: edits, headers: this.headers() }
    );
    return this.json(res);
  }

  async setExclusions(
    tid: string,
    roundNumber: number,
    playerIds: string[]
  ): Promise<void> {
    const res = await this.api.put(
      `${this.baseUrl}/api/tournaments/${tid}/rounds/${roundNumber}/exclusions`,
      { data: { playerIds }, headers: this.headers() }
    );
    if (!res.ok()) throw new Error(`Set exclusions failed: ${res.status()}`);
  }

  async submitResults(
    tid: string,
    roundNumber: number,
    results: ResultEntry[]
  ): Promise<RoundData> {
    const res = await this.api.patch(
      `${this.baseUrl}/api/tournaments/${tid}/rounds/${roundNumber}`,
      { data: { results }, headers: this.headers() }
    );
    return this.json(res);
  }

  async submitBoardResults(
    tid: string,
    roundNumber: number,
    results: BoardResultEntry[]
  ): Promise<RoundData> {
    const res = await this.api.patch(
      `${this.baseUrl}/api/tournaments/${tid}/rounds/${roundNumber}`,
      { data: { boardResults: results }, headers: this.headers() }
    );
    return this.json(res);
  }

  // ── Config ──

  async setTiebreaks(
    tid: string,
    tiebreaks: TiebreakEntry[]
  ): Promise<unknown> {
    const res = await this.api.put(
      `${this.baseUrl}/api/tournaments/${tid}/tiebreaks`,
      { data: { tiebreaks }, headers: this.headers() }
    );
    return this.json(res);
  }

  async getTiebreaks(tid: string): Promise<unknown[]> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/tiebreaks`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  async setCategories(
    tid: string,
    categories: CategoryEntry[]
  ): Promise<unknown> {
    const res = await this.api.put(
      `${this.baseUrl}/api/tournaments/${tid}/categories`,
      { data: { categories }, headers: this.headers() }
    );
    return this.json(res);
  }

  async getCategories(tid: string): Promise<unknown[]> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/categories`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  async setForbiddenPairs(
    tid: string,
    pairs: ForbiddenPairEntry[]
  ): Promise<unknown> {
    const res = await this.api.put(
      `${this.baseUrl}/api/tournaments/${tid}/forbidden-pairs`,
      { data: { pairs }, headers: this.headers() }
    );
    return this.json(res);
  }

  async getForbiddenPairs(tid: string): Promise<unknown[]> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/forbidden-pairs`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  async setPrizes(tid: string, prizes: PrizeEntry[]): Promise<unknown> {
    const res = await this.api.put(
      `${this.baseUrl}/api/tournaments/${tid}/prizes`,
      { data: { prizes }, headers: this.headers() }
    );
    return this.json(res);
  }

  async getPrizes(tid: string): Promise<unknown[]> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/prizes`,
      { headers: this.headers() }
    );
    return this.json(res);
  }


  // ── Swiss subgroups ──

  async createSubgroup(tid: string, name: string): Promise<SubgroupData> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/subgroups`,
      { data: { name }, headers: this.headers() }
    );
    return this.json(res);
  }

  async getSubgroups(tid: string): Promise<SubgroupData[]> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/subgroups`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  async renameSubgroup(
    tid: string,
    subgroupId: string,
    name: string
  ): Promise<SubgroupData> {
    const res = await this.api.patch(
      `${this.baseUrl}/api/tournaments/${tid}/subgroups/${subgroupId}`,
      { data: { name }, headers: this.headers() }
    );
    return this.json(res);
  }

  async deleteSubgroup(tid: string, subgroupId: string): Promise<void> {
    const res = await this.api.delete(
      `${this.baseUrl}/api/tournaments/${tid}/subgroups/${subgroupId}`,
      { headers: this.headers() }
    );
    await this.json(res);
  }

  async setSubgroupMembers(
    tid: string,
    subgroupId: string,
    playerIds: string[]
  ): Promise<SubgroupData> {
    const res = await this.api.put(
      `${this.baseUrl}/api/tournaments/${tid}/subgroups/${subgroupId}/players`,
      { data: { playerIds }, headers: this.headers() }
    );
    return this.json(res);
  }

  // ── Standings ──

  async getStandings(
    tid: string,
    round?: number
  ): Promise<StandingEntry[]> {
    const url = round
      ? `${this.baseUrl}/api/tournaments/${tid}/standings?round=${round}`
      : `${this.baseUrl}/api/tournaments/${tid}/standings`;
    const res = await this.api.get(url, { headers: this.headers() });
    const data = await this.json<
      | { rows: StandingEntry[] }
      | { entries: StandingEntry[] }
      | StandingEntry[]
    >(res);
    // API returns { rows } for Swiss/RR, { entries } for KO, or raw array.
    // ApiDriver already branches; mirror it here so the lifecycle/knockout
    // e2e specs work under both drivers.
    if (Array.isArray(data)) return data;
    if ("rows" in data) return data.rows;
    if ("entries" in data) return data.entries as StandingEntry[];
    return [];
  }

  // ── Export ──

  async exportBackup(tid: string): Promise<Record<string, unknown>> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/export/backup`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  async importBackup(
    backup: Record<string, unknown>
  ): Promise<{ id: string }> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/import`,
      { data: backup, headers: this.headers() }
    );
    return this.json(res);
  }

  async exportTrf(tid: string): Promise<string> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/export/trf`,
      { headers: this.headers() }
    );
    if (!res.ok()) throw new Error(`TRF export failed: ${res.status()}`);
    return res.text();
  }

  async exportDwz(tid: string): Promise<string> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/export/dwz`,
      { headers: this.headers() }
    );
    if (!res.ok()) throw new Error(`DWZ export failed: ${res.status()}`);
    return res.text();
  }

  async exportSwt(
    tid: string,
    opts: { stageId?: string; group?: string } = {}
  ): Promise<{ bytes: Buffer; contentType: string; filename: string | null }> {
    const params = new URLSearchParams();
    if (opts.stageId) params.set("stageId", opts.stageId);
    if (opts.group) params.set("group", opts.group);
    const query = params.toString();
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/export/swt${query ? `?${query}` : ""}`,
      { headers: this.headers() }
    );
    if (!res.ok()) throw new Error(`SWT export failed: ${res.status()} ${await res.text()}`);
    const disposition = res.headers()["content-disposition"] ?? "";
    return {
      bytes: await res.body(),
      contentType: res.headers()["content-type"] ?? "",
      filename: /filename="([^"]+)"/.exec(disposition)?.[1] ?? null,
    };
  }

  // ── Operations ──

  async copyTournament(tid: string): Promise<{ id: string }> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/copy`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  async publishTournament(
    _tid: string,
    _isPublished: boolean
  ): Promise<unknown> {
    // No-op: all tournaments are now publicly visible
    return {};
  }

  async autoAssignGroups(
    tid: string
  ): Promise<{ groupA: number; groupB: number }> {
    const res = await this.api.put(
      `${this.baseUrl}/api/tournaments/${tid}`,
      { data: { action: "autoAssignGroups" }, headers: this.headers() }
    );
    return this.json(res);
  }

  // ── Registration (arbiter side) ──

  async getRegistrations(
    tid: string,
    status?: string
  ): Promise<RegistrationData[]> {
    const url = status
      ? `${this.baseUrl}/api/tournaments/${tid}/registrations?status=${status}`
      : `${this.baseUrl}/api/tournaments/${tid}/registrations`;
    const res = await this.api.get(url, { headers: this.headers() });
    return this.json(res);
  }

  async approveRegistration(
    tid: string,
    regId: string
  ): Promise<{ status: string; playerId: string }> {
    const res = await this.api.patch(
      `${this.baseUrl}/api/tournaments/${tid}/registrations/${regId}`,
      { data: { status: "APPROVED" }, headers: this.headers() }
    );
    return this.json(res);
  }

  async rejectRegistration(
    tid: string,
    regId: string,
    note?: string
  ): Promise<{ status: string }> {
    const res = await this.api.patch(
      `${this.baseUrl}/api/tournaments/${tid}/registrations/${regId}`,
      {
        data: { status: "REJECTED", rejectionNote: note },
        headers: this.headers(),
      }
    );
    return this.json(res);
  }

  async bulkRegistrationAction(
    tid: string,
    ids: string[],
    status: string,
    note?: string
  ): Promise<{ processed: number }> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/registrations/bulk`,
      {
        data: { ids, status, rejectionNote: note },
        headers: this.headers(),
      }
    );
    return this.json(res);
  }


  // ── Team registration (arbiter side) ──

  async getTeamRegistrations(
    tid: string,
    status?: string
  ): Promise<TeamRegistrationData[]> {
    const url = status
      ? `${this.baseUrl}/api/tournaments/${tid}/team-registrations?status=${status}`
      : `${this.baseUrl}/api/tournaments/${tid}/team-registrations`;
    const res = await this.api.get(url, { headers: this.headers() });
    return this.json(res);
  }

  async approveTeamRegistration(
    tid: string,
    regId: string
  ): Promise<{ status: string; teamId: string }> {
    const res = await this.api.patch(
      `${this.baseUrl}/api/tournaments/${tid}/team-registrations/${regId}`,
      { data: { status: "APPROVED" }, headers: this.headers() }
    );
    return this.json(res);
  }

  async rejectTeamRegistration(
    tid: string,
    regId: string,
    note?: string
  ): Promise<{ status: string }> {
    const res = await this.api.patch(
      `${this.baseUrl}/api/tournaments/${tid}/team-registrations/${regId}`,
      {
        data: { status: "REJECTED", rejectionNote: note },
        headers: this.headers(),
      }
    );
    return this.json(res);
  }

  // ── Check-in (arbiter side) ──

  async getCheckIns(
    tid: string
  ): Promise<{
    players: CheckInPlayer[];
    total: number;
    checkedIn: number;
  }> {
    const res = await this.api.get(
      `${this.baseUrl}/api/tournaments/${tid}/check-ins`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  async manualCheckIn(tid: string, playerId: string): Promise<unknown> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/check-ins/manual`,
      { data: { playerId }, headers: this.headers() }
    );
    return this.json(res);
  }

  async scanCheckIn(
    tid: string,
    playerId: string,
    signature?: string
  ): Promise<unknown> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/check-ins/scan`,
      { data: { playerId, signature }, headers: this.headers() }
    );
    return this.json(res);
  }

  async markAbsent(tid: string): Promise<{ markedInactive: number }> {
    const res = await this.api.post(
      `${this.baseUrl}/api/tournaments/${tid}/check-ins/mark-absent`,
      { headers: this.headers() }
    );
    return this.json(res);
  }

  // ── Result submissions (arbiter side) ──

  async getResultSubmissions(
    tid: string,
    roundNumber?: number
  ): Promise<ResultSubmissionData[]> {
    const url = roundNumber
      ? `${this.baseUrl}/api/tournaments/${tid}/result-submissions?roundNumber=${roundNumber}`
      : `${this.baseUrl}/api/tournaments/${tid}/result-submissions`;
    const res = await this.api.get(url, { headers: this.headers() });
    return this.json(res);
  }

  async approveResultSubmission(
    tid: string,
    submissionId: string
  ): Promise<unknown> {
    const res = await this.api.patch(
      `${this.baseUrl}/api/tournaments/${tid}/result-submissions/${submissionId}`,
      { data: { action: "APPROVE" }, headers: this.headers() }
    );
    return this.json(res);
  }

  async overrideResultSubmission(
    tid: string,
    submissionId: string,
    result: string
  ): Promise<unknown> {
    const res = await this.api.patch(
      `${this.baseUrl}/api/tournaments/${tid}/result-submissions/${submissionId}`,
      { data: { action: "OVERRIDE", result }, headers: this.headers() }
    );
    return this.json(res);
  }

  // ── Raw request ──

  async rawRequest(
    method: string,
    path: string,
    data?: unknown
  ): Promise<{ status: number; body: unknown; headers: Record<string, string> }> {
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
    return { status: res.status(), body, headers: res.headers() };
  }
}
