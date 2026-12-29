import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  chunk,
  partitionExpiredTournaments,
  prunePushSubscriptions,
  pushFollowCutoff,
  pushFollowExpiry,
  PUSH_PRUNE_BATCH_SIZE,
  type PushPruneTournament,
} from "../push-prune";

const NOW = new Date("2026-12-14T03:15:00.000Z");
const CUTOFF = pushFollowCutoff(NOW);

function tournament(overrides: Partial<PushPruneTournament> = {}): PushPruneTournament {
  return {
    id: "t1",
    status: "COMPLETED",
    dateTo: new Date("2026-11-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-13T00:00:00.000Z"),
    visibility: "PUBLISHED",
    isTestCopy: false,
    ...overrides,
  };
}

describe("pushFollowCutoff", () => {
  it("is 14 days before now", () => {
    expect(CUTOFF.toISOString()).toBe("2026-11-30T03:15:00.000Z");
  });
});

describe("pushFollowExpiry", () => {
  it("a COMPLETED tournament whose dateTo is past the cutoff is finished", () => {
    expect(pushFollowExpiry(tournament(), CUTOFF)).toBe("finished");
  });

  it("a COMPLETED tournament that ended within 14 days keeps its follows", () => {
    expect(pushFollowExpiry(tournament({ dateTo: new Date("2026-12-05T00:00:00.000Z") }), CUTOFF)).toBeNull();
  });

  it("without dateTo, updatedAt stands in (as in the backup purge)", () => {
    const old = new Date("2026-10-01T00:00:00.000Z");
    expect(pushFollowExpiry(tournament({ dateTo: null, updatedAt: old }), CUTOFF)).toBe("finished");
    expect(pushFollowExpiry(tournament({ dateTo: null }), CUTOFF)).toBeNull();
  });

  it("dateTo wins over a recent updatedAt and an old updatedAt alike", () => {
    expect(
      pushFollowExpiry(
        tournament({ dateTo: new Date("2026-12-10T00:00:00.000Z"), updatedAt: new Date("2026-01-01T00:00:00.000Z") }),
        CUTOFF,
      ),
    ).toBeNull();
  });

  it("a tournament not COMPLETED keeps its follows, however old its dates", () => {
    expect(pushFollowExpiry(tournament({ status: "IN_PROGRESS" }), CUTOFF)).toBeNull();
    expect(pushFollowExpiry(tournament({ status: "SETUP" }), CUTOFF)).toBeNull();
  });

  it("a DRAFT tournament loses its follows at once", () => {
    expect(pushFollowExpiry(tournament({ status: "IN_PROGRESS", visibility: "DRAFT" }), CUTOFF)).toBe("unpublished");
  });

  it("a test copy loses its follows at once", () => {
    expect(pushFollowExpiry(tournament({ status: "IN_PROGRESS", isTestCopy: true }), CUTOFF)).toBe("testCopy");
  });
});

describe("partitionExpiredTournaments", () => {
  it("splits finished from hidden and leaves running tournaments out", () => {
    const result = partitionExpiredTournaments(
      [
        tournament({ id: "done" }),
        tournament({ id: "draft", visibility: "DRAFT" }),
        tournament({ id: "copy", isTestCopy: true }),
        tournament({ id: "running", status: "IN_PROGRESS" }),
      ],
      CUTOFF,
    );
    expect(result).toEqual({ finished: ["done"], hidden: ["draft", "copy"] });
  });
});

describe("chunk", () => {
  it("slices into batches of at most size", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });
});

function fakeClient(options: { tournaments: PushPruneTournament[]; orphanPages: string[][] }) {
  const pages = [...options.orphanPages];
  return {
    tournament: { findMany: vi.fn(async () => options.tournaments) },
    pushFollow: {
      deleteMany: vi.fn(async (args: { where: { tournamentId: { in: string[] } } }) => ({
        count: args.where.tournamentId.in.length * 2,
      })),
    },
    pushSubscription: {
      findMany: vi.fn(async () => (pages.shift() ?? []).map((id) => ({ id }))),
      deleteMany: vi.fn(async (args: { where: { id: { in: string[] } } }) => ({ count: args.where.id.in.length })),
    },
    rateLimitEntry: { deleteMany: vi.fn(async () => ({ count: 3 })) },
  };
}

describe("prunePushSubscriptions", () => {
  it("deletes by rule and returns the counts", async () => {
    const client = fakeClient({
      tournaments: [
        tournament({ id: "done" }),
        tournament({ id: "draft", visibility: "DRAFT" }),
        tournament({ id: "running", status: "IN_PROGRESS" }),
      ],
      orphanPages: [["s1", "s2"]],
    });
    const result = await prunePushSubscriptions(() => {}, { client: client as never, now: () => NOW });

    expect(result).toEqual({ finishedFollows: 2, hiddenFollows: 2, orphanSubscriptions: 2, rateLimitEntries: 3 });
    expect(client.tournament.findMany.mock.calls[0]).toEqual([
      expect.objectContaining({ where: { pushFollows: { some: {} } } }),
    ]);
    expect(client.pushFollow.deleteMany.mock.calls.map((c) => c[0].where.tournamentId.in)).toEqual([
      ["done"],
      ["draft"],
    ]);
    // An orphan is re-checked in the delete itself: a follow added meanwhile keeps it.
    expect(client.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["s1", "s2"] }, follows: { none: {} } },
    });
    expect(client.rateLimitEntry.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [{ key: { startsWith: "push-follow:" } }, { key: { startsWith: "push-follow-query:" } }],
        windowStart: { lt: new Date(NOW.getTime() - 15 * 60 * 1000) },
      },
    });
  });

  it("writes nothing for follows when no tournament expired", async () => {
    const client = fakeClient({ tournaments: [tournament({ status: "IN_PROGRESS" })], orphanPages: [] });
    const result = await prunePushSubscriptions(() => {}, { client: client as never, now: () => NOW });
    expect(client.pushFollow.deleteMany).not.toHaveBeenCalled();
    expect(client.pushSubscription.deleteMany).not.toHaveBeenCalled();
    expect(result.finishedFollows + result.hiddenFollows + result.orphanSubscriptions).toBe(0);
  });

  it("batches the follow deletes and pages through orphan subscriptions", async () => {
    const many = Array.from({ length: PUSH_PRUNE_BATCH_SIZE + 1 }, (_, i) => tournament({ id: `t${i}` }));
    const fullPage = Array.from({ length: PUSH_PRUNE_BATCH_SIZE }, (_, i) => `s${i}`);
    const client = fakeClient({ tournaments: many, orphanPages: [fullPage, ["last"]] });
    const result = await prunePushSubscriptions(() => {}, { client: client as never, now: () => NOW });

    expect(client.pushFollow.deleteMany.mock.calls.map((c) => c[0].where.tournamentId.in.length)).toEqual([
      PUSH_PRUNE_BATCH_SIZE,
      1,
    ]);
    expect(client.pushSubscription.findMany).toHaveBeenCalledTimes(2);
    expect(result.orphanSubscriptions).toBe(PUSH_PRUNE_BATCH_SIZE + 1);
  });
});
