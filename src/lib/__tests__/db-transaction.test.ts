import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { $transaction: vi.fn() },
}));

import { db } from "@/lib/db";
import { serializableWithRetry } from "../db-transaction";

const mockedTransaction = vi.mocked(db.$transaction);

function p2034() {
  return Object.assign(new Error("write conflict"), { code: "P2034" });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("serializableWithRetry", () => {
  test("runs the callback in a Serializable transaction and returns its result", async () => {
    mockedTransaction.mockImplementation((async (fn: (tx: unknown) => Promise<unknown>) =>
      fn("tx")) as never);

    const result = await serializableWithRetry(async () => 42);

    expect(result).toBe(42);
    expect(mockedTransaction).toHaveBeenCalledOnce();
    expect(mockedTransaction.mock.calls[0][1]).toMatchObject({
      isolationLevel: "Serializable",
    });
  });

  test("retries on P2034 serialization conflicts and succeeds", async () => {
    mockedTransaction
      .mockRejectedValueOnce(p2034())
      .mockRejectedValueOnce(p2034())
      .mockImplementationOnce((async (fn: (tx: unknown) => Promise<unknown>) =>
        fn("tx")) as never);

    const result = await serializableWithRetry(async () => "ok");

    expect(result).toBe("ok");
    expect(mockedTransaction).toHaveBeenCalledTimes(3);
  });

  test("gives up after 3 attempts and rethrows the conflict", async () => {
    mockedTransaction.mockRejectedValue(p2034());

    await expect(serializableWithRetry(async () => "never")).rejects.toMatchObject({
      code: "P2034",
    });
    expect(mockedTransaction).toHaveBeenCalledTimes(3);
  });

  test("non-conflict errors pass through without retrying", async () => {
    mockedTransaction.mockRejectedValue(new Error("boom"));

    await expect(serializableWithRetry(async () => "never")).rejects.toThrow("boom");
    expect(mockedTransaction).toHaveBeenCalledOnce();
  });
});
