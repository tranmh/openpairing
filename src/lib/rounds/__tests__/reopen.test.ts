import { describe, it, expect } from "vitest";
import type { Prisma, RoundStatus } from "@/generated/prisma/client";
import { reopenRoundTx } from "../reopen";

/** A transaction double: the round lock answers `locked`; every call is logged. */
function mockTx(locked: RoundStatus | null) {
  const calls: string[] = [];
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      calls.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
      return locked === null ? [] : [{ status: locked }];
    },
    round: {
      update: async (arg: unknown) => {
        calls.push(`round.update ${JSON.stringify(arg)}`);
      },
    },
  } as unknown as Prisma.TransactionClient;
  return { tx, calls };
}

const LOCK = '$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["r1"]';

describe("reopenRoundTx", () => {
  it("locks the round, then sets a COMPLETED round IN_PROGRESS", async () => {
    const m = mockTx("COMPLETED");
    expect(await reopenRoundTx(m.tx, "r1")).toEqual({ ok: true });
    expect(m.calls).toEqual([
      LOCK,
      'round.update {"where":{"id":"r1"},"data":{"status":"IN_PROGRESS"}}',
    ]);
  });

  it.each<RoundStatus>(["PENDING", "PAIRED", "IN_PROGRESS"])(
    "refuses a round %s under the lock and writes nothing",
    async (status) => {
      const m = mockTx(status);
      expect(await reopenRoundTx(m.tx, "r1")).toEqual({ ok: false, code: "ROUND_NOT_COMPLETED" });
      expect(m.calls).toEqual([LOCK]);
    },
  );

  it("answers ROUND_GONE when the round was deleted meanwhile", async () => {
    const m = mockTx(null);
    expect(await reopenRoundTx(m.tx, "r1")).toEqual({ ok: false, code: "ROUND_GONE" });
    expect(m.calls).toEqual([LOCK]);
  });
});
