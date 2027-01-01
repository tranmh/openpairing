/**
 * Waiting list, entry fees and receipts (docs/plans/waitlist-fees-nearby-hotels.md):
 * the real routes on a real Prisma client over PGlite; only the session, the
 * portal cookie and the mails are stubs.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-waitlist-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const state = vi.hoisted(() => ({ userId: null as string | null, ip: 1, failTo: "", mails: [] as { to: string; subject: string; html: string }[] }));
vi.mock("@/lib/auth", () => ({ auth: async () => (state.userId ? { user: { id: state.userId, name: "Owner", role: "ARBITER" } } : null) }));
vi.mock("@/lib/portal-auth", () => ({ getPortalEmail: async () => null }));
vi.mock("@/lib/email", () => ({
  sendEmail: async (m: { to: string; subject: string; html: string }) => {
    if (m.to === state.failTo) return { ok: false, error: "refused" };
    state.mails.push(m);
    return { ok: true };
  },
}));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await vi.importActual<typeof import("next-intl")>("next-intl");
  const messages = (await import("../../../../messages/en.json")).default;
  return { getLocale: async () => "en", getTranslations: async (ns?: string | { namespace?: string }) => createTranslator({ locale: "en", messages, namespace: (typeof ns === "string" ? ns : ns?.namespace) as never }) };
});

const { db } = await import("@/lib/db");
const register = (await import("@/app/api/public/tournaments/[slugOrId]/register/route")).POST;
const manage = (await import("@/app/api/public/tournaments/[slugOrId]/registrations/[registrationId]/route")).PATCH;
const waitlistRoute = (await import("@/app/api/tournaments/[id]/waitlist/route")).POST;
const feeRoute = (await import("@/app/api/tournaments/[id]/fees/[playerId]/route")).PATCH;
const receiptRoute = (await import("@/app/api/tournaments/[id]/receipts/[receiptId]/route")).GET;
const { fillFreedPlaces, movedEntry } = await import("../waitlist");
const { buildApprovedPlayerData, parseRegistrationPlayerData, readRegistrationEnvelope } = await import("../approve-player");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

let owner: string, stranger: string;
beforeAll(async () => {
  const user = (email: string, name: string) => db.user.create({ data: { email, name, role: "ARBITER", passwordHash: "x" } });
  owner = (await user("owner@example.org", "Owner")).id;
  stranger = (await user("stranger@example.org", "Stranger")).id;
});
beforeEach(() => void Object.assign(state, { userId: null, failTo: "", mails: [], ip: state.ip + 1 }));

let n = 0;
const tournament = (data: object = {}) => db.tournament.create({ data: { name: `Open ${++n}`, publicSlug: `wait-${n}`, type: "SWISS", rounds: 5, visibility: "PUBLISHED", registrationOpen: true, createdById: owner, ...data } });
const request = (body: unknown, method = "POST") => new Request("http://localhost/x", { method, body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": `10.1.0.${state.ip}` } });
const answer = async (res: Response) => ({ status: res.status, body: await res.json() });
const send = async (slugOrId: string, name: string, more: object = {}) =>
  answer(await register(request({ acceptedPrivacyVersion: "1.0", ratingNational: 0, ratingInternational: 0, name: `${name}, Test`, email: `${name.toLowerCase()}@example.org`, joinWaitlist: true, ...more }), { params: Promise.resolve({ slugOrId }) }));
const arbiter = async (id: string, body: object) => ((state.userId = owner), answer(await waitlistRoute(request(body), { params: Promise.resolve({ id }) })));
const waiting = async (tournamentId: string) => (await db.registration.findMany({ where: { tournamentId, status: "WAITLISTED" }, orderBy: { waitlistPosition: "asc" } })).map((r) => r.email.split("@")[0]);
const inMails = () => state.mails.filter((m) => m.html.includes("manage?token") && /place/i.test(m.subject)).map((m) => m.to.split("@")[0]);
const tokens = new Map<string, string>();
/** A tournament of `max` places with these people in it and these waiting. */
async function full(max: number, names: string[], queue: string[], data: object = {}) {
  const t = await tournament({ registrationMaxPlayers: max, ...data });
  const ids = new Map<string, string>();
  for (const name of [...names, ...queue]) {
    state.ip++;
    const res = await send(t.id, name);
    expect(res.status).toBe(201);
    ids.set(name, res.body.id);
    await vi.waitFor(() => expect(state.mails.some((m) => m.to === `${name.toLowerCase()}@example.org`)).toBe(true));
    tokens.set(res.body.id, /manage\?token=([0-9a-f]+)/.exec(state.mails.find((m) => m.to === `${name.toLowerCase()}@example.org`)!.html)![1]);
  }
  state.mails = [];
  return { t, id: (name: string) => ids.get(name)! };
}
const withdraw = async (slugOrId: string, registrationId: string, token = tokens.get(registrationId)) => answer(await manage(request({ action: "withdraw", token }, "PATCH"), { params: Promise.resolve({ slugOrId, registrationId }) }));

