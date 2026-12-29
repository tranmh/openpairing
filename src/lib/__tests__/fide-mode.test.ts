/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
}));

import {
  assertFideModeAllows,
  revokeFideMode,
  FIDE_MODE_LOCKED_CODE,
  FIDE_MODE_BLOCKED_I18N_KEY,
} from "@/lib/fide-mode";
import { ApiError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";

const mockLogAudit = vi.mocked(logAudit);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("assertFideModeAllows", () => {
  test("NONE: action passes, no revoke required", () => {
    expect(
      assertFideModeAllows({ fideMode: "NONE" }, "MANUAL_PAIRING"),
    ).toBe(false);
  });

  test("REVOKED: action passes (lock is gone forever), no revoke required", () => {
    expect(
      assertFideModeAllows({ fideMode: "REVOKED" }, "FORBIDDEN_PAIRS"),
    ).toBe(false);
  });

  test("ACTIVE without breakGlass: throws ApiError 409 with i18n key and FIDE_MODE_LOCKED code", () => {
    let thrown: unknown;
    try {
      assertFideModeAllows({ fideMode: "ACTIVE" }, "MANUAL_PAIRING");
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(ApiError);
    const err = thrown as ApiError;
    expect(err.status).toBe(409);
    expect(err.i18nKey).toBe(FIDE_MODE_BLOCKED_I18N_KEY);
    expect(err.code).toBe(FIDE_MODE_LOCKED_CODE);
    expect(err.details).toMatchObject({ action: "MANUAL_PAIRING" });
  });

  test("ACTIVE with breakGlass !== true (truthy junk) still throws", () => {
    expect(() =>
      assertFideModeAllows(
        { fideMode: "ACTIVE" },
        "CLUB_PROTECTION",
        "yes" as unknown as boolean,
      ),
    ).toThrow(ApiError);
  });

  test("ACTIVE with breakGlass === true: returns true (caller must revoke)", () => {
    expect(
      assertFideModeAllows({ fideMode: "ACTIVE" }, "FORBIDDEN_PAIRS", true),
    ).toBe(true);
  });
});

describe("revokeFideMode", () => {
  function makeTx() {
    return {
      tournament: { update: vi.fn().mockResolvedValue({}) },
    };
  }

  test("sets fideMode=REVOKED with a revocation timestamp", async () => {
    const tx = makeTx();
    await revokeFideMode(
      tx as never,
      "t1",
      { kind: "USER", userId: "u1" },
      "MANUAL_PAIRING",
    );
    expect(tx.tournament.update).toHaveBeenCalledTimes(1);
    const call = tx.tournament.update.mock.calls[0][0];
    expect(call.where).toEqual({ id: "t1" });
    expect(call.data.fideMode).toBe("REVOKED");
    expect(call.data.fideModeRevokedAt).toBeInstanceOf(Date);
  });

  test("writes a FIDE_MODE_REVOKED audit entry in the same transaction", async () => {
    const tx = makeTx();
    await revokeFideMode(
      tx as never,
      "t1",
      { kind: "USER", userId: "u1" },
      "FORBIDDEN_PAIRS",
    );
    expect(mockLogAudit).toHaveBeenCalledTimes(1);
    const [args, passedTx] = mockLogAudit.mock.calls[0];
    expect(passedTx).toBe(tx);
    expect(args).toMatchObject({
      tournamentId: "t1",
      type: "FIDE_MODE_REVOKED",
      before: { fideMode: "ACTIVE" },
      after: { fideMode: "REVOKED" },
      meta: { action: "FORBIDDEN_PAIRS", breakGlass: true },
    });
  });
});
