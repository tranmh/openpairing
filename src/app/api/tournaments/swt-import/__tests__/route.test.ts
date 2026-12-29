import { describe, test, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));
vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/backup", () => ({ healStagesAfterRestore: vi.fn(async () => undefined) }));

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { SWT_MAX_FILE_BYTES } from "@/lib/validations/swt-import";
import { ENTRIES, craft, type EntrySpec } from "@/lib/parsers/swt/__tests__/craft";
import { POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockTransaction = vi.mocked(db.$transaction);

const REAL = join(__dirname, "../../../../../lib/parsers/swt/__tests__/fixtures/real/swisschess");
const EXPECTATIONS = JSON.parse(readFileSync(join(REAL, "expectations.json"), "utf-8")) as Record<
  string,
  { players: number; rounds: number; type: string; status: string; games: number; teams?: number; boardCount?: number }
>;

function buildRequest(
  file: { name: string; bytes: Uint8Array },
  opts: Record<string, string> = {},
): Request {
  const fd = new FormData();
  fd.set("file", new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: "application/octet-stream" }), file.name);
  for (const [k, v] of Object.entries(opts)) fd.set(k, v);
  return new Request("http://localhost/api/tournaments/swt-import", { method: "POST", body: fd });
}

/** A transaction mock that records every create call of the import sink. */
function recordTransaction() {
  const tx = {
    tournament: {
      create: vi.fn().mockResolvedValue({ id: "t1", publicSlug: "imported-swt-tournament" }),
    },
    player: {
      create: vi.fn().mockImplementation(({ data }: { data: { startingRank: number } }) =>
        Promise.resolve({ id: `p${data.startingRank}` }),
      ),
    },
    round: {
      create: vi.fn().mockImplementation(({ data }: { data: { roundNumber: number } }) =>
        Promise.resolve({ id: `r${data.roundNumber}` }),
      ),
    },
    pairing: { create: vi.fn().mockResolvedValue({ id: "pair1" }) },
    tiebreakConfig: { createMany: vi.fn().mockResolvedValue({ count: 3 }) },
  };
  mockTransaction.mockImplementation(async (fn: unknown) => (fn as (t: unknown) => Promise<unknown>)(tx));
  return tx;
}

/** The transaction mock of the team sink (batched rows). */
function recordTeamTransaction() {
  const many = () => ({ createMany: vi.fn().mockImplementation(({ data }: { data: unknown[] }) => Promise.resolve({ count: data.length })) });
  const tx = {
    tournament: {
      create: vi.fn().mockImplementation(({ data }: { data: { type: string; status: string; rounds: number } }) =>
        Promise.resolve({ ...data, id: "t2", publicSlug: "imported-swt-team" }),
      ),
    },
    player: many(),
    team: many(),
    teamMember: many(),
    teamPairing: many(),
    boardPairing: many(),
    pairing: many(),
    round: {
      create: vi.fn().mockImplementation(({ data }: { data: { roundNumber: number } }) =>
        Promise.resolve({ id: `r${data.roundNumber}` }),
      ),
    },
    tiebreakConfig: many(),
  };
  mockTransaction.mockImplementation(async (fn: unknown) => (fn as (t: unknown) => Promise<unknown>)(tx));
  return tx;
}

const TEXT = new TextEncoder().encode("012 Not a SwissChess file\n");

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role: "ARBITER", email: "a@b", name: "A" } as never,
  });
});

