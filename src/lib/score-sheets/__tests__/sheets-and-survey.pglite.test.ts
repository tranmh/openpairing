/**
 * Score sheets and the survey (docs/plans/score-sheets-dwz-surveys-readability.md):
 * the real routes on a real Prisma client over PGlite; only the session, the
 * portal cookie, the mails and the file store are stubs.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-sheets-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const state = vi.hoisted(() => ({ userId: null as string | null, email: null as string | null, mails: [] as string[], files: new Map<string, Buffer>() }));
vi.mock("@/lib/auth", () => ({ auth: async () => (state.userId ? { user: { id: state.userId, name: "Leitung", role: "ARBITER" } } : null) }));
vi.mock("@/lib/portal-auth", () => ({ getPortalEmail: async () => state.email, getPortalPlayerId: async () => null, getPortalWalkIn: async () => null, getPortalUserId: async () => null }));
vi.mock("@/lib/email", () => ({ sendEmail: async (mail: { html: string }) => (state.mails.push(mail.html), { ok: true }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await vi.importActual<typeof import("next-intl")>("next-intl");
  const messages = (await import("../../../../messages/en.json")).default;
  return { getLocale: async () => "en", getTranslations: async (ns?: string | { namespace?: string }) => createTranslator({ locale: "en", messages, namespace: (typeof ns === "string" ? ns : ns?.namespace) as never }) };
});

vi.mock("@/lib/storage", () => ({
  getStorage: () => ({
    put: async (key: string, body: Buffer) => void state.files.set(key, body),
    get: async (key: string) => (state.files.has(key) ? { body: state.files.get(key)!, contentType: "image/webp" } : null),
    delete: async (key: string) => void state.files.delete(key),
    deletePrefix: async (prefix: string) => { for (const k of [...state.files.keys()]) if (k.startsWith(prefix)) state.files.delete(k); },
  }),
}));

const { db } = await import("@/lib/db");
const sharp = (await import("sharp")).default;
const own = await import("@/app/api/public/tournaments/[slugOrId]/score-sheets/route");
const save = await import("@/app/api/public/tournaments/[slugOrId]/score-sheets/[gameId]/route");
const photos = await import("@/app/api/public/tournaments/[slugOrId]/score-sheets/[gameId]/photos/route");
const read = await import("@/app/api/public/tournaments/[slugOrId]/score-sheets/[gameId]/read/route");
const photo = await import("@/app/api/public/tournaments/[slugOrId]/score-sheets/photos/[photoId]/route");
const arbiterList = await import("@/app/api/tournaments/[id]/score-sheets/route");
const arbiterPhoto = await import("@/app/api/tournaments/[id]/score-sheets/photos/[photoId]/route");
const answer = await import("@/app/api/public/tournaments/[slugOrId]/survey/route");
const survey = await import("@/app/api/tournaments/[id]/survey/route");
const invite = await import("@/app/api/tournaments/[id]/survey/send/route");
const csv = await import("@/app/api/tournaments/[id]/survey/export/route");
const { loadPublishedGames, deleteSheetsOf } = await import("../store");
const { readPlayersToRelink, relinkPlayers } = await import("../relink");
const { surveyKey } = await import("@/lib/survey/store");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

let owner: string, stranger: string, n = 0;
beforeAll(async () => {
  const user = (email: string) => db.user.create({ data: { email, name: email, role: "ARBITER", passwordHash: "x" } });
  owner = (await user("owner@example.org")).id;
  stranger = (await user("stranger@example.org")).id;
});

const NAMES = ["anna", "ben", "carl", "dora", "emil", "fee"];
/** Six players, round 1 paired: anna – ben (won by White), carl – dora. */
async function setup(status: "IN_PROGRESS" | "COMPLETED" = "IN_PROGRESS") {
  const slug = `sheet-${++n}`;
  const t = await db.tournament.create({ data: { name: `Open ${n}`, publicSlug: slug, type: "SWISS", rounds: 5, visibility: "PUBLISHED", status, createdById: owner } });
  const p: Record<string, string> = {};
  for (const [i, name] of NAMES.entries()) p[name] = (await db.player.create({ data: { tournamentId: t.id, name, email: `${name}@example.org`, startingRank: i + 1 } })).id;
  const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "COMPLETED" } });
  const g1 = (await db.pairing.create({ data: { roundId: round.id, boardNumber: 1, whitePlayerId: p.anna, blackPlayerId: p.ben, result: "WHITE_WIN" } })).id;
  await db.pairing.create({ data: { roundId: round.id, boardNumber: 2, whitePlayerId: p.carl, blackPlayerId: p.dora, result: "DRAW" } });
  return { id: t.id, slug, p, g1 };
}
type Event = Awaited<ReturnType<typeof setup>>;

