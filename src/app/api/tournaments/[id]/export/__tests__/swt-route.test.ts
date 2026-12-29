// src/app/api/tournaments/[id]/export/__tests__/swt-route.test.ts
import { describe, test, expect, vi, beforeEach } from "vitest";
import JSZip from "jszip";
import { parseSwt, type SwtParseResult } from "@/lib/parsers/swt";

/**
 * `GET /api/tournaments/[id]/export/swt` (docs/plans/swt-team-and-export.md,
 * Phase 5). The exporter runs for real: every downloaded file is parsed back
 * with `parseSwt` and compared with the mocked rows (the round trip).
 */

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns}.${key}`),
}));
const requireTournamentReadAccess = vi.fn();
const requireTournamentAccess = vi.fn();
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: (...a: unknown[]) => requireTournamentReadAccess(...a),
  requireTournamentAccess: (...a: unknown[]) => requireTournamentAccess(...a),
}));

const tournamentFindUnique = vi.fn();
const stageFindMany = vi.fn();
const stageSlotFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: { findMany: (...a: unknown[]) => stageFindMany(...a) },
    stageSlot: { findMany: (...a: unknown[]) => stageSlotFindMany(...a) },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/export/swt/route";

const params = Promise.resolve({ id: "t1" });
function req(query = "") {
  return new Request(`https://x/api/tournaments/t1/export/swt${query}`);
}

function player(n: number, over: Record<string, unknown> = {}) {
  return {
    id: `p${n}`,
    name: `Spieler${n}, Max`,
    startingRank: n,
    club: `SC Club ${n}`,
    ratingNational: 1500 + n,
    ratingInternational: 1600 + n,
    fideId: null,
    nationalId: null,
    pkz: null,
    birthDate: null,
    federation: "GER",
    sex: "M",
    title: null,
    active: true,
    group: null,
    ...over,
  };
}

type Game = [string, string | null, string];
function round(n: number, games: Game[], over: Record<string, unknown> = {}) {
  return {
    roundNumber: n,
    status: "COMPLETED",
    wamPhase: null,
    pairingSystem: null,
    stageId: null,
    pairings: games.map(([w, b, result], i) => ({ boardNumber: i + 1, whitePlayerId: w, blackPlayerId: b, result })),
    teamPairings: [],
    ...over,
  };
}

function tournament(over: Record<string, unknown> = {}) {
  return {
    id: "t1",
    name: "Stadtmeisterschaft Süd",
    type: "SWISS",
    location: "Stuttgart",
    federation: "GER",
    chiefArbiter: null,
    deputyChiefArbiter: null,
    dateFrom: new Date("2026-05-01T00:00:00Z"),
    dateTo: new Date("2026-05-03T00:00:00Z"),
    timeControl: "90 min",
    rounds: 3,
    boardCount: null,
    players: [player(1), player(2), player(3), player(4, { active: false })],
    roundsList: [round(1, [["p1", "p3", "WHITE_WIN"], ["p4", "p2", "DRAW"]]), round(2, [["p2", "p1", "BLACK_WIN"], ["p3", null, "BYE"]])],
    teams: [],
    teamPenalties: [],
    ...over,
  };
}

const SINGLE = { id: "s0", name: "Turnier", pairingSystem: "SWISS", index: 0, rounds: 3 };

beforeEach(() => {
  vi.clearAllMocks();
  requireTournamentReadAccess.mockResolvedValue({ tournament: { id: "t1" }, permission: "READ_ONLY" });
  tournamentFindUnique.mockResolvedValue(tournament());
  stageFindMany.mockResolvedValue([SINGLE]);
  stageSlotFindMany.mockResolvedValue([]);
});

async function bytesOf(res: Response): Promise<Uint8Array> {
  return new Uint8Array(await res.arrayBuffer());
}

function parsed(bytes: Uint8Array): Extract<SwtParseResult, { ok: true }> {
  const p = parseSwt(bytes);
  if (!p.ok) throw new Error(p.error.message);
  return p;
}

function individual(bytes: Uint8Array) {
  const p = parsed(bytes);
  if (p.kind !== "individual") throw new Error("individual file expected");
  return p.input;
}

