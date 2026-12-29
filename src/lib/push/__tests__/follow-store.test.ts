import { beforeEach, describe, expect, it, vi } from "vitest";

const { tx, dbMock } = vi.hoisted(() => {
  const tx = {
    pushSubscription: { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    pushFollow: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn(), count: vi.fn() },
  };
  const dbMock = {
    pushFollow: { findMany: vi.fn() },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  return { tx, dbMock };
});
vi.mock("@/lib/db", () => ({ db: dbMock }));

import { readFollows, replaceFollows, toTargetViews } from "../follow-store";

const SUB = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "pk", auth: "ak" } };
const rows = [
  { playerId: "p2", teamId: null, player: { name: "Zoe" }, team: null },
  { playerId: null, teamId: "t1", player: null, team: { name: "SK Altbach" } },
  { playerId: null, teamId: null, player: null, team: null },
  { playerId: "p1", teamId: null, player: { name: "Anna" }, team: null },
];

beforeEach(() => {
  vi.clearAllMocks();
  tx.pushSubscription.upsert.mockReset().mockResolvedValue({ id: "sub1" });
  tx.pushSubscription.deleteMany.mockResolvedValue({ count: 1 });
  tx.pushFollow.deleteMany.mockResolvedValue({ count: 0 });
  tx.pushFollow.createMany.mockResolvedValue({ count: 0 });
  tx.pushFollow.findMany.mockResolvedValue([]);
});

describe("toTargetViews", () => {
  it("orders whole tournament, players by name, teams by name", () => {
    expect(toTargetViews(rows)).toEqual([
      { tournament: true },
      { playerId: "p1", name: "Anna" },
      { playerId: "p2", name: "Zoe" },
      { teamId: "t1", name: "SK Altbach" },
    ]);
  });
});

describe("replaceFollows", () => {
  it("upserts the subscription, replaces this tournament's follows in one transaction", async () => {
    tx.pushFollow.findMany.mockResolvedValue(rows);
    const result = await replaceFollows("T1", SUB, "en", [{ playerId: "p1" }, { teamId: "t1" }, { tournament: true }]);

    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.pushSubscription.upsert).toHaveBeenCalledWith({
      where: { endpoint: SUB.endpoint },
      update: { p256dh: "pk", auth: "ak", locale: "en" },
      create: { endpoint: SUB.endpoint, p256dh: "pk", auth: "ak", locale: "en" },
      select: { id: true },
    });
    expect(tx.pushFollow.deleteMany).toHaveBeenCalledWith({ where: { subscriptionId: "sub1", tournamentId: "T1" } });
    expect(tx.pushFollow.createMany).toHaveBeenCalledWith({
      data: [
        { subscriptionId: "sub1", tournamentId: "T1", playerId: "p1", teamId: null },
        { subscriptionId: "sub1", tournamentId: "T1", playerId: null, teamId: "t1" },
        { subscriptionId: "sub1", tournamentId: "T1", playerId: null, teamId: null },
      ],
    });
    expect(tx.pushFollow.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.pushFollow.createMany.mock.invocationCallOrder[0],
    );
    expect(result.subscriptionId).toBe("sub1");
    expect(result.created).toBe(true);
    expect(result.targets).toHaveLength(4);
  });

  it("is not 'created' when the device already followed this tournament", async () => {
    tx.pushFollow.deleteMany.mockResolvedValue({ count: 2 });
    const result = await replaceFollows("T1", SUB, "de", [{ playerId: "p1" }]);
    expect(result.created).toBe(false);
  });

  it("empty set for an unknown endpoint writes nothing", async () => {
    tx.pushSubscription.findUnique.mockResolvedValue(null);
    const result = await replaceFollows("T1", SUB, "de", []);
    expect(result).toEqual({ subscriptionId: null, created: false, targets: [] });
    expect(tx.pushSubscription.upsert).not.toHaveBeenCalled();
    expect(tx.pushFollow.deleteMany).not.toHaveBeenCalled();
  });

  it("empty set keeps the subscription while the device follows another tournament", async () => {
    tx.pushSubscription.findUnique.mockResolvedValue({ id: "sub1" });
    tx.pushFollow.count.mockResolvedValue(1);
    const result = await replaceFollows("T1", SUB, "de", []);
    expect(tx.pushFollow.deleteMany).toHaveBeenCalledWith({ where: { subscriptionId: "sub1", tournamentId: "T1" } });
    expect(tx.pushFollow.count).toHaveBeenCalledWith({ where: { subscriptionId: "sub1" } });
    expect(tx.pushSubscription.deleteMany).not.toHaveBeenCalled();
    expect(result).toEqual({ subscriptionId: "sub1", created: false, targets: [] });
  });

  it("empty set deletes the subscription when no follow is left anywhere", async () => {
    tx.pushSubscription.findUnique.mockResolvedValue({ id: "sub1" });
    tx.pushFollow.count.mockResolvedValue(0);
    const result = await replaceFollows("T1", SUB, "de", []);
    expect(tx.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { id: "sub1" } });
    expect(result).toEqual({ subscriptionId: null, created: false, targets: [] });
  });
});

describe("replaceFollows on a concurrent first save of the same endpoint", () => {
  /** Prisma's unique-constraint error as the driver adapter raises it (see `src/lib/db-errors.ts`). */
  const uniqueViolation = () =>
    Object.assign(new Error("Unique constraint failed on the fields: (`endpoint`)"), {
      name: "PrismaClientKnownRequestError",
      code: "P2002",
      meta: { modelName: "PushSubscription", target: ["endpoint"] },
    });

  it("retries the transaction once on P2002 and answers the saved targets", async () => {
    tx.pushSubscription.upsert.mockRejectedValueOnce(uniqueViolation());
    tx.pushFollow.findMany.mockResolvedValue([rows[3]]);
    const result = await replaceFollows("T1", SUB, "de", [{ playerId: "p1" }]);
    expect(result).toEqual({ subscriptionId: "sub1", created: true, targets: [{ playerId: "p1", name: "Anna" }] });
    expect(dbMock.$transaction).toHaveBeenCalledTimes(2);
  });

  it("a second P2002 still throws", async () => {
    tx.pushSubscription.upsert.mockRejectedValueOnce(uniqueViolation()).mockRejectedValueOnce(uniqueViolation());
    await expect(replaceFollows("T1", SUB, "de", [{ playerId: "p1" }])).rejects.toMatchObject({ code: "P2002" });
    expect(dbMock.$transaction).toHaveBeenCalledTimes(2);
  });

  it("any other error throws without a retry", async () => {
    tx.pushSubscription.upsert.mockRejectedValueOnce(Object.assign(new Error("timeout"), { code: "P1008" }));
    await expect(replaceFollows("T1", SUB, "de", [{ playerId: "p1" }])).rejects.toMatchObject({ code: "P1008" });
    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
  });
});

describe("readFollows", () => {
  it("reads the device's follows of the tournament by endpoint", async () => {
    dbMock.pushFollow.findMany.mockResolvedValue([rows[3]]);
    expect(await readFollows("T1", SUB.endpoint)).toEqual([{ playerId: "p1", name: "Anna" }]);
    expect(dbMock.pushFollow.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tournamentId: "T1", subscription: { endpoint: SUB.endpoint } } }),
    );
  });

  it("answers an empty list for an unknown endpoint", async () => {
    dbMock.pushFollow.findMany.mockResolvedValue([]);
    expect(await readFollows("T1", "https://unknown")).toEqual([]);
  });
});