describe("the waiting list", () => {
  it("is joined only by somebody who asked to, and tells the place", async () => {
    const t = await tournament({ registrationMaxPlayers: 1 });
    expect((await send(t.id, "Eins")).body.status).toBe("PENDING");
    expect(await send(t.id, "Zwei", { joinWaitlist: undefined })).toMatchObject({ status: 409, body: { code: "FULL" } });
    expect((await send(t.id, "Zwei")).body).toMatchObject({ status: "WAITLISTED", waitlistPlace: 1 });
    expect((await send(t.id, "Drei")).body).toMatchObject({ status: "WAITLISTED", waitlistPlace: 2 });
  });

  it("two cancellations at once let exactly two people in, each with exactly one mail", async () => {
    const { t, id } = await full(3, ["Anna", "Ben", "Cleo"], ["Dora", "Emil", "Fritz"]);
    expect((await Promise.all([withdraw(t.id, id("Anna")), withdraw(t.id, id("Ben"))])).map((r) => r.status)).toEqual([200, 200]);
    await vi.waitFor(() => expect(inMails()).toHaveLength(2));
    // Nor does calling again let anybody else in.
    await Promise.all([fillFreedPlaces(t.id), fillFreedPlaces(t.id), fillFreedPlaces(t.id)]);
    expect(inMails().sort()).toEqual(["dora", "emil"]);
    expect(await waiting(t.id)).toEqual(["fritz"]);
    expect(await db.registration.count({ where: { tournamentId: t.id, status: "PENDING" } })).toBe(3);
    const rows = await db.registration.findMany({ where: { id: { in: [id("Dora"), id("Emil")] } } });
    expect(rows.map((r) => [r.promotionMail, r.waitlistPosition])).toEqual([["SENT", null], ["SENT", null]]);
  });

  it("the mailed link gives the place back, and the next one gets it", async () => {
    const { t, id } = await full(1, ["Anna"], ["Dora", "Emil"]);
    await withdraw(t.id, id("Anna"));
    await vi.waitFor(() => expect(inMails()).toEqual(["dora"]));
    const token = /manage\?token=([0-9a-f]+)/.exec(state.mails.find((m) => m.to === "dora@example.org")!.html)![1];
    expect((await withdraw(t.id, id("Dora"), token)).status).toBe(200);
    await vi.waitFor(() => expect(inMails()).toEqual(["dora", "emil"]));
    expect((await db.waitlistEvent.findMany({ where: { tournamentId: t.id }, orderBy: { createdAt: "asc" } })).map((e) => `${e.name.split(",")[0]} ${e.kind}`)).toEqual(["Dora JOINED", "Emil JOINED", "Dora PROMOTED", "Emil PROMOTED"]);
  });

  it("registrations and cancellations at the same time never give a place twice", async () => {
    const { t, id } = await full(2, ["Anna", "Ben"], ["Dora"]);
    await Promise.all([withdraw(t.id, id("Anna")), send(t.id, "Gast"), withdraw(t.id, id("Ben")), send(t.id, "Hugo"), send(t.id, "Ida")]);
    await fillFreedPlaces(t.id);
    expect(await db.registration.count({ where: { tournamentId: t.id, status: "PENDING" } })).toBe(2);
    expect(await waiting(t.id)).toHaveLength(2);
    expect((await db.registration.findUniqueOrThrow({ where: { id: id("Dora") } })).status).toBe("PENDING");
  });

  it("nobody new overtakes those who wait", async () => {
    const { t } = await full(1, ["Anna"], ["Dora"]);
    // A place is free, but the one who waits has not been let in yet.
    await db.tournament.update({ where: { id: t.id }, data: { registrationMaxPlayers: 2 } });
    const res = await send(t.id, "Gast");
    expect(res.body.status).toBe("WAITLISTED");
    await fillFreedPlaces(t.id);
    expect(await waiting(t.id)).toEqual(["gast"]);
  });

  it("after the deadline nobody moves up by themselves; the arbiter may let one in while a place is free", async () => {
    const { t, id } = await full(1, ["Anna"], ["Dora", "Emil"]);
    await db.tournament.update({ where: { id: t.id }, data: { registrationDeadline: new Date(Date.now() - 1000) } });
    expect(await arbiter(t.id, { action: "promote", registrationId: id("Emil") })).toMatchObject({ status: 409 });
    await db.registration.update({ where: { id: id("Anna") }, data: { status: "WITHDRAWN" } });
    expect(await fillFreedPlaces(t.id)).toBe(0);
    expect(await waiting(t.id)).toEqual(["dora", "emil"]);
    expect((await arbiter(t.id, { action: "promote", registrationId: id("Emil") })).status).toBe(200);
    expect(await waiting(t.id)).toEqual(["dora"]);
    expect(inMails()).toEqual(["emil"]);
    expect(await db.waitlistEvent.findFirst({ where: { tournamentId: t.id, kind: "PROMOTED_BY_STAFF" } })).toMatchObject({ actor: "Owner", registrationId: id("Emil") });
  });

  it("the arbiter changes the order, not over somebody else's change, and nobody else may", async () => {
    const { t, id } = await full(1, ["Anna"], ["Dora", "Emil", "Fritz"]);
    const ids = [id("Fritz"), id("Dora"), id("Emil")];
    expect((await arbiter(t.id, { action: "order", ids })).status).toBe(200);
    expect(await waiting(t.id)).toEqual(["fritz", "dora", "emil"]);
    expect(await db.waitlistEvent.findFirst({ where: { tournamentId: t.id, kind: "MOVED" } })).toMatchObject({ registrationId: id("Fritz") });
    expect((await arbiter(t.id, { action: "order", ids: ids.slice(1) })).status).toBe(409);
    state.userId = stranger;
    expect((await answer(await waitlistRoute(request({ action: "order", ids }), { params: Promise.resolve({ id: t.id }) }))).status).toBeGreaterThanOrEqual(403);
  });

  it("a failed mail leaves the place given and tells the arbiter", async () => {
    const { t, id } = await full(1, ["Anna"], ["Dora"]);
    state.failTo = "dora@example.org";
    await withdraw(t.id, id("Anna"));
    await vi.waitFor(async () => expect(await db.registration.findUniqueOrThrow({ where: { id: id("Dora") } })).toMatchObject({ status: "PENDING", promotionMail: "FAILED" }));
    await vi.waitFor(() => expect(state.mails.some((m) => m.to === "owner@example.org" && m.html.includes("dora@example.org"))).toBe(true));
    expect(await db.waitlistEvent.count({ where: { tournamentId: t.id, kind: "MAIL_FAILED" } })).toBe(1);
  });
});

