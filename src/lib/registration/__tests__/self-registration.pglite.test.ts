/**
 * The self-registration end to end (docs/plans/self-registration-v2.md): the
 * real routes on a real Prisma client over PGlite; only the session, the
 * portal cookie and the mails are stubs.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-registration-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const state = vi.hoisted(() => ({ userId: null as string | null, portal: null as string | null, ip: 1, mails: [] as { to: string; subject: string; html: string }[] }));
vi.mock("@/lib/auth", () => ({ auth: async () => (state.userId ? { user: { id: state.userId } } : null) }));
vi.mock("@/lib/portal-auth", () => ({ getPortalEmail: async () => state.portal }));
vi.mock("@/lib/email", () => ({ sendEmail: async (m: { to: string; subject: string; html: string }) => void state.mails.push(m) }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await vi.importActual<typeof import("next-intl")>("next-intl");
  const messages = (await import("../../../../messages/en.json")).default;
  return { getLocale: async () => "en", getTranslations: async (ns?: string | { namespace?: string }) => createTranslator({ locale: "en", messages, namespace: (typeof ns === "string" ? ns : ns?.namespace) as never }) };
});

const { db } = await import("@/lib/db");
const register = (await import("@/app/api/public/tournaments/[slugOrId]/register/route")).POST;
const manage = (await import("@/app/api/public/tournaments/[slugOrId]/registrations/[registrationId]/route")).PATCH;
const mine = (await import("@/app/api/public/tournaments/[slugOrId]/registrations/mine/route")).GET;
const { buildApprovedPlayerData, parseRegistrationPlayerData, readRegistrationEnvelope, resolveUserIdForRegistration } = await import("../approve-player");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

let owner: string, anna: string;
beforeAll(async () => {
  const user = (email: string, name: string) => db.user.create({ data: { email, name, role: "ARBITER", passwordHash: "x" } });
  owner = (await user("owner@example.org", "Owner")).id;
  anna = (await user("anna@example.org", "Anna Account")).id;
});
beforeEach(() => {
  Object.assign(state, { userId: null, portal: null, mails: [], ip: state.ip + 1 });
});

let n = 0;
const tournament = (data: object = {}) => db.tournament.create({ data: { name: `Open ${++n}`, publicSlug: `open-${n}`, type: "SWISS", rounds: 5, visibility: "PUBLISHED", registrationOpen: true, createdById: owner, ...data } });
const request = (body: unknown, method = "POST") => new Request("http://localhost/x", { method, body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${state.ip}` } });
const send = async (slugOrId: string, body: object) => {
  const res = await register(request({ acceptedPrivacyVersion: "1.0", ratingNational: 0, ratingInternational: 0, ...body }), { params: Promise.resolve({ slugOrId }) });
  return { status: res.status, body: await res.json() };
};
const change = async (slugOrId: string, registrationId: string, body: object) => {
  const res = await manage(request(body, "PATCH"), { params: Promise.resolve({ slugOrId, registrationId }) });
  return { status: res.status, body: await res.json() };
};
const visitor = async (slugOrId: string) => (await mine(new Request("http://localhost/x"), { params: Promise.resolve({ slugOrId }) })).json();
const tokenOf = () => /manage\?token=([0-9a-f]+)/.exec(state.mails.find((m) => m.html.includes("manage?token"))!.html)![1];
/** What the arbiter's approval does to the player and the registration. */
async function approve(id: string) {
  const r = await db.registration.findUniqueOrThrow({ where: { id } });
  const envelope = readRegistrationEnvelope(r.playerData);
  const userId = await resolveUserIdForRegistration(db, envelope.userId, r.email, envelope.addressUnverified);
  const data = buildApprovedPlayerData(parseRegistrationPlayerData(id, r.playerData), envelope, userId, { tournamentId: r.tournamentId, defaultFeeStatus: "UNPAID", startingRank: 1, roundsExist: false, email: r.email });
  const player = await db.player.create({ data });
  await db.registration.update({ where: { id }, data: { status: "APPROVED", playerId: player.id } });
  return player;
}
const player = { name: "Beier, Ben", ratingNational: 1500, ratingInternational: 0 };