describe("POST /api/tournaments/swt-import", () => {
  test("401 unauthenticated", async () => {
    mockRequireAuth.mockResolvedValue({ error: new Response("Unauthorized", { status: 401 }) as never });
    const res = await POST(buildRequest({ name: "t.swt", bytes: craft(ENTRIES, 3) }));
    expect(res.status).toBe(401);
  });

  test.each(["PLAYER", "VIEWER"])("403 %s role", async (role) => {
    mockRequireAuth.mockResolvedValue({
      session: {} as never,
      user: { id: "u1", role, email: "v@b", name: "V" } as never,
    });
    const res = await POST(buildRequest({ name: "t.swt", bytes: craft(ENTRIES, 3) }));
    expect(res.status).toBe(403);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("400 missing file", async () => {
    const req = new Request("http://localhost/api/tournaments/swt-import", {
      method: "POST",
      body: new FormData(),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("missingFile");
  });

  test("413 one byte over the 2 MiB cap; the cap itself is accepted by the size gate", async () => {
    const over = await POST(buildRequest({ name: "big.swt", bytes: new Uint8Array(SWT_MAX_FILE_BYTES + 1) }));
    expect(over.status).toBe(413);
    expect((await over.json()).error).toContain("fileTooLarge");

    // Exactly the cap passes the size gate and fails later, on the content.
    const atCap = await POST(buildRequest({ name: "cap.swt", bytes: new Uint8Array(SWT_MAX_FILE_BYTES) }));
    expect(atCap.status).toBe(400);
    expect((await atCap.json()).error).toContain("invalidSwtFile");
  });

  test("400 invalidOptions with the Zod issues, checked before the file is parsed", async () => {
    const res = await POST(buildRequest({ name: "t.swt", bytes: TEXT }, { typeOverride: "WAM" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("invalidOptions");
    expect(Array.isArray(body.details)).toBe(true);
  });

  test("400 invalidSwtFile for a text file, details = the parse error", async () => {
    const res = await POST(buildRequest({ name: "renamed.swt", bytes: TEXT }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("invalidSwtFile");
    expect(body.details).toMatchObject({ code: "TOO_SHORT", message: expect.any(String) });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("400 invalidSwtFile SIZE_MISMATCH for a truncated real file", async () => {
    const bytes = new Uint8Array(readFileSync(join(REAL, "wjpt-u10.swt")));
    const res = await POST(buildRequest({ name: "cut.swt", bytes: bytes.subarray(0, bytes.length - 100) }));
    expect(res.status).toBe(400);
    expect((await res.json()).details).toMatchObject({ code: "SIZE_MISMATCH" });
  });

  test("400 invalidSwtFile carries the round of a card failure", async () => {
    const es: EntrySpec[] = structuredClone(ENTRIES);
    es[0].cards[0] = { ...es[0].cards[0]!, colour: 7 };
    const res = await POST(buildRequest({ name: "bad.swt", bytes: craft(es, 3) }));
    expect(res.status).toBe(400);
    expect((await res.json()).details).toMatchObject({ code: "BAD_COLOUR", round: 1 });
  });

  test("400 explains the refusal: what was found, where, the file expected, what to do", async () => {
    const es: EntrySpec[] = structuredClone(ENTRIES);
    es[0].cards[0] = { ...es[0].cards[0]!, colour: 7 };
    const res = await POST(buildRequest({ name: "bad.swt", bytes: craft(es, 3) }));
    const body = await res.json();
    expect(body).toMatchObject({ code: "BAD_COLOUR", reason: expect.any(String), expected: expect.any(String), whatToDo: expect.any(String) });
    expect(body.where).toEqual(expect.any(String));
    expect(body.details.context.entries[0]).toMatchObject({ number: 1, name: ENTRIES[0].name });
  });

  test("201 real SwissChess fixture: every player, round and game reaches the sink", async () => {
    const tx = recordTransaction();
    const expected = EXPECTATIONS["wjpt-u10.swt"];
    const bytes = new Uint8Array(readFileSync(join(REAL, "wjpt-u10.swt")));

    const res = await POST(buildRequest({ name: "wjpt-u10.swt", bytes }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ id: "t1", publicSlug: "imported-swt-tournament" });
    expect(Array.isArray(body.warnings)).toBe(true);

    const created = tx.tournament.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      createdById: "u1",
      type: expected.type,
      status: expected.status,
      // The file's mirror: MANUAL_UPLOAD with the file's hash (an update from
      // the file recognises it), no externalRef (the feed sync never looks it up).
      externalSource: "MANUAL_UPLOAD",
      externalRef: null,
      sourceContentHash: createHash("sha256").update(bytes).digest("hex"),
    });
    expect(created.lastSyncedAt).toBeInstanceOf(Date);
    expect(tx.player.create).toHaveBeenCalledTimes(expected.players);
    expect(tx.round.create).toHaveBeenCalledTimes(expected.rounds);
  });

  test("201 crafted file: options reach the parser, cp1252 bytes are decoded, not UTF-8", async () => {
    const tx = recordTransaction();
    const es: EntrySpec[] = structuredClone(ENTRIES);
    es[0].name = "Šmid,€va";

    const res = await POST(
      buildRequest(
        { name: "Crafted Open.swt", bytes: craft(es, 3) },
        { typeOverride: "ROUND_ROBIN", ratedNational: "true" },
      ),
    );
    expect(res.status).toBe(201);

    const created = tx.tournament.create.mock.calls[0][0].data;
    expect(created.type).toBe("ROUND_ROBIN");
    // No title in the header: the upload's file name is the last fallback.
    expect(created.name).toBe("Crafted Open");
    const names = tx.player.create.mock.calls.map((c) => (c[0] as { data: { name: string } }).data.name);
    expect(names).toContain("Šmid,€va");
    expect(names).not.toContain("spielfrei");
  });

  test("201 real SwissChess team fixture: the team sink writes teams, rosters, matches and boards", async () => {
    const tx = recordTeamTransaction();
    const expected = EXPECTATIONS["wvmm-u10.swt"];
    const bytes = new Uint8Array(readFileSync(join(REAL, "wvmm-u10.swt")));

    const res = await POST(buildRequest({ name: "wvmm-u10.swt", bytes }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ id: "t2", publicSlug: "imported-swt-team" });
    // The scoring (2-1-0 match points) is read from the stored team ranks: no TEAM_SCORING_DEFAULTS.
    expect(body.warnings.map((w: { code: string }) => w.code)).toEqual(["INFERRED_TEAM_ENCODING"]);

    expect(tx.tournament.create.mock.calls[0][0].data).toMatchObject({
      createdById: "u1",
      type: "SWISS_TEAM",
      status: "COMPLETED",
      boardCount: expected.boardCount,
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      externalSource: "MANUAL_UPLOAD",
    });
    const count = (m: { createMany: { mock: { calls: unknown[][] } } }) =>
      m.createMany.mock.calls.reduce((n, c) => n + (c[0] as { data: unknown[] }).data.length, 0);
    expect(count(tx.player)).toBe(expected.players);
    expect(count(tx.team)).toBe(expected.teams);
    expect(count(tx.teamMember)).toBe(expected.players);
    expect(tx.round.create).toHaveBeenCalledTimes(expected.rounds);
    expect(count(tx.teamPairing)).toBe(7 * 9);
    expect(count(tx.boardPairing)).toBe(7 * 9 * 4);
    // Individual pairings are not written for a team file.
    expect(tx.pairing.createMany).not.toHaveBeenCalled();
  });

  test.each([
    ["a team file as SWISS", "wvmm-u10.swt", "SWISS"],
    ["an individual file as SWISS_TEAM", "wjpt-u10.swt", "SWISS_TEAM"],
  ])("400 TYPE_OVERRIDE_MISMATCH: %s", async (_label, file, typeOverride) => {
    const bytes = new Uint8Array(readFileSync(join(REAL, file)));
    const res = await POST(buildRequest({ name: file, bytes }, { typeOverride }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("invalidSwtFile");
    expect(body.details).toMatchObject({ code: "TYPE_OVERRIDE_MISMATCH" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("201 a team file with a team override: RR_TEAM", async () => {
    const tx = recordTeamTransaction();
    const bytes = new Uint8Array(readFileSync(join(REAL, "wvmm-u10.swt")));
    const res = await POST(buildRequest({ name: "wvmm-u10.swt", bytes }, { typeOverride: "RR_TEAM" }));
    expect(res.status).toBe(201);
    expect(tx.tournament.create.mock.calls[0][0].data.type).toBe("RR_TEAM");
  });
});
