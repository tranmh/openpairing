import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

const { notifyRoundPublished, notifyRoundPush } = vi.hoisted(() => ({
  notifyRoundPublished: vi.fn(),
  notifyRoundPush: vi.fn(),
}));
vi.mock("@/lib/notify/round-published", () => ({ notifyRoundPublished }));
vi.mock("@/lib/push/notify-round", () => ({ notifyRoundPush }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), userActor: vi.fn() }));

import { fireRoundPublished, fireRoundPublishedEmail, fireRoundPublishedForList } from "../notify";

/** fireRoundPublished: the email and the push of a new round, each on its own. */
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  notifyRoundPublished.mockReset().mockResolvedValue(undefined);
  notifyRoundPush.mockReset().mockResolvedValue({ sent: 0, failed: 0, removed: 0 });
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => error.mockRestore());

describe("fireRoundPublished", () => {
  test("sends the email and the paired push", () => {
    fireRoundPublished("r1");
    expect(notifyRoundPublished).toHaveBeenCalledWith("r1");
    expect(notifyRoundPush).toHaveBeenCalledWith("r1", "paired");
  });

  test("an email failure does not stop the push, and nothing throws", async () => {
    notifyRoundPublished.mockRejectedValue(new Error("smtp down"));
    expect(() => fireRoundPublished("r1")).not.toThrow();
    expect(notifyRoundPush).toHaveBeenCalledWith("r1", "paired");
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
  });

  test("a push failure does not stop the email, and nothing throws", async () => {
    notifyRoundPush.mockRejectedValue(new Error("push down"));
    expect(() => fireRoundPublished("r1")).not.toThrow();
    expect(notifyRoundPublished).toHaveBeenCalledWith("r1");
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
  });

  test("fireRoundPublishedForList pushes every PAIRED / IN_PROGRESS round, not a PENDING one", () => {
    fireRoundPublishedForList([
      { id: "r1", status: "PAIRED" },
      { id: "r2", status: "PENDING" },
      { id: "r3", status: "IN_PROGRESS" },
    ]);
    expect(notifyRoundPush.mock.calls).toEqual([
      ["r1", "paired"],
      ["r3", "paired"],
    ]);
  });

  test("fireRoundPublishedEmail sends the email alone", () => {
    fireRoundPublishedEmail("r1");
    expect(notifyRoundPublished).toHaveBeenCalledWith("r1");
    expect(notifyRoundPush).not.toHaveBeenCalled();
  });

  test("a schedule written in one go: one email per round, the push for its first playable round only", () => {
    fireRoundPublishedForList(
      [
        { id: "r3", roundNumber: 3, status: "PAIRED" },
        { id: "r1", roundNumber: 1, status: "PAIRED" },
        { id: "r2", roundNumber: 2, status: "PAIRED" },
        { id: "r4", roundNumber: 4, status: "PENDING" },
      ],
      { schedule: true },
    );
    expect(notifyRoundPublished.mock.calls).toEqual([["r3"], ["r1"], ["r2"]]);
    expect(notifyRoundPush.mock.calls).toEqual([["r1", "paired"]]);
  });

  test("a schedule whose first round is not playable pushes the lowest playable one", () => {
    fireRoundPublishedForList(
      [
        { id: "r1", roundNumber: 1, status: "PENDING" },
        { id: "r2", roundNumber: 2, status: "IN_PROGRESS" },
        { id: "r3", roundNumber: 3, status: "PAIRED" },
      ],
      { schedule: true },
    );
    expect(notifyRoundPublished.mock.calls).toEqual([["r2"], ["r3"]]);
    expect(notifyRoundPush.mock.calls).toEqual([["r2", "paired"]]);
  });
});
