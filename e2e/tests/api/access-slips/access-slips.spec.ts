/**
 * Access slips and the portal login by slip (docs/plans/offline-single-
 * binary.md, Phase 4 C/D) over HTTP, in both profiles (`./e2e/run.sh` and
 * `--profile offline`).
 *
 * All seven tournament types: issue (one slip per active player — in a team
 * type per team member) and sign in; the portal then shows exactly that
 * player. Result submit through the portal where the type has individual
 * games the portal enters (SWISS, ROUND_ROBIN, KNOCKOUT, WAM; team boards are
 * entered by the arbiter or the kiosk, as for an e-mail session). Online
 * play seats a slip session. What a slip may NOT do: arbiter routes, the
 * e-mail portal's withdrawal / byes, another player's check-in.
 */
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { BASE_URL, createOnlineTournament, startRoundOk, Visitor, type OnlineTournament } from "../../../helpers/online-play";
import type { TournamentDriver } from "../../../drivers/tournament-driver";

let ipSeq = 0;
/**
 * A fresh client address per sign-in (slip sign-ins are rate-limited per
 * x-forwarded-for: the hosted site's proxy sets it; the binary keeps it only
 * from a loopback peer — the e2e driver here — and uses the socket's peer for
 * every other device).
 */
function nextIp(): string {
  ipSeq += 1;
  return `198.18.${(process.pid + ipSeq) % 250}.${ipSeq % 250}`;
}

async function slipPost(t: { slug: string }, code: string, ip = nextIp()) {
  const res = await fetch(`${BASE_URL}/api/public/tournaments/${t.slug}/portal/slip`, {
    method: "POST",
    // Node's fetch sends Sec-Fetch-Mode like a browser: Origin as the portal page sends it (the binary's same-origin rule).
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip, Origin: BASE_URL },
    body: JSON.stringify({ code }),
  });
  const text = await res.text();
  return { status: res.status, text, body: text ? (JSON.parse(text) as Record<string, unknown>) : {}, headers: res.headers };
}

interface IssuedSlip {
  playerId: string;
  name: string;
  team: string | null;
  code: string;
  accessUrl: string;
  expiresAt: string;
}

async function issue(driver: TournamentDriver, tid: string, body?: Record<string, unknown>) {
  const r = await driver.rawRequest("POST", `/api/tournaments/${tid}/walkin-slips`, body);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body as { link: { reachable: boolean; reason?: string }; slips: IssuedSlip[] };
}

/** Signs in with a code; returns a visitor holding the slip cookie. */
async function signIn(t: { slug: string }, code: string, label = "slip"): Promise<Visitor> {
  const res = await slipPost(t, code);
  expect(res.status, res.text).toBe(200);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith("__portal_slip_"));
  expect(cookie, "slip cookie").toBeTruthy();
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/SameSite=Lax/i);
  return new Visitor(t.slug, cookie!.split(";")[0], label);
}

const TYPES = [
  { label: "SWISS", build: () => new TournamentBuilder().swiss().withRounds(3), players: 4, submit: true },
  { label: "ROUND_ROBIN", build: () => new TournamentBuilder().roundRobin().withRounds(3), players: 4, submit: true },
  { label: "WAM", build: () => new TournamentBuilder().wam().withRounds(3), players: 4, submit: false },
  { label: "KNOCKOUT", build: () => new TournamentBuilder().knockout().withRounds(2), players: 4, submit: true },
  { label: "SWISS_TEAM", build: () => new TournamentBuilder().swissTeam(2).withRounds(3), teams: { count: 4, boards: 2 }, submit: false },
  { label: "RR_TEAM", build: () => new TournamentBuilder().rrTeam(2).withRounds(3), teams: { count: 4, boards: 2 }, submit: false },
  { label: "KNOCKOUT_TEAM", build: () => new TournamentBuilder().knockoutTeam(2).withRounds(2), teams: { count: 4, boards: 2 }, submit: false },
] as const;