describe("without an account", () => {
  it("needs a valid address, and links nobody by it", async () => {
    const t = await tournament();
    expect(await send(t.id, player)).toMatchObject({ status: 400, body: { code: "EMAIL_REQUIRED" } });
    expect(await send(t.id, { ...player, email: "nonsense" })).toMatchObject({ status: 400, body: { code: "EMAIL_REQUIRED" } });
    // The address of an account: the answer says nothing about it, the approval links nothing to it.
    const res = await send(t.id, { ...player, email: "Anna@Example.org" });
    expect(res.status).toBe(201);
    expect(res.body.returning).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain("manageTokenHash");
    const row = await db.registration.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row).toMatchObject({ email: "anna@example.org", registeredByUserId: null });
    expect((await approve(row.id)).userId).toBeNull();
    expect(await db.user.count()).toBe(2);
    // Signed in, the account does not find it among its own either.
    state.userId = anna;
    expect((await visitor(t.id)).own).toEqual([]);
  });

  it("the mailed personal link changes and withdraws, nothing else does", async () => {
    const t = await tournament();
    const { body } = await send(t.id, { ...player, email: "ben@example.org" });
    const token = tokenOf();
    await vi.waitFor(() => expect(state.mails.map((m) => m.to).sort()).toEqual(["ben@example.org", "owner@example.org"]));
    for (const wrong of [undefined, "", "0".repeat(96)]) expect((await change(t.id, body.id, { action: "withdraw", token: wrong })).status).toBe(404);
    // Nor for another tournament.
    expect((await change((await tournament()).id, body.id, { action: "withdraw", token })).status).toBe(404);

    expect(await change(t.id, body.id, { action: "update", token, player: { ...player, club: "SV Neu" } })).toMatchObject({ status: 200, body: { status: "PENDING" } });
    const row = await db.registration.findUniqueOrThrow({ where: { id: body.id } });
    expect(row.playerData).toMatchObject({ name: "Beier, Ben", club: "SV Neu", _addressUnverified: true });

    expect((await change(t.id, body.id, { action: "withdraw", token })).status).toBe(200);
    expect((await db.registration.findUniqueOrThrow({ where: { id: body.id } })).status).toBe("WITHDRAWN");
    expect((await change(t.id, body.id, { action: "withdraw", token })).status).toBe(409);
    await vi.waitFor(() => expect(state.mails.some((m) => m.to === "owner@example.org" && /withdrawn/.test(m.subject))).toBe(true));
    // The place is free again for the same person.
    expect((await send(t.id, { ...player, email: "ben@example.org" })).status).toBe(201);
  });
});

describe("with an account", () => {
  it("uses its address unasked, then registers others", async () => {
    state.userId = anna;
    const t = await tournament();
    expect((await visitor(t.id)).contact).toEqual({ kind: "account", email: "anna@example.org" });
    // A typed address beside the account counts for nothing.
    expect((await send(t.id, { ...player, name: "Account, Anna", email: "else@example.org" })).status).toBe(201);
    expect((await send(t.id, player)).status).toBe(201);
    const rows = await db.registration.findMany({ where: { tournamentId: t.id }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => [r.email, r.registeredByUserId, r.manageTokenHash, (r.playerData as { _registrant: { registrantRelationship: string } })._registrant.registrantRelationship])).toEqual([
      ["anna@example.org", anna, null, "SELF"],
      ["anna@example.org", anna, null, "OTHER"],
    ]);
    expect((await visitor(t.id)).own.map((r: { player: { name: string } }) => r.player.name)).toEqual(["Beier, Ben", "Account, Anna"]);
    // Somebody else's account sees and changes none of it.
    state.userId = owner;
    expect((await visitor(t.id)).own).toEqual([]);
    expect((await change(t.id, rows[0].id, { action: "withdraw" })).status).toBe(404);
  });

  it("fills the form in from its own latest entry, not from a player in its care", async () => {
    state.userId = anna;
    const t = await tournament();
    expect((await visitor(t.id)).prefill).toMatchObject({ name: "Anna Account" });
    const old = await tournament({ status: "COMPLETED" });
    await db.player.create({ data: { name: "Account, Anna", club: "SV Alt", fideId: "123456", tournamentId: old.id, startingRank: 1, userId: anna } });
    await db.player.create({ data: { name: "Kid, Kai", club: "SV Kind", tournamentId: old.id, startingRank: 2, userId: anna, registeredBy: { registrantRelationship: "OTHER" } } });
    expect((await visitor(t.id)).prefill).toMatchObject({ name: "Account, Anna", club: "SV Alt", fideId: "123456" });
  });

  it("an approved entry: the change reaches the player, the withdrawal takes them out", async () => {
    state.userId = anna;
    const t = await tournament();
    const { body } = await send(t.id, { ...player, club: "SV Alt" });
    const approved = await approve(body.id);
    // The arbiter corrected the rating: a change of the club leaves it.
    await db.player.update({ where: { id: approved.id }, data: { ratingNational: 1555 } });
    expect((await change(t.id, body.id, { action: "update", player: { ...player, club: "SV Neu" } })).status).toBe(200);
    expect(await db.player.findUniqueOrThrow({ where: { id: approved.id } })).toMatchObject({ club: "SV Neu", ratingNational: 1555 });
    expect((await change(t.id, body.id, { action: "withdraw" })).status).toBe(200);
    expect(await db.player.findUniqueOrThrow({ where: { id: approved.id } })).toMatchObject({ active: false });
  });

  it("nothing changes after the deadline or the start", async () => {
    state.userId = anna;
    const t = await tournament();
    const { body } = await send(t.id, player);
    for (const data of [{ registrationDeadline: new Date(Date.now() - 1000) }, { registrationDeadline: null, status: "IN_PROGRESS" as const }]) {
      await db.tournament.update({ where: { id: t.id }, data });
      expect((await change(t.id, body.id, { action: "withdraw" })).status).toBe(409);
      expect((await change(t.id, body.id, { action: "update", player })).status).toBe(409);
    }
  });
});

