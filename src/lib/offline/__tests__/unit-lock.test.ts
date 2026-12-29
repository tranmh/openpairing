/**
 * One sync exchange per tournament / event at a time (`withUnitLock`,
 * Phase 3b, A.5): refused at once for the background push, waited for by the
 * arbiter's own action.
 */
import { describe, expect, it } from "vitest";
import { UnitBusyError, withUnitLock } from "../background-sync";

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

describe("withUnitLock", () => {
  it("refuses a second action of the same unit at once without waitMs; another unit runs", async () => {
    const gate = deferred();
    const first = withUnitLock("tournament", "a", () => gate.promise);
    await expect(withUnitLock("tournament", "a", async () => 1)).rejects.toBeInstanceOf(UnitBusyError);
    await expect(withUnitLock("tournament", "b", async () => 2)).resolves.toBe(2);
    await expect(withUnitLock("event", "a", async () => 3)).resolves.toBe(3);
    gate.resolve();
    await first;
    await expect(withUnitLock("tournament", "a", async () => 4)).resolves.toBe(4);
  });

  it("with waitMs: runs after the action under way, in order", async () => {
    const gate = deferred();
    const order: string[] = [];
    const first = withUnitLock("tournament", "w", async () => {
      await gate.promise;
      order.push("background");
    });
    const second = withUnitLock("tournament", "w", async () => order.push("manual"), { waitMs: 5_000 });
    gate.resolve();
    await Promise.all([first, second]);
    expect(order).toEqual(["background", "manual"]);
  });

  it("with waitMs: UnitBusyError when the action under way outlasts it; a failed action releases the unit", async () => {
    const gate = deferred();
    const first = withUnitLock("tournament", "t", () => gate.promise);
    await expect(withUnitLock("tournament", "t", async () => 1, { waitMs: 30 })).rejects.toBeInstanceOf(UnitBusyError);
    gate.resolve();
    await first;
    await expect(withUnitLock("tournament", "t", async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(withUnitLock("tournament", "t", async () => 5)).resolves.toBe(5);
  });
});
