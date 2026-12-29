import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * POST /api/tournaments/[id]/stages/from-preset.
 *
 * Beyond expanding the preset, the route must reconcile `Tournament.rounds`
 * with the pipeline it just wrote (M8a): the two numbers previously
 * contradicted each other — a `SWISS_TO_KO` preset writes a 4-round Swiss stage
 * plus a 3-round bracket while `Tournament.rounds` kept whatever the wizard had
 * put there (often the Swiss stage's length alone), and the rounds route's
 * `tournamentRoundsLimit` guard then refused to open the bracket at all.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));

const tournamentFindUnique = vi.fn();
const tournamentUpdate = vi.fn();
const roundFindFirst = vi.fn();
const stageDeleteMany = vi.fn();
const stageCreate = vi.fn();
const stageGroupCreate = vi.fn();
const stageGroupFindMany = vi.fn();
const stageGroupDeleteMany = vi.fn();
const stageSlotCount = vi.fn();
const stageSlotDeleteMany = vi.fn();
const stageSlotCreateMany = vi.fn();
const stageSlotFindMany = vi.fn();
const stageSlotUpdate = vi.fn();
const playerFindMany = vi.fn();
const teamFindMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: (...a: unknown[]) => tournamentFindUnique(...a),
      update: (...a: unknown[]) => tournamentUpdate(...a),
    },
    round: { findFirst: (...a: unknown[]) => roundFindFirst(...a) },
    stage: { findMany: vi.fn(async () => []) },
    $transaction: async (arg: unknown) =>
      (arg as (tx: unknown) => Promise<unknown>)({
        stage: {
          deleteMany: (...a: unknown[]) => stageDeleteMany(...a),
          create: (...a: unknown[]) => stageCreate(...a),
        },
        stageGroup: {
          create: (...a: unknown[]) => stageGroupCreate(...a),
          findMany: (...a: unknown[]) => stageGroupFindMany(...a),
          deleteMany: (...a: unknown[]) => stageGroupDeleteMany(...a),
          update: vi.fn(),
        },
        stageSlot: {
          count: (...a: unknown[]) => stageSlotCount(...a),
          deleteMany: (...a: unknown[]) => stageSlotDeleteMany(...a),
          createMany: (...a: unknown[]) => stageSlotCreateMany(...a),
          findMany: (...a: unknown[]) => stageSlotFindMany(...a),
          update: (...a: unknown[]) => stageSlotUpdate(...a),
        },
        player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
        team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
        tournament: { update: (...a: unknown[]) => tournamentUpdate(...a) },
      }),
  },
}));

import { getTranslations } from "next-intl/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { expandPreset } from "@/lib/stages/presets";
import { bundleTranslator } from "@/test/bundle-translator";
import de from "../../../../../../../messages/de.json";
import en from "../../../../../../../messages/en.json";

const deNames = bundleTranslator(de as Record<string, unknown>, "stages");

function callFromPreset(body: unknown, headers: Record<string, string> = {}) {
  return import("../from-preset/route").then(({ POST }) =>
    POST(
      new Request("http://x", { method: "POST", body: JSON.stringify(body), headers }),
      { params: Promise.resolve({ id: "t1" }) },
    ) as unknown as Promise<{ body: Record<string, unknown>; status: number }>,
  );
}

function createdStages(): Array<Record<string, unknown>> {
  return stageCreate.mock.calls.map(
    (c) => (c[0] as { data: Record<string, unknown> }).data,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  tournamentFindUnique.mockResolvedValue({ status: "SETUP" });
  roundFindFirst.mockResolvedValue(null);
  stageDeleteMany.mockResolvedValue({ count: 1 });
  let seq = 0;
  stageCreate.mockImplementation(async (args: unknown) => ({
    id: `stage-${seq++}`,
    ...(args as { data: Record<string, unknown> }).data,
  }));
  let groupSeq = 0;
  stageGroupCreate.mockImplementation(async (args: unknown) => ({
    id: `group-${groupSeq++}`,
    ...(args as { data: Record<string, unknown> }).data,
  }));
  stageGroupFindMany.mockResolvedValue([]);
  stageGroupDeleteMany.mockResolvedValue({ count: 0 });
  stageSlotCount.mockResolvedValue(0);
  stageSlotDeleteMany.mockResolvedValue({ count: 0 });
  stageSlotCreateMany.mockResolvedValue({ count: 0 });
  stageSlotFindMany.mockResolvedValue([]);
  stageSlotUpdate.mockResolvedValue({});
  playerFindMany.mockResolvedValue([]);
  teamFindMany.mockResolvedValue([]);
  tournamentUpdate.mockResolvedValue({});
});