test.describe("Access slips — all seven types", () => {
  for (const type of TYPES) {
    test(`${type.label}: a slip per ${"teams" in type ? "team member" : "player"}; the portal shows exactly that player`, async ({ driver }) => {
      const t = await createOnlineTournament(driver, {
        builder: type.build().withResultEntryMode("DIRECT_SUBMIT"),
        onlinePlay: false,
        ...("teams" in type ? { teams: type.teams } : { players: type.players }),
      });
      const issued = await issue(driver, t.id, { only: "all" });
      expect(issued.slips).toHaveLength(t.players.length);
      if ("teams" in type) for (const s of issued.slips) expect(s.team, s.name).toBeTruthy();
      for (const s of issued.slips) {
        expect(s.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
        expect(s.accessUrl).toMatch(new RegExp(`/public/tournaments/${t.slug}/portal/access#code=${s.code}$`));
        expect(s.accessUrl).not.toContain("?");
      }
      const [first, second] = issued.slips;
      const v = await signIn(t, first.code.toLowerCase());
      const view = await v.raw<{ access: string; email: string | null; players: { id: string }[]; registrations: unknown[] }>("GET", "portal");
      expect(view.status, view.text).toBe(200);
      expect(view.body.access).toBe("slip");
      expect(view.body.email).toBeNull();
      expect(view.body.players.map((p) => p.id)).toEqual([first.playerId]);
      // Another player's slip on the same device replaces nothing of the first one's scope.
      const w = await signIn(t, second.code);
      expect((await w.raw<{ players: { id: string }[] }>("GET", "portal")).body.players.map((p) => p.id)).toEqual([second.playerId]);
    });
  }
});

test.describe("Access slips — what a slip session may do", () => {
  async function swiss(driver: TournamentDriver, extra: Record<string, unknown> = {}): Promise<OnlineTournament> {
    return createOnlineTournament(driver, {
      builder: new TournamentBuilder().swiss().withRounds(3).withResultEntryMode("DIRECT_SUBMIT").withCheckIn(),
      onlinePlay: false,
      players: 4,
      extra,
    });
  }

  for (const type of TYPES.filter((x) => x.submit)) {
    test(`${type.label}: submits its own result, never another player's`, async ({ driver }) => {
      const t = await createOnlineTournament(driver, { builder: type.build().withResultEntryMode("DIRECT_SUBMIT"), onlinePlay: false, players: 4 });
      await driver.generateRound(t.id);
      const round = await driver.getRound(t.id, 1);
      const pairing = round.pairings!.find((p) => p.blackPlayerId)!;
      const slips = (await issue(driver, t.id)).slips;
      const white = slips.find((s) => s.playerId === pairing.whitePlayerId)!;
      const v = await signIn(t, white.code);
      const foreign = await v.raw("POST", "results", { pairingId: pairing.id, claimedResult: "WHITE_WIN", playerId: pairing.blackPlayerId });
      expect(foreign.status).toBe(403);
      const own = await v.raw("POST", "results", { pairingId: pairing.id, claimedResult: "WHITE_WIN", playerId: pairing.whitePlayerId });
      expect(own.status, own.text).toBe(201);
      const after = await driver.getRound(t.id, 1);
      expect(after.pairings!.find((p) => p.id === pairing.id)!.result).toBe("WHITE_WIN");
    });
  }

  test("check-in: own only; the e-mail portal's withdrawal and byes, and arbiter routes, are refused", async ({ driver }) => {
    const t = await swiss(driver);
    const [a, b] = (await issue(driver, t.id)).slips;
    const v = await signIn(t, a.code);
    expect((await v.raw("POST", "check-in", { playerId: b.playerId })).status).toBe(403);
    expect((await v.raw("POST", "check-in", { playerId: a.playerId })).status).toBeLessThan(300);
    expect((await v.raw("POST", "withdraw", { playerId: a.playerId })).status).toBe(401);
    expect((await v.raw("GET", `/api/tournaments/${t.id}`)).status).toBeGreaterThanOrEqual(401);
    expect((await v.raw("GET", `/api/tournaments/${t.id}/walkin-slips`)).status).toBeGreaterThanOrEqual(401);
    expect((await v.raw("POST", `/api/tournaments/${t.id}/walkin-slips`, {})).status).toBeGreaterThanOrEqual(401);
  });

  test("re-issue and revoke end a slip and its sessions at once; one answer for every invalid code", async ({ driver }) => {
    const t = await swiss(driver);
    const [a] = (await issue(driver, t.id)).slips;
    const phone = await signIn(t, a.code);
    const tablet = await signIn(t, a.code);
    expect((await tablet.raw("GET", "portal")).status).toBe(200);
    const fresh = (await issue(driver, t.id, { only: "selected", playerIds: [a.playerId] })).slips[0];
    expect((await phone.raw("GET", "portal")).status).toBe(401);
    expect((await tablet.raw("GET", "portal")).status).toBe(401);
    const old = await slipPost(t, a.code);
    const unknown = await slipPost(t, "ZZZZ-ZZZZ");
    expect(old.status).toBe(401);
    expect(old.body).toEqual(unknown.body);
    const again = await signIn(t, fresh.code);
    const status = await driver.rawRequest("GET", `/api/tournaments/${t.id}/walkin-slips`);
    expect((status.body as { slips: { playerId: string }[] }).slips.map((s) => s.playerId)).toContain(a.playerId);
    expect((await driver.rawRequest("DELETE", `/api/tournaments/${t.id}/walkin-slips`, { playerIds: [a.playerId] })).status).toBe(200);
    expect((await again.raw("GET", "portal")).status).toBe(401);
    const audit = await driver.rawRequest("GET", `/api/tournaments/${t.id}/audit`);
    const text = JSON.stringify(audit.body);
    expect(text).toContain("ACCESS_SLIP_ISSUED");
    expect(text).toContain("ACCESS_SLIP_REVOKED");
    expect(text).not.toContain(fresh.code.replace("-", ""));
    expect(text).not.toContain(fresh.code);
  });

  test("sign-out on one device keeps the other", async ({ driver }) => {
    const t = await swiss(driver);
    const [a] = (await issue(driver, t.id)).slips;
    const one = await signIn(t, a.code);
    const two = await signIn(t, a.code);
    expect((await one.raw("DELETE", "portal/slip")).status).toBe(200);
    // The DELETE answers a cleared cookie; the client drops it — here: forget it.
    expect((await new Visitor(t.slug, null, "x").raw("GET", "portal")).status).toBe(401);
    expect((await two.raw("GET", "portal")).status).toBe(200);
  });

  test("online play: a slip session takes its seat", async ({ driver }) => {
    const t = await createOnlineTournament(driver, { builder: new TournamentBuilder().swiss().withRounds(3), players: 4 });
    await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    const slips = (await issue(driver, t.id)).slips;
    const v = await signIn(t, slips[0].code);
    const mine = await v.mine();
    expect(mine.status, mine.text).toBe(200);
    expect(mine.body.games).toHaveLength(1);
    expect(["WHITE", "BLACK"]).toContain(mine.body.games[0].seat);
  });

  test("brute force: the 11th attempt in a minute from one address is refused with Retry-After", async ({ driver }) => {
    const t = await swiss(driver);
    const ip = nextIp();
    const statuses: number[] = [];
    for (let i = 0; i < 10; i += 1) statuses.push((await slipPost(t, `0000-000${i}`, ip)).status);
    expect(statuses.every((s) => s === 401)).toBe(true);
    const limited = await slipPost(t, "0000-0000", ip);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    // Another address is not affected.
    expect((await slipPost(t, "0000-0000")).status).toBe(401);
  });
});