/** "white-black result" per board, by pairing number. */
function games(rounds: { pairings: { whitePairingNumber: number; blackPairingNumber: number | null; result: string }[] }[]) {
  return rounds.map((r) => r.pairings.map((p) => `${p.whitePairingNumber}-${p.blackPairingNumber ?? "-"} ${p.result}`));
}

describe("access", () => {
  test("a read-only co-arbiter may download (requireTournamentReadAccess, never the mutation guard)", async () => {
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    expect(requireTournamentReadAccess).toHaveBeenCalledWith("t1");
    expect(requireTournamentAccess).not.toHaveBeenCalled();
  });

  test("a refused guard answers its own response", async () => {
    requireTournamentReadAccess.mockResolvedValue({ error: new Response("nope", { status: 403 }) });
    const res = await GET(req(), { params });
    expect(res.status).toBe(403);
    expect(tournamentFindUnique).not.toHaveBeenCalled();
  });

  test("an unknown tournament is a 404", async () => {
    tournamentFindUnique.mockResolvedValue(null);
    const res = await GET(req(), { params });
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("apiError.tournamentNotFound");
  });
});

describe("individual tournaments", () => {
  test("Swiss: one .swt that parses back to the players and every round", async () => {
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="stadtmeisterschaft-sued.swt"');
    const input = individual(await bytesOf(res));
    expect(input.tournament).toMatchObject({ type: "SWISS", name: "Stadtmeisterschaft Süd", rounds: 3 });
    expect(input.players.map((p) => [p.name, p.club, p.ratingNational, p.ratingInternational, p.active ?? true])).toEqual([
      ["Spieler1, Max", "SC Club 1", 1501, 1601, true],
      ["Spieler2, Max", "SC Club 2", 1502, 1602, true],
      ["Spieler3, Max", "SC Club 3", 1503, 1603, true],
      ["Spieler4, Max", "SC Club 4", 1504, 1604, false],
    ]);
    expect(games(input.rounds)).toEqual([
      ["1-3 WHITE_WIN", "4-2 DRAW"],
      ["2-1 BLACK_WIN", "3-- BYE"],
    ]);
  });

  test("the query loads withdrawn players and rounds of every status", async () => {
    await GET(req(), { params });
    const query = tournamentFindUnique.mock.calls[0]![0] as {
      select: { players: { where?: unknown; select: Record<string, unknown> }; roundsList: { where?: unknown } };
    };
    expect(query.select.players.where).toBeUndefined();
    expect(query.select.players.select.active).toBe(true);
    expect(query.select.roundsList.where).toBeUndefined();
  });

  test("an in-progress tournament exports its open round (no result yet)", async () => {
    tournamentFindUnique.mockResolvedValue(
      tournament({
        roundsList: [
          round(1, [["p1", "p3", "WHITE_WIN"], ["p4", "p2", "DRAW"]]),
          round(2, [["p2", "p1", "NOT_PLAYED"], ["p3", null, "BYE"]], { status: "PAIRED" }),
          round(3, [], { status: "PENDING" }),
        ],
      }),
    );
    const input = individual(await bytesOf(await GET(req(), { params })));
    expect(input.inferredStatus).toBe("IN_PROGRESS");
    expect(input.rounds.map((r) => r.status)).toEqual(["COMPLETED", expect.not.stringMatching(/^COMPLETED$/)]);
    expect(games(input.rounds)[1][0]).toBe("2-1 NOT_PLAYED");
  });

  test("round robin: the file is a round robin", async () => {
    tournamentFindUnique.mockResolvedValue(
      tournament({ type: "ROUND_ROBIN", players: [player(1), player(2), player(3), player(4)] }),
    );
    const input = individual(await bytesOf(await GET(req(), { params })));
    expect(input.tournament.type).toBe("ROUND_ROBIN");
    expect(input.players).toHaveLength(4);
  });

  test("a non-Latin name falls back to tournament.swt", async () => {
    tournamentFindUnique.mockResolvedValue(tournament({ name: "Турнир" }));
    const res = await GET(req(), { params });
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="tournament.swt"');
  });

  test("`group` on a non-WAM tournament is a 400 (never a silently different file)", async () => {
    const res = await GET(req("?group=A"), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.swtExportGroupNotFound");
  });

  test("no players: nothing to export", async () => {
    tournamentFindUnique.mockResolvedValue(tournament({ players: [], roundsList: [] }));
    const res = await GET(req(), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.swtExportNothingToExport");
  });
});

describe("refused types", () => {
  for (const type of ["KNOCKOUT", "KNOCKOUT_TEAM"]) {
    test(`${type} is a plain-text 400`, async () => {
      tournamentFindUnique.mockResolvedValue(tournament({ type, roundsList: [] }));
      stageFindMany.mockResolvedValue([{ ...SINGLE, pairingSystem: type }]);
      const res = await GET(req(), { params });
      expect(res.status).toBe(400);
      expect(await res.text()).toBe("apiError.swtExportTypeUnsupported");
    });
  }

  test("a layout limit the exporter refuses: the translated message and the exporter's detail", async () => {
    tournamentFindUnique.mockResolvedValue(
      tournament({
        roundsList: [round(1, [["p1", "p9", "WHITE_WIN"]])],
      }),
    );
    const res = await GET(req(), { params });
    expect(res.status).toBe(400);
    const body = await res.text();
    expect(body.split("\n")[0]).toBe("apiError.swtExportTypeUnsupported");
    expect(body).toMatch(/not in the export/);
  });
});

describe("team tournaments", () => {
  const teamPlayers = [1, 2, 3, 4, 5].map((n) => player(n));
  const teams = [
    { id: "A", name: "SC Alpha", startingRank: 1, members: [{ playerId: "p1", boardNumber: 1 }, { playerId: "p2", boardNumber: 2 }, { playerId: "p5", boardNumber: 3 }] },
    { id: "B", name: "SV Beta", startingRank: 2, members: [{ playerId: "p3", boardNumber: 1 }, { playerId: "p4", boardNumber: 2 }] },
  ];
  const teamRound = (n: number, status: string, results: [string, string]) => ({
    ...round(n, [], { status }),
    teamPairings: [
      {
        matchNumber: 1,
        homeTeamId: n === 1 ? "A" : "B",
        awayTeamId: n === 1 ? "B" : "A",
        boardPairings:
          n === 1
            ? [
                { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p3", result: results[0], whiteIsHome: true },
                { boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p2", result: results[1], whiteIsHome: false },
              ]
            : [
                { boardNumber: 1, whitePlayerId: "p3", blackPlayerId: "p1", result: results[0], whiteIsHome: true },
                { boardNumber: 2, whitePlayerId: "p5", blackPlayerId: "p4", result: results[1], whiteIsHome: false },
              ],
      },
    ],
  });

  test("Swiss team: a team file with the teams, rosters and board results (open round included)", async () => {
    tournamentFindUnique.mockResolvedValue(
      tournament({
        type: "SWISS_TEAM",
        boardCount: 2,
        players: teamPlayers,
        teams,
        roundsList: [teamRound(1, "COMPLETED", ["WHITE_WIN", "DRAW"]), teamRound(2, "PAIRED", ["NOT_PLAYED", "NOT_PLAYED"])],
      }),
    );
    stageFindMany.mockResolvedValue([{ ...SINGLE, pairingSystem: "SWISS_TEAM" }]);
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    const p = parsed(await bytesOf(res));
    if (p.kind !== "team") throw new Error("team file expected");
    expect(p.input.tournament).toMatchObject({ type: "SWISS_TEAM", boardCount: 2 });
    expect(p.input.inferredStatus).toBe("IN_PROGRESS");
    expect(p.input.teams.map((t) => [t.name, t.members.length])).toEqual([
      ["SC Alpha", 3],
      ["SV Beta", 2],
    ]);
    expect(p.input.rounds).toHaveLength(2);
    const r1 = p.input.rounds[0].matches[0];
    expect([r1.homeTeam, r1.awayTeam]).toEqual([1, 2]);
    expect(r1.boards.map((b) => [b.whitePairingNumber, b.blackPairingNumber, b.result, b.whiteIsHome])).toEqual([
      [1, 3, "WHITE_WIN", true],
      [4, 2, "DRAW", false],
    ]);
    expect(p.input.rounds[1].matches[0].boards.map((b) => b.result)).toEqual(["NOT_PLAYED", "NOT_PLAYED"]);
  });

  test("a team tournament without teams: nothing to export", async () => {
    tournamentFindUnique.mockResolvedValue(tournament({ type: "RR_TEAM", boardCount: 2, players: teamPlayers, teams: [], roundsList: [] }));
    const res = await GET(req(), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.swtExportNothingToExport");
  });
});

describe("WAM", () => {
  const wamPlayers = [
    player(1, { group: "Gruppe 1" }),
    player(2, { group: "Gruppe 1" }),
    player(3, { group: "Gruppe 2" }),
    player(4, { group: "Gruppe 2" }),
  ];
  const wam = () =>
    tournament({
      name: "WAM 2026",
      type: "WAM",
      players: wamPlayers,
      roundsList: [
        round(1, [["p1", "p2", "DRAW"], ["p3", "p4", "WHITE_WIN"]], { wamPhase: "GROUP" }),
        round(2, [["p1", "p3", "WHITE_WIN"]], { wamPhase: "FINAL" }),
      ],
    });

  beforeEach(() => {
    tournamentFindUnique.mockResolvedValue(wam());
    stageFindMany.mockResolvedValue([{ ...SINGLE, pairingSystem: "WAM" }]);
  });

  test("without `group`: a zip with one .swt per group, each a round robin of its group", async () => {
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/zip");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="wam-2026-swt.zip"');
    const zip = await JSZip.loadAsync(await bytesOf(res));
    const names = Object.keys(zip.files).sort();
    expect(names).toEqual(["WAM_2026-Gruppe_1.swt", "WAM_2026-Gruppe_2.swt"]);
    const g2 = individual(await zip.file("WAM_2026-Gruppe_2.swt")!.async("uint8array"));
    expect(g2.tournament).toMatchObject({ type: "ROUND_ROBIN", name: "WAM 2026 - Gruppe 2" });
    expect(g2.players.map((p) => p.name)).toEqual(["Spieler3, Max", "Spieler4, Max"]);
    expect(games(g2.rounds)).toEqual([["1-2 WHITE_WIN"]]);
  });

  test("`group=<name>`: that group's single file", async () => {
    const res = await GET(req("?group=Gruppe%201"), { params });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="wam-2026-gruppe-1.swt"');
    const g1 = individual(await bytesOf(res));
    expect(g1.tournament.name).toBe("WAM 2026 - Gruppe 1");
    expect(games(g1.rounds)).toEqual([["1-2 DRAW"]]);
  });

  test("a WAM whose groups are not drawn yet: nothing to export", async () => {
    tournamentFindUnique.mockResolvedValue(
      tournament({ type: "WAM", players: wamPlayers.map((p) => ({ ...p, group: null })), roundsList: [] }),
    );
    const res = await GET(req(), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.swtExportNothingToExport");
  });

  test("an unknown group is a 400", async () => {
    const res = await GET(req("?group=Gruppe%209"), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.swtExportGroupNotFound");
  });

  test("`check=1` lists every group file with its notes, without the bytes", async () => {
    const res = await GET(req("?check=1"), { params });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { files: { fileName: string; group?: string; notes: { code: string }[]; bytes?: unknown }[] };
    expect(body.files.map((f) => [f.fileName, f.group])).toEqual([
      ["WAM_2026-Gruppe_1.swt", "Gruppe 1"],
      ["WAM_2026-Gruppe_2.swt", "Gruppe 2"],
    ]);
    for (const f of body.files) {
      expect(f.bytes).toBeUndefined();
      expect(f.notes.map((n) => n.code)).toContain("UNPROVEN_FIELDS");
    }
  });
});

// A9 (WAM knockout on stages): the WAM stage 0 of a WAM → knockout pipeline
// exports its groups, from its own rounds — the knockout's games are no
// group games.
describe("WAM stage 0 of a WAM → knockout pipeline", () => {
  const players = [
    player(1, { group: "Gruppe 1" }),
    player(2, { group: "Gruppe 1" }),
    player(3, { group: "Gruppe 2" }),
    player(4, { group: "Gruppe 2" }),
  ];
  beforeEach(() => {
    tournamentFindUnique.mockResolvedValue(
      tournament({
        name: "WAM 2026",
        type: "WAM",
        players,
        roundsList: [
          round(1, [["p1", "p2", "DRAW"], ["p3", "p4", "WHITE_WIN"]], { wamPhase: "GROUP", stageId: "s0" }),
          // The knockout final, between two players of group 1.
          round(2, [["p2", "p1", "WHITE_WIN"]], { stageId: "s1", pairingSystem: "KNOCKOUT" }),
        ],
      }),
    );
    stageFindMany.mockResolvedValue([
      { id: "s0", name: "Gruppen", pairingSystem: "WAM", index: 0, rounds: 1 },
      { id: "s1", name: "Endrunde", pairingSystem: "KNOCKOUT", index: 1, rounds: 0 },
    ]);
  });

  test("?stageId= of the WAM stage: a zip of the group files, the group rounds only", async () => {
    const res = await GET(req("?stageId=s0"), { params });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/zip");
    const zip = await JSZip.loadAsync(await bytesOf(res));
    const g1 = individual(await zip.file(Object.keys(zip.files).sort()[0])!.async("uint8array"));
    expect(games(g1.rounds)).toEqual([["1-2 DRAW"]]);
  });

  test("the knockout stage is still not exportable", async () => {
    const res = await GET(req("?stageId=s1"), { params });
    expect(await res.text()).toBe("apiError.swtExportStageNotExportable");
  });
});

describe("check mode", () => {
  test("`check=1` answers JSON notes for the one file", async () => {
    const res = await GET(req("?check=1"), { params });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { files: { fileName: string; group?: string; notes: { code: string; message: string }[] }[] };
    expect(body.files).toHaveLength(1);
    expect(body.files[0].fileName).toBe("Stadtmeisterschaft_Sued.swt");
    expect(body.files[0]).not.toHaveProperty("group");
    expect(body.files[0].notes.map((n) => n.code)).toContain("UNPROVEN_FIELDS");
  });

  test("any other `check` value downloads the file", async () => {
    const res = await GET(req("?check=0"), { params });
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream");
  });
});

describe("pipelines", () => {
  const QUALIFIER = { id: "s0", name: "Vorrunde", pairingSystem: "SWISS", index: 0, rounds: 2 };
  const FINAL_RR = { id: "s1", name: "Finale A", pairingSystem: "ROUND_ROBIN", index: 1, rounds: 3 };
  const BRACKET = { id: "s2", name: "Endrunde", pairingSystem: "KNOCKOUT", index: 2, rounds: 0 };
  const pipeline = () =>
    tournament({
      rounds: 7,
      roundsList: [
        round(1, [["p1", "p3", "WHITE_WIN"], ["p4", "p2", "DRAW"]], { stageId: "s0" }),
        round(2, [["p2", "p1", "BLACK_WIN"], ["p3", "p4", "DRAW"]], { stageId: "s0" }),
        round(3, [["p1", "p2", "DRAW"]], { stageId: "s1" }),
        round(4, [["p2", "p1", "WHITE_WIN"]], { stageId: "s1", status: "PAIRED" }),
      ],
    });

  beforeEach(() => {
    tournamentFindUnique.mockResolvedValue(pipeline());
    stageFindMany.mockResolvedValue([QUALIFIER, FINAL_RR, BRACKET]);
  });

  test("without stageId: 400 stage required", async () => {
    const res = await GET(req(), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.swtExportStageRequired");
  });

  test("an unknown stageId: 400 stage not found (also on a single-stage tournament)", async () => {
    expect(await (await GET(req("?stageId=nope"), { params })).text()).toBe("apiError.swtExportStageNotFound");
    stageFindMany.mockResolvedValue([SINGLE]);
    const res = await GET(req("?stageId=nope"), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.swtExportStageNotFound");
  });

  test("a malformed stageId: 400 stage invalid", async () => {
    const res = await GET(req(`?stageId=${"x".repeat(65)}`), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.swtExportStageInvalid");
  });

  test("a knockout stage is not exportable", async () => {
    const res = await GET(req("?stageId=s2"), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.swtExportStageNotExportable");
  });

  test("stage 0: the whole field, its own rounds, the stage name in title and file name", async () => {
    const res = await GET(req("?stageId=s0"), { params });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="stadtmeisterschaft-sued-vorrunde.swt"');
    const input = individual(await bytesOf(res));
    expect(input.tournament).toMatchObject({ type: "SWISS", name: "Stadtmeisterschaft Süd - Vorrunde", rounds: 2 });
    expect(input.players).toHaveLength(4);
    expect(games(input.rounds)).toEqual([
      ["1-3 WHITE_WIN", "4-2 DRAW"],
      ["2-1 BLACK_WIN", "3-4 DRAW"],
    ]);
    expect(stageSlotFindMany).not.toHaveBeenCalled();
  });

  test("a later stage: its frozen roster, rounds renumbered from 1 (open round included), its own planned rounds", async () => {
    stageSlotFindMany.mockResolvedValue([
      { playerId: "p1", teamId: null },
      { playerId: "p2", teamId: null },
    ]);
    const res = await GET(req("?stageId=s1"), { params });
    expect(res.status).toBe(200);
    const input = individual(await bytesOf(res));
    expect(input.tournament).toMatchObject({ type: "ROUND_ROBIN", name: "Stadtmeisterschaft Süd - Finale A", rounds: 3 });
    expect(input.players.map((p) => p.name)).toEqual(["Spieler1, Max", "Spieler2, Max"]);
    expect(input.rounds.map((r) => r.roundNumber)).toEqual([1, 2]);
    expect(games(input.rounds)).toEqual([["1-2 DRAW"], ["2-1 WHITE_WIN"]]);
  });
});

/**
 * The stage scope of a stage file (docs/plans/entropy-refactoring-round-2.md,
 * Issue 5): stage 0 keeps the whole field, a later stage its StageSlot roster
 * read by the stage's kind, and a later stage whose roster comes out empty the
 * whole field again (never an empty file). The route never reads StageGroups
 * (the db mock has no `stageGroup`): a grouped stage exports one file across
 * its groups.
 */
describe("pipelines — the stage scope", () => {
  const QUALIFIER = { id: "s0", name: "Vorrunde", pairingSystem: "SWISS", index: 0, rounds: 2 };
  const FINAL_RR = { id: "s1", name: "Finale A", pairingSystem: "ROUND_ROBIN", index: 1, rounds: 3 };
  const pipeline = () =>
    tournament({
      rounds: 5,
      roundsList: [
        round(1, [["p1", "p3", "WHITE_WIN"], ["p4", "p2", "DRAW"]], { stageId: "s0" }),
        round(2, [["p2", "p1", "BLACK_WIN"], ["p3", "p4", "DRAW"]], { stageId: "s0" }),
        round(3, [["p1", "p2", "DRAW"]], { stageId: "s1" }),
      ],
    });
  const names = (input: ReturnType<typeof individual>) => input.players.map((p) => p.name);

  beforeEach(() => {
    tournamentFindUnique.mockResolvedValue(pipeline());
    stageFindMany.mockResolvedValue([QUALIFIER, FINAL_RR]);
  });

  test("a later stage with an EMPTY roster: the whole field (withdrawn p4 included)", async () => {
    stageSlotFindMany.mockResolvedValue([]);
    const res = await GET(req("?stageId=s1"), { params });
    expect(res.status).toBe(200);
    expect(names(individual(await bytesOf(res)))).toEqual([
      "Spieler1, Max",
      "Spieler2, Max",
      "Spieler3, Max",
      "Spieler4, Max",
    ]);
    expect(stageSlotFindMany).toHaveBeenCalledWith({
      where: { stageId: "s1" },
      orderBy: { seed: "asc" },
      select: { playerId: true, teamId: true },
    });
  });

  test("a grouped later stage: one file across the groups (the slots of every group)", async () => {
    stageSlotFindMany.mockResolvedValue([
      { playerId: "p1", teamId: null, groupId: "gA" },
      { playerId: "p2", teamId: null, groupId: "gA" },
      { playerId: "p3", teamId: null, groupId: "gB" },
    ]);
    const res = await GET(req("?stageId=s1"), { params });
    expect(res.status).toBe(200);
    expect(names(individual(await bytesOf(res)))).toEqual(["Spieler1, Max", "Spieler2, Max", "Spieler3, Max"]);
  });

  test("an individual stage reads player ids: a team-only and an empty slot are dropped, a both-ids slot counts as its player", async () => {
    stageSlotFindMany.mockResolvedValue([
      { playerId: "p1", teamId: null },
      { playerId: null, teamId: "A" },
      { playerId: null, teamId: null },
      { playerId: "p2", teamId: "B" },
    ]);
    const res = await GET(req("?stageId=s1"), { params });
    expect(names(individual(await bytesOf(res)))).toEqual(["Spieler1, Max", "Spieler2, Max"]);
  });

  test("an individual stage whose slots carry only team ids: the roster is empty, so the whole field", async () => {
    stageSlotFindMany.mockResolvedValue([{ playerId: null, teamId: "A" }]);
    const res = await GET(req("?stageId=s1"), { params });
    expect(names(individual(await bytesOf(res)))).toHaveLength(4);
  });

  describe("a team stage", () => {
    const teamPlayers = [1, 2, 3, 4, 5, 6].map((n) => player(n));
    const teams = [
      { id: "A", name: "SC Alpha", startingRank: 1, members: [{ playerId: "p1", boardNumber: 1 }, { playerId: "p2", boardNumber: 2 }] },
      { id: "B", name: "SV Beta", startingRank: 2, members: [{ playerId: "p3", boardNumber: 1 }, { playerId: "p4", boardNumber: 2 }] },
      { id: "C", name: "SF Gamma", startingRank: 3, members: [{ playerId: "p5", boardNumber: 1 }, { playerId: "p6", boardNumber: 2 }] },
    ];
    const TEAM_QUALIFIER = { ...QUALIFIER, pairingSystem: "SWISS_TEAM" };
    const TEAM_FINAL = { ...FINAL_RR, pairingSystem: "RR_TEAM" };

    function teamFile(bytes: Uint8Array) {
      const p = parsed(bytes);
      if (p.kind !== "team") throw new Error("team file expected");
      return p.input;
    }

    beforeEach(() => {
      tournamentFindUnique.mockResolvedValue(
        tournament({ type: "SWISS_TEAM", boardCount: 2, players: teamPlayers, teams, roundsList: [] }),
      );
      stageFindMany.mockResolvedValue([TEAM_QUALIFIER, TEAM_FINAL]);
    });

    test("with a roster: its teams and only their members", async () => {
      stageSlotFindMany.mockResolvedValue([
        { playerId: null, teamId: "A" },
        { playerId: null, teamId: "C" },
      ]);
      const res = await GET(req("?stageId=s1"), { params });
      expect(res.status).toBe(200);
      const input = teamFile(await bytesOf(res));
      expect(input.tournament).toMatchObject({ type: "RR_TEAM" });
      const nameOf = (n: number) => input.players.find((p) => p.pairingNumber === n)?.name;
      expect(input.teams.map((t) => [t.name, t.members.map(nameOf)])).toEqual([
        ["SC Alpha", ["Spieler1, Max", "Spieler2, Max"]],
        ["SF Gamma", ["Spieler5, Max", "Spieler6, Max"]],
      ]);
    });

    test("with an EMPTY roster: every team", async () => {
      stageSlotFindMany.mockResolvedValue([]);
      const res = await GET(req("?stageId=s1"), { params });
      expect(teamFile(await bytesOf(res)).teams.map((t) => t.name)).toEqual(["SC Alpha", "SV Beta", "SF Gamma"]);
    });

    test("reads team ids: a player-only and an empty slot are dropped, a both-ids slot counts as its team", async () => {
      stageSlotFindMany.mockResolvedValue([
        { playerId: "p1", teamId: null },
        { playerId: null, teamId: null },
        { playerId: "p3", teamId: "B" },
      ]);
      const res = await GET(req("?stageId=s1"), { params });
      expect(teamFile(await bytesOf(res)).teams.map((t) => t.name)).toEqual(["SV Beta"]);
    });

    test("whose slots carry only player ids: the roster is empty, so every team", async () => {
      stageSlotFindMany.mockResolvedValue([{ playerId: "p1", teamId: null }]);
      const res = await GET(req("?stageId=s1"), { params });
      expect(teamFile(await bytesOf(res)).teams).toHaveLength(3);
    });

    test("stage 0: every team, the slots never read", async () => {
      const res = await GET(req("?stageId=s0"), { params });
      expect(teamFile(await bytesOf(res)).teams).toHaveLength(3);
      expect(stageSlotFindMany).not.toHaveBeenCalled();
    });
  });
});