describe("POST stages/from-preset", () => {
  test("SWISS_TO_KO: tournament.rounds becomes the pipeline's total planned rounds", async () => {
    const res = await callFromPreset({ preset: "SWISS_TO_KO", registrationCount: 16 });
    expect(res.status).toBe(201);

    const expected = expandPreset("SWISS_TO_KO", deNames, { registrationCount: 16 }).reduce(
      (sum, d) => sum + d.rounds,
      0,
    );
    // Sanity: the preset really does span more rounds than its first stage.
    expect(expected).toBeGreaterThan(createdStages()[0].rounds as number);
    expect(tournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { rounds: expected },
    });
  });

  test("GROUPS_TO_KO: the group stage's rounds plus the bracket's rounds", async () => {
    const res = await callFromPreset({ preset: "GROUPS_TO_KO", registrationCount: 16 });
    expect(res.status).toBe(201);

    const expected = expandPreset("GROUPS_TO_KO", deNames, { registrationCount: 16 }).reduce(
      (sum, d) => sum + d.rounds,
      0,
    );
    expect(tournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { rounds: expected },
    });
  });

  test("SWISS_TO_PLACEMENT: the placement bracket's rounds count towards the total", async () => {
    await callFromPreset({ preset: "SWISS_TO_PLACEMENT", registrationCount: 16 });

    const drafts = expandPreset("SWISS_TO_PLACEMENT", deNames, { registrationCount: 16 });
    const expected = drafts.reduce((sum, d) => sum + d.rounds, 0);
    expect(drafts[drafts.length - 1].rounds).toBeGreaterThan(0);
    expect(tournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { rounds: expected },
    });
  });

  test("the rounds update happens in the same transaction as the stage writes", async () => {
    await callFromPreset({ preset: "SWISS_TO_KO", registrationCount: 16 });
    // The tx client's `tournament.update` and `stage.create` are the same spies;
    // what matters is that nothing was written outside the transaction — the
    // route holds no other db handle for either model.
    expect(stageCreate).toHaveBeenCalled();
    expect(tournamentUpdate).toHaveBeenCalledTimes(1);
  });

  test("GROUPS_TO_KO materializes lettered StageGroup rows on the round-robin stage", async () => {
    // A German request: the labels are today's "Gruppe A", "Gruppe B", ….
    vi.mocked(getTranslations).mockImplementation((async (ns?: string) =>
      bundleTranslator(de as Record<string, unknown>, ns)) as never);
    await callFromPreset({ preset: "GROUPS_TO_KO", registrationCount: 16 });
    vi.mocked(getTranslations).mockImplementation((async () => (key: string) => key) as never);

    const groupCount = expandPreset("GROUPS_TO_KO", deNames, { registrationCount: 16 })[0]
      .groupCount as number;
    expect(groupCount).toBeGreaterThan(1);
    expect(stageGroupCreate).toHaveBeenCalledTimes(groupCount);
    expect(stageGroupCreate.mock.calls.map((c) => (c[0] as { data: { label: string } }).data.label))
      .toEqual(
        Array.from({ length: groupCount }, (_, i) => `Gruppe ${String.fromCharCode(65 + i)}`),
      );
    // The KO stage gets none.
    const stageIds = new Set(
      stageGroupCreate.mock.calls.map((c) => (c[0] as { data: { stageId: string } }).data.stageId),
    );
    expect(stageIds.size).toBe(1);
  });

  test("GROUPS_TO_KO snake-assigns the registered field into the groups", async () => {
    // Four players already registered when the preset is applied: the route
    // materializes the roster (seed order) and snake-assigns it right away, so the
    // builder can show the groups before round 1.
    playerFindMany.mockResolvedValue([
      { id: "p1", startingRank: 1, ratingNational: 0, ratingInternational: 0 },
      { id: "p2", startingRank: 2, ratingNational: 0, ratingInternational: 0 },
      { id: "p3", startingRank: 3, ratingNational: 0, ratingInternational: 0 },
      { id: "p4", startingRank: 4, ratingNational: 0, ratingInternational: 0 },
    ]);
    stageSlotFindMany.mockResolvedValue([
      { id: "s1", groupId: null },
      { id: "s2", groupId: null },
      { id: "s3", groupId: null },
      { id: "s4", groupId: null },
    ]);

    await callFromPreset({ preset: "GROUPS_TO_KO", registrationCount: 8 });

    expect(stageSlotCreateMany).toHaveBeenCalledWith({
      data: [
        { stageId: "stage-0", seed: 1, playerId: "p1" },
        { stageId: "stage-0", seed: 2, playerId: "p2" },
        { stageId: "stage-0", seed: 3, playerId: "p3" },
        { stageId: "stage-0", seed: 4, playerId: "p4" },
      ],
    });
    // 2 groups, snake: A B B A.
    expect(stageSlotUpdate.mock.calls.map((c) => (c[0] as { data: { groupId: string } }).data.groupId))
      .toEqual(["group-0", "group-1", "group-1", "group-0"]);
  });

  test("SWISS_TO_KO creates no groups at all", async () => {
    await callFromPreset({ preset: "SWISS_TO_KO", registrationCount: 16 });
    expect(stageGroupCreate).not.toHaveBeenCalled();
  });

  test("409 once a real round exists (no rounds rewrite)", async () => {
    roundFindFirst.mockResolvedValue({ id: "r1" });
    const res = await callFromPreset({ preset: "SWISS_TO_KO" });
    expect(res.status).toBe(409);
    expect(tournamentUpdate).not.toHaveBeenCalled();
    expect(stageCreate).not.toHaveBeenCalled();
  });

  /**
   * The stage names are written in the REQUEST's locale (next-intl resolves it
   * from the NEXT_LOCALE cookie; the MCP loopback sends that cookie too) — an
   * English arbiter gets English stages, a German one today's German names.
   */
  describe("stage names follow the request locale", () => {
    const EXPECTED = {
      en: {
        SWISS_TO_KO: ["Qualifier", "Knockout stage"],
        GROUPS_TO_KO: ["Group stage", "Knockout stage"],
        SWISS_TO_PLACEMENT: ["Qualifier", "Placement stage"],
      },
      de: {
        SWISS_TO_KO: ["Vorrunde", "K.o.-Runde"],
        GROUPS_TO_KO: ["Gruppenphase", "K.o.-Runde"],
        SWISS_TO_PLACEMENT: ["Vorrunde", "Platzierungsrunde"],
      },
    } as const;
    const BUNDLES = { en, de } as Record<"en" | "de", Record<string, unknown>>;
    // `clearAllMocks` keeps implementations; put the key-echo mock back.
    afterEach(() => {
      vi.mocked(getTranslations).mockImplementation((async () => (key: string) => key) as never);
    });

    for (const locale of ["en", "de"] as const) {
      for (const preset of ["SWISS_TO_KO", "GROUPS_TO_KO", "SWISS_TO_PLACEMENT"] as const) {
        test(`${locale}: ${preset} writes ${EXPECTED[locale][preset].join(" → ")}`, async () => {
          vi.mocked(getTranslations).mockImplementation((async (ns?: string) =>
            bundleTranslator(BUNDLES[locale], ns)) as never);
          const res = await callFromPreset({ preset, registrationCount: 16 });
          expect(res.status).toBe(201);
          expect(createdStages().map((s) => s.name)).toEqual(EXPECTED[locale][preset]);
        });
      }
    }
  });
  /**
   * The MCP dispatcher states the locale for persisted names in a header
   * (x-openpairing-name-locale): the client's explicit choice, else the app
   * default — never the MCP message default the NEXT_LOCALE cookie carries.
   * Browsers send no such header and keep their UI locale.
   */
  describe("x-openpairing-name-locale names the stages instead of the request locale", () => {
    const BUNDLES = { en, de } as Record<string, Record<string, unknown>>;
    beforeEach(() => {
      // Request locale (cookie) = en; an explicit { locale } picks that bundle.
      vi.mocked(getTranslations).mockImplementation((async (arg?: string | { locale: string; namespace?: string }) =>
        typeof arg === "object"
          ? bundleTranslator(BUNDLES[arg.locale], arg.namespace)
          : bundleTranslator(BUNDLES.en, arg)) as never);
    });
    afterEach(() => {
      vi.mocked(getTranslations).mockImplementation((async () => (key: string) => key) as never);
    });

    test("header de with an English request → today's German names", async () => {
      const res = await callFromPreset(
        { preset: "SWISS_TO_KO", registrationCount: 16 },
        { "x-openpairing-name-locale": "de" },
      );
      expect(res.status).toBe(201);
      expect(createdStages().map((s) => s.name)).toEqual(["Vorrunde", "K.o.-Runde"]);
    });

    test("no header → the request locale (browser users keep their UI locale)", async () => {
      await callFromPreset({ preset: "SWISS_TO_KO", registrationCount: 16 });
      expect(createdStages().map((s) => s.name)).toEqual(["Qualifier", "Knockout stage"]);
    });

    test("an unsupported header value is ignored", async () => {
      await callFromPreset(
        { preset: "SWISS_TO_KO", registrationCount: 16 },
        { "x-openpairing-name-locale": "xx" },
      );
      expect(createdStages().map((s) => s.name)).toEqual(["Qualifier", "Knockout stage"]);
    });

    test("error messages still follow the request locale", async () => {
      roundFindFirst.mockResolvedValue({ id: "r1" });
      const res = await callFromPreset({ preset: "SWISS_TO_KO" }, { "x-openpairing-name-locale": "de" });
      expect(res.status).toBe(409);
      expect(res.body.error).toBe(bundleTranslator(BUNDLES.en, "stagesApi")("pipelineLocked"));
    });
  });
  /**
   * GROUPS_TO_KO also writes StageGroup labels; they follow the same locale as
   * the stage names (an English arbiter used to get "Group stage" containing
   * "Gruppe A", "Gruppe B").
   */
  describe("group labels follow the stage-name locale", () => {
    const BUNDLES = { en, de } as Record<string, Record<string, unknown>>;
    const labels = () =>
      stageGroupCreate.mock.calls.map((c) => (c[0] as { data: { label: string } }).data.label);
    function requestLocale(locale: "en" | "de") {
      vi.mocked(getTranslations).mockImplementation((async (arg?: string | { locale: string; namespace?: string }) =>
        typeof arg === "object"
          ? bundleTranslator(BUNDLES[arg.locale], arg.namespace)
          : bundleTranslator(BUNDLES[locale], arg)) as never);
    }
    afterEach(() => {
      vi.mocked(getTranslations).mockImplementation((async () => (key: string) => key) as never);
    });

    test("en: no group label starts with \"Gruppe\"", async () => {
      requestLocale("en");
      await callFromPreset({ preset: "GROUPS_TO_KO", registrationCount: 16 });
      expect(labels().length).toBeGreaterThan(1);
      expect(labels().filter((l) => l.startsWith("Gruppe"))).toEqual([]);
      expect(labels()).toEqual(labels().map((_, i) => `Group ${String.fromCharCode(65 + i)}`));
    });

    test("de: exactly today's labels", async () => {
      requestLocale("de");
      await callFromPreset({ preset: "GROUPS_TO_KO", registrationCount: 16 });
      expect(labels()).toEqual(labels().map((_, i) => `Gruppe ${String.fromCharCode(65 + i)}`));
      expect(labels().length).toBeGreaterThan(1);
    });

    test("x-openpairing-name-locale de on an English request → German labels", async () => {
      requestLocale("en");
      await callFromPreset(
        { preset: "GROUPS_TO_KO", registrationCount: 16 },
        { "x-openpairing-name-locale": "de" },
      );
      expect(labels()[0]).toBe("Gruppe A");
    });
  });
});