describe("the FIDE ID a tournament demands", () => {
  const demand = () => tournament({ registrationRequiredFields: ["FIDE_ID"] });
  const entry = { ...player, email: "fide@example.org" };

  it("without a list on the server: kept as unchecked, the arbiter told", async () => {
    const t = await demand();
    expect((await send(t.id, entry)).body).toMatchObject({ code: "registrationFieldMissing", field: "FIDE_ID" });
    const { status, body } = await send(t.id, { ...entry, fideId: "4600001" });
    expect([status, body.fideCheck]).toEqual([201, "UNCHECKED"]);
    await vi.waitFor(() => expect(state.mails.find((m) => m.to === "owner@example.org")?.html).toContain("could not be checked"));
  });

  it("unknown: refused; another person: refused; a small difference: noted", async () => {
    await db.ratingList.create({ data: { type: "FIDE_STANDARD", playerCount: 2, entries: { create: [{ name: "Mueller, Joerg", fideId: "4600002" }, { name: "Beier, Ben", fideId: "4600003" }] } } });
    const t = await demand();
    expect(await send(t.id, { ...entry, fideId: "999999999" })).toMatchObject({ status: 400, body: { code: "fideIdUnknown" } });
    expect(await send(t.id, { ...entry, fideId: "4600002" })).toMatchObject({ status: 400, body: { code: "fideIdOtherPerson" } });
    expect(await db.registration.count({ where: { tournamentId: t.id } })).toBe(0);
    expect((await send(t.id, { ...entry, fideId: "4600003" })).body.fideCheck).toBe("OK");
    expect((await send(t.id, { ...entry, name: "Jörg Müller", fideId: "4600002" })).body.fideCheck).toBe("NAME_DIFFERS");
    // Also for a player an account registers.
    state.userId = anna;
    expect((await send(t.id, { ...entry, name: "Neu, Nina", fideId: "999999999", forOther: true })).status).toBe(400);
  });

  it("not demanded: neither asked for nor looked up", async () => {
    const t = await tournament();
    expect((await send(t.id, { ...entry, fideId: "999999999" })).body.fideCheck).toBeNull();
  });
});

describe("the field and its protection", () => {
  it("no second entry of the same person, in whatever spelling", async () => {
    const t = await tournament();
    expect((await send(t.id, { ...player, name: "Müller, Jörg", email: "a@example.org" })).status).toBe(201);
    expect((await send(t.id, { ...player, name: "Joerg Mueller", email: "b@example.org" })).status).toBe(409);
    // At the same moment too.
    const both = await Promise.all([1, 2, 3].map((i) => send(t.id, { ...player, name: "Neu, Nora", email: `c${i}@example.org` })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  });

  it("closed, started, full", async () => {
    const e = { ...player, email: "x@example.org" };
    expect((await send((await tournament({ registrationOpen: false })).id, e)).status).toBe(403);
    expect((await send((await tournament({ status: "IN_PROGRESS" })).id, e)).status).toBe(409);
    const t = await tournament({ registrationMaxPlayers: 1 });
    expect((await send(t.id, e)).status).toBe(201);
    expect(await send(t.id, { ...e, name: "Zweit, Zoe" })).toMatchObject({ status: 409, body: { code: "FULL" } });
  });

  it("the trap field, one mailbox and one address are limited", async () => {
    const t = await tournament();
    expect((await send(t.id, { ...player, email: "bot@example.org", website: "http://spam" })).status).toBe(400);
    expect((await send(t.id, { ...player, email: "bot@example.org", name: "x".repeat(201) })).status).toBe(400);
    const results = [];
    for (let i = 0; i < 12; i++) results.push((await send(t.id, { ...player, name: `Bot, Nr ${"abcdefghijkl"[i]}${i}`, email: "flood@example.org" })).status);
    expect(results.filter((s) => s === 201)).toHaveLength(10);
    expect(results.slice(10)).toEqual([429, 429]);
  });
});