it("names the entry that was moved", () => {
  expect(movedEntry(["a", "b", "c"], ["c", "a", "b"])).toBe("c");
  expect(movedEntry(["a", "b", "c"], ["b", "c", "a"])).toBe("a");
  expect(movedEntry(["a", "b"], ["a", "b"])).toBeNull();
});

describe("the entry fee", () => {
  const tiers = [{ kind: "YOUTH", maxAge: 18, price: 15 }, { kind: "EARLY_BIRD", until: "2999-01-01", price: 20 }];
  const priced = { entryFeeAmount: 30, dateFrom: new Date("2999-05-01"), organizer: "SC Test", organizerAddress: "Weg 1\n10115 Berlin" };
  const pay = async (id: string, playerId: string, body: object) => ((state.userId = owner), answer(await feeRoute(request(body, "PATCH"), { params: Promise.resolve({ id, playerId }) })));
  /** What the approval makes of the registration. */
  async function approve(id: string) {
    const r = await db.registration.findUniqueOrThrow({ where: { id } });
    const data = buildApprovedPlayerData(parseRegistrationPlayerData(id, r.playerData), readRegistrationEnvelope(r.playerData), null, { tournamentId: r.tournamentId, defaultFeeStatus: "UNPAID", startingRank: 1, roundsExist: false, email: r.email, fee: { feeAmount: r.feeAmount, feeTier: r.feeTier } } as never);
    return db.player.create({ data });
  }

  it("is the lower price for a young early bird, and stays when the tiers change", async () => {
    const t = await tournament({ ...priced, entryFeeTiers: JSON.stringify(tiers) });
    const { body } = await send(t.id, "Jung", { birthDate: "2990-01-01" });
    await db.tournament.update({ where: { id: t.id }, data: { entryFeeAmount: 99, entryFeeTiers: "[]" } });
    const row = await db.registration.findUniqueOrThrow({ where: { id: body.id } });
    expect([Number(row.feeAmount), row.feeTier]).toEqual([15, tiers[0]]);
    expect((await send(t.id, "Alt", { birthDate: "1980-01-01" })).status).toBe(201);
    expect(Number((await db.registration.findFirstOrThrow({ where: { tournamentId: t.id, email: "alt@example.org" } })).feeAmount)).toBe(99);
  });

  it("no receipt without a confirmed payment; a correction is a cancellation and a new receipt", async () => {
    const t = await tournament(priced);
    const { body } = await send(t.id, "Zahler");
    const player = await approve(body.id);
    const receipts = () => db.receipt.findMany({ where: { playerId: player.id }, orderBy: { number: "asc" } });
    expect((await pay(t.id, player.id, { action: "receipt" })).status).toBe(409);
    expect((await pay(t.id, player.id, { action: "refunded" })).status).toBe(409);
    expect(await receipts()).toEqual([]);

    // Pressed twice at once: one payment, one receipt.
    await Promise.all([pay(t.id, player.id, { action: "paid", method: "CASH" }), pay(t.id, player.id, { action: "paid", method: "CASH" })]);
    expect((await receipts()).map((r) => r.content)).toMatchObject([{ number: expect.stringMatching(/^\d{4}-0001$/), organizer: "SC Test", amount: 30, method: "CASH", player: "Zahler, Test" }]);
    await db.tournament.update({ where: { id: t.id }, data: { organizer: "SC Neu" } });
    expect((await pay(t.id, player.id, { action: "receipt" })).body.receipt).toBe("issued");
    const all = await receipts();
    expect(all.map((r) => [r.number, r.kind, (r.content as { organizer: string }).organizer])).toEqual([[1, "RECEIPT", "SC Test"], [2, "CANCELLATION", "SC Test"], [3, "RECEIPT", "SC Neu"]]);
    expect(all[1].cancelsId).toBe(all[0].id);
    await expect(db.receipt.update({ where: { id: all[0].id }, data: { number: 9 } })).rejects.toThrow();

    // Refunded: the receipt is taken back, none is left.
    expect((await pay(t.id, player.id, { action: "refunded" })).status).toBe(200);
    expect((await receipts()).map((r) => r.kind)).toEqual(["RECEIPT", "CANCELLATION", "RECEIPT", "CANCELLATION"]);
    const pdf = await receiptRoute(new Request("http://localhost/x"), { params: Promise.resolve({ id: t.id, receiptId: all[2].id }) });
    expect([pdf.status, pdf.headers.get("content-type")]).toEqual([200, "application/pdf"]);
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("payments at the same moment get numbers without a gap; without an address there is none", async () => {
    const t = await tournament(priced);
    const players = await Promise.all([1, 2, 3, 4].map((i) => db.player.create({ data: { tournamentId: t.id, name: `P${i}`, startingRank: i } })));
    const before = (await db.receiptCounter.findFirstOrThrow()).last;
    await Promise.all(players.map((p) => pay(t.id, p.id, { action: "paid", method: "TRANSFER" })));
    expect((await db.receipt.findMany({ where: { tournamentId: t.id } })).map((r) => r.number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4].map((i) => before + i));
    const none = await tournament({ ...priced, organizerAddress: null });
    const p = await db.player.create({ data: { tournamentId: none.id, name: "Ohne", startingRank: 1 } });
    expect((await pay(none.id, p.id, { action: "paid", method: "CASH" })).body.receipt).toBe("noOrganizer");
    expect(await db.receipt.count({ where: { tournamentId: none.id } })).toBe(0);
    state.userId = stranger;
    expect((await feeRoute(request({ action: "open" }, "PATCH"), { params: Promise.resolve({ id: t.id, playerId: players[0].id }) })).status).toBeGreaterThanOrEqual(403);
  });
});