const as = (email: string | null, userId: string | null = null) => void Object.assign(state, { email: email && `${email}@example.org`, userId });
const json = (body?: unknown, method = "POST") => new Request("http://localhost/x", { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const read200 = async (r: Response) => ({ status: r.status, body: await r.json() });
const E4 = ["e4", "e5", "Sf3", "Sc6", "Lb5"].map((text) => ({ text, san: null }));
const put = async (e: Event, who: string | null, body: object, player = "anna") =>
  (as(who), read200(await save.PUT(json({ playerId: e.p[player], gameNo: 1, letters: "de", entries: E4, resultTag: null, publish: false, ...body }, "PUT"), { params: Promise.resolve({ slugOrId: e.slug, gameId: e.g1 }) })));
const upload = async (e: Event, who: string, player = "anna") => {
  as(who);
  const form = new FormData();
  form.set("playerId", e.p[player]);
  form.set("gameNo", "1");
  form.set("file", new File([new Uint8Array(await sharp({ create: { width: 40, height: 60, channels: 3, background: "white" } }).jpeg().toBuffer())], "sheet.jpg", { type: "image/jpeg" }));
  return read200(await photos.POST(new Request("http://localhost/x", { method: "POST", body: form }), { params: Promise.resolve({ slugOrId: e.slug, gameId: e.g1 }) }));
};
const officialResult = async (e: Event) => (await db.pairing.findUniqueOrThrow({ where: { id: e.g1 } })).result;

describe("score sheets", () => {
  it("nothing is public before the player confirms, and the confirmed game can be taken back", async () => {
    const e = await setup();
    expect((await put(e, "anna", {})).status).toBe(200);
    expect(await loadPublishedGames(e.id)).toEqual([]);
    expect((await put(e, "anna", { publish: true })).status).toBe(200);
    const [game] = await loadPublishedGames(e.id);
    expect(game).toMatchObject({ white: "anna", black: "ben", resultTag: "1-0", differs: false });
    expect(game.pgn).toContain("1. e4 e5 2. Nf3 Nc6 3. Bb5");
    await put(e, "anna", {});
    expect(await loadPublishedGames(e.id)).toEqual([]);
  });

  it("an illegible, unsure or illegal move keeps the game from being published, and is stored as it was", async () => {
    const e = await setup();
    for (const bad of [{ text: "", san: null }, { text: "Sf6", san: null, unsure: true }, { text: "Td5", san: null }]) {
      const entries = [{ text: "e4", san: null }, bad, { text: "Sf3", san: null }];
      expect([bad, (await put(e, "anna", { entries, publish: true })).status]).toEqual([bad, 409]);
      const kept = await put(e, "anna", { entries });
      expect(kept.body.sheet.entries[1]).toMatchObject({ text: bad.text });
    }
    expect(await loadPublishedGames(e.id)).toEqual([]);
  });

  it("the official result stays; a difference is named", async () => {
    const e = await setup();
    await put(e, "anna", { resultTag: "0-1", publish: true });
    expect(await loadPublishedGames(e.id)).toMatchObject([{ resultTag: "0-1", official: "1-0", differs: true }]);
    expect(await officialResult(e)).toBe("WHITE_WIN");
  });

  it("only one's own sheet", async () => {
    const e = await setup();
    expect((await put(e, "carl", {})).status).toBe(403);
    expect((await put(e, "carl", {}, "carl")).status).toBe(403);
    expect((await put(e, null, {})).status).toBe(403);
    await put(e, "anna", {});
    as("ben");
    const seen = await read200(await own.GET(json(undefined, "GET"), { params: Promise.resolve({ slugOrId: e.slug }) }));
    expect(JSON.stringify(seen.body)).not.toContain("Lb5");
  });

  it("photos: the player and the arbiter see and delete them, nobody else, also after publishing", async () => {
    const e = await setup();
    const id = (await upload(e, "anna")).body.sheet.photos[0];
    const second = (await upload(e, "anna")).body.sheet.photos[1];
    expect((await upload(e, "ben")).status).toBe(403);
    await put(e, "anna", { publish: true });
    const mine = async (who: string | null, method: "GET" | "DELETE", photoId = id) => (as(who), (await photo[method](json(undefined, method), { params: Promise.resolve({ slugOrId: e.slug, photoId }) })).status);
    const theirs = async (user: string | null, method: "GET" | "DELETE", photoId = id) => (as(null, user), (await arbiterPhoto[method](json(undefined, method), { params: Promise.resolve({ id: e.id, photoId }) })).status);
    expect(await mine("anna", "GET")).toBe(200);
    expect(await theirs(owner, "GET")).toBe(200);
    for (const who of ["ben", "carl", null]) for (const method of ["GET", "DELETE"] as const) expect([who, method, await mine(who, method)]).toEqual([who, method, 404]);
    for (const user of [stranger, null]) expect(await theirs(user, "GET")).toBeGreaterThanOrEqual(401);
    expect(state.files.size).toBe(2);
    expect(await mine("anna", "DELETE")).toBe(200);
    expect(await theirs(owner, "DELETE", second)).toBe(200);
    expect(state.files.size).toBe(0);
    as(null, stranger);
    expect((await arbiterList.GET(json(undefined, "GET"), { params: Promise.resolve({ id: e.id }) })).status).toBeGreaterThanOrEqual(403);
  });

  it("without a reading service the photo is kept and the game is entered by hand", async () => {
    const e = await setup();
    await upload(e, "anna");
    const res = await read.POST(json({ playerId: e.p.anna, gameNo: 1, letters: "de" }), { params: Promise.resolve({ slugOrId: e.slug, gameId: e.g1 }) });
    expect(res.status).toBe(503);
    await deleteSheetsOf(e.id, [e.p.anna]);
    expect([state.files.size, await db.scoreSheet.count({ where: { tournamentId: e.id } })]).toEqual([0, 0]);
  });

  it("a restore gives every row a new id: sheets and participation find their players and games again", async () => {
    const e = await setup("COMPLETED");
    await put(e, "anna", { publish: true });
    const s = await db.survey.create({ data: { tournamentId: e.id, questions: [] } });
    await db.surveyParticipant.create({ data: { surveyId: s.id, playerId: e.p.ben } });
    const fresh: Record<string, string> = {};
    await db.$transaction(async (tx) => {
      const seats = await readPlayersToRelink(tx, e.id);
      await tx.round.deleteMany({ where: { tournamentId: e.id } });
      await tx.player.deleteMany({ where: { tournamentId: e.id } });
      for (const [i, name] of NAMES.entries()) fresh[name] = (await tx.player.create({ data: { tournamentId: e.id, name, startingRank: i + 1 } })).id;
      const round = await tx.round.create({ data: { tournamentId: e.id, roundNumber: 1, status: "COMPLETED" } });
      await tx.pairing.create({ data: { roundId: round.id, boardNumber: 1, whitePlayerId: fresh.anna, blackPlayerId: fresh.ben, result: "WHITE_WIN" } });
      await relinkPlayers(tx, e.id, seats);
    });
    expect(await loadPublishedGames(e.id)).toMatchObject([{ white: "anna", black: "ben" }]);
    expect(await db.surveyParticipant.findMany({ where: { surveyId: s.id } })).toMatchObject([{ playerId: fresh.ben }]);
  });
});

const QUESTIONS = [
  { id: "q1", kind: "stars", text: "Overall?" },
  { id: "q2", kind: "choice", text: "Again?", options: ["Yes", "No"] },
  { id: "q3", kind: "text", text: "Remarks?" },
];
const admin = (e: Event, user: string | null = owner) => (as(null, user), { params: Promise.resolve({ id: e.id }) });
const reply = async (e: Event, who: string, answers: object, how: "app" | "mail" = "app") =>
  (as(how === "app" ? who : null), read200(await answer.POST(json({ playerId: e.p[who], answers, ...(how === "mail" ? { key: surveyKey(e.id, e.p[who]) } : {}) }), { params: Promise.resolve({ slugOrId: e.slug }) })));

describe("the survey", () => {
  it("one anonymous answer per person, results from five on, for the arbiter only", async () => {
    const e = await setup("COMPLETED");
    expect((await survey.PUT(json({ questions: QUESTIONS }, "PUT"), admin(e, stranger))).status).toBeGreaterThanOrEqual(403);
    expect((await survey.PUT(json({ questions: QUESTIONS }, "PUT"), admin(e))).status).toBe(200);
    expect((await reply(e, "anna", { q1: 5, q2: 0, q3: "SECRET" })).status).toBe(200);
    expect((await reply(e, "anna", { q1: 1 })).status).toBe(409);
    expect((await reply(e, "anna", { q1: 1 }, "mail")).status).toBe(409);
    // Nothing answered is an answer too: every question is optional.
    expect((await reply(e, "ben", {}, "mail")).status).toBe(200);
    // Somebody else's name, without their key.
    as("ben");
    expect((await answer.POST(json({ playerId: e.p.carl, answers: {} }), { params: Promise.resolve({ slugOrId: e.slug }) })).status).toBe(403);
    await reply(e, "carl", { q1: 4, q2: 1 });
    await reply(e, "dora", { q1: 3, q2: 0 });

    const load = async () => (await read200(await survey.GET(json(undefined, "GET"), admin(e)))).body.survey;
    expect(await load()).toMatchObject({ answers: 4, results: null });
    expect(JSON.stringify(await load())).not.toContain("SECRET");
    expect((await csv.GET(json(undefined, "GET"), admin(e))).status).toBe(409);

    await reply(e, "emil", { q1: 4 });
    const done = await load();
    expect(done.results).toMatchObject([{ average: 4, counts: [0, 0, 1, 2, 1] }, { counts: [2, 1] }, { texts: ["SECRET"] }]);
    const file = await csv.GET(json(undefined, "GET"), admin(e));
    expect(file.status).toBe(200);
    // Neither the page nor the file names a person or a player's id.
    for (const text of [JSON.stringify(done), await file.text()]) for (const name of NAMES) { expect(text).not.toContain(name); expect(text).not.toContain(e.p[name]); }
    expect((await survey.GET(json(undefined, "GET"), admin(e, stranger))).status).toBeGreaterThanOrEqual(403);
    // In the database: no column of either table leads to the other.
    const s = await db.survey.findUniqueOrThrow({ where: { tournamentId: e.id }, include: { answers: true, participants: true } });
    expect(Object.keys(s.answers[0]).sort()).toEqual(["answers", "id", "surveyId"]);
    expect(Object.keys(s.participants[0]).sort()).toEqual(["playerId", "surveyId"]);
    // After the first answer the questions stay.
    expect((await survey.PUT(json({ questions: QUESTIONS.slice(1) }, "PUT"), admin(e))).status).toBe(409);
  });

  it("opens with the end of the tournament; the mail goes to every participant once", async () => {
    const e = await setup();
    await survey.PUT(json({ questions: QUESTIONS }, "PUT"), admin(e));
    expect((await reply(e, "anna", {})).status).toBe(409);
    expect((await invite.POST(json(), admin(e))).status).toBeGreaterThanOrEqual(400);
    await db.tournament.update({ where: { id: e.id }, data: { status: "COMPLETED" } });
    await reply(e, "anna", {});
    state.mails.length = 0;
    // Anna answered already and is written to all the same: who gets a mail says nothing.
    expect((await read200(await invite.POST(json(), admin(e)))).body).toMatchObject({ sent: 6, failed: 0 });
    expect(state.mails.length).toBe(6);
    expect(state.mails.some((m) => m.includes(encodeURIComponent(surveyKey(e.id, e.p.ben))) || m.includes(surveyKey(e.id, e.p.ben)))).toBe(true);
    expect((await read200(await invite.POST(json(), admin(e)))).body).toMatchObject({ sent: 0, skipped: 6 });
  });
});
