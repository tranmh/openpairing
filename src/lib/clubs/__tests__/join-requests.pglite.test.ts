/** Requests to join a club, through the real routes on a real database (only the session and the mail transport are stand-ins). */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-club-join-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
const mails = vi.hoisted(() => [] as { to: string; html: string }[]);
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async (m: { to: string; html: string }) => (mails.push(m), { ok: true })) }));

const { db } = await import("@/lib/db");
const requestsRoute = await import("@/app/api/league/clubs/[id]/join-requests/route");
const decisionRoute = await import("@/app/api/league/clubs/[id]/join-requests/[requestId]/decision/route");
const { loadJoinState, loadClubsWithJoinRequests } = await import("@/lib/clubs/join-requests");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const users: Record<string, { id: string; role: string; email: string; name: string }> = {};
const req = (body: unknown = {}) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const p = <T,>(params: T) => ({ params: Promise.resolve(params) });
const as = (key: string) => {
  actor.session = { user: users[key] };
};
const ask = async (who: string, id: string, message?: string) => (as(who), (await requestsRoute.POST(req({ message }), p({ id }))).status);
const withdraw = async (who: string, id: string) => (as(who), (await requestsRoute.DELETE(req(), p({ id }))).status);
async function decide(who: string, id: string, asker: string, body: Record<string, unknown>) {
  const { id: requestId } = await db.clubJoinRequest.findFirstOrThrow({ where: { clubId: id, userId: users[asker].id } });
  as(who);
  return (await decisionRoute.POST(req(body), p({ id, requestId }))).status;
}
const newClub = async () => (await db.leagueClub.create({ data: { name: "SK Nord", createdById: users.owner.id } })).id;
const members = (clubId: string) => db.clubMember.findMany({ where: { clubId, active: true }, select: { name: true, userId: true } });

beforeAll(async () => {
  for (const key of ["owner", "admin", "anna", "ben"]) {
    const u = await db.user.create({ data: { email: `${key}@example.org`, name: key } });
    users[key] = { id: u.id, role: u.role, email: u.email, name: key };
  }
}, 120_000);
beforeEach(() => {
  mails.length = 0;
});

test("asked, the club's people hear of it, accepted: a member, and the asker hears of it", async () => {
  const club = await newClub();
  await db.clubOfficial.create({ data: { clubId: club, userId: users.admin.id, role: "CLUB_ADMIN" } });
  expect(await ask("anna", club, "Ich spiele <gern>.")).toBe(201);
  expect(mails.map((m) => m.to).sort()).toEqual(["admin@example.org", "owner@example.org"]);
  expect(mails[0].html).toContain("&lt;gern&gt;");
  expect(await loadJoinState(club, users.anna.id)).toMatchObject({ state: "pending" });
  expect(await loadClubsWithJoinRequests(users.owner.id)).toContainEqual({ id: club, name: "SK Nord", open: 1 });
  // One open request per person and club; only the club decides.
  expect(await ask("anna", club)).toBe(409);
  expect(await decide("anna", club, "anna", { action: "accept" })).toBe(403);
  mails.length = 0;
  expect(await decide("owner", club, "anna", { action: "accept" })).toBe(200);
  expect(await members(club)).toEqual([{ name: "anna", userId: users.anna.id }]);
  expect(mails.map((m) => m.to)).toEqual(["anna@example.org"]);
  expect(await decide("owner", club, "anna", { action: "decline" })).toBe(409);
  expect(await ask("anna", club)).toBe(409);
});

test("withdrawn: nothing left to decide; asked again after a refusal", async () => {
  const club = await newClub();
  await ask("ben", club);
  expect(await withdraw("ben", club)).toBe(200);
  expect(await withdraw("ben", club)).toBe(409);
  expect(await decide("owner", club, "ben", { action: "accept" })).toBe(409);
  expect(await members(club)).toEqual([]);
  expect(await ask("ben", club)).toBe(201);
  expect(await decide("owner", club, "ben", { action: "decline" })).toBe(200);
  expect(await loadJoinState(club, users.ben.id)).toEqual({ state: "declined" });
  expect(await ask("ben", club)).toBe(201);
  expect(await db.clubJoinRequest.count({ where: { clubId: club } })).toBe(1);
});

test("linked to a member without an account; one already linked is refused and the request stays open", async () => {
  const club = await newClub();
  const listed = await db.clubMember.create({ data: { clubId: club, name: "Anna B." } });
  const ben = await db.clubMember.create({ data: { clubId: club, name: "ben", userId: users.ben.id } });
  await ask("anna", club);
  expect(await decide("owner", club, "anna", { action: "accept", memberId: ben.id })).toBe(409);
  expect(await loadJoinState(club, users.anna.id)).toMatchObject({ state: "pending" });
  expect(await decide("owner", club, "anna", { action: "accept", memberId: listed.id })).toBe(200);
  expect(await db.clubMember.findUniqueOrThrow({ where: { id: listed.id } })).toMatchObject({ name: "Anna B.", userId: users.anna.id });
});
