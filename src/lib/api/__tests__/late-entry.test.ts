/**
 * `lateEntryConflictResponse` (src/lib/api/late-entry.ts), the `onError` of
 * every entering route: an entry into a finished tournament, refused under
 * the Tournament row (`EntryClosed`), answers the explained 409
 * ENTRY_TOURNAMENT_COMPLETED with the reopen way out (F-A2).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));

import { lateEntryConflictResponse } from "../late-entry";
import { EntryClosed } from "@/lib/late-entry/completed";

type Mock = { body: { code: string; block: { code: string; overridable: boolean; workarounds: { id: string; href?: string }[] } }; status: number };

describe("lateEntryConflictResponse", () => {
  it("EntryClosed → 409 ENTRY_TOURNAMENT_COMPLETED, way out: reopen the tournament", async () => {
    const res = (await lateEntryConflictResponse(new EntryClosed({ id: "t1", name: "Open A" }))) as unknown as Mock;
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("ENTRY_TOURNAMENT_COMPLETED");
    expect(res.body.block).toMatchObject({ code: "ENTRY_TOURNAMENT_COMPLETED", overridable: false });
    expect(res.body.block.workarounds).toEqual([expect.objectContaining({ id: "reopenTournamentToAdd", href: "/tournaments/t1" })]);
  });

  it("anything else falls through", async () => {
    expect(await lateEntryConflictResponse(new Error("x"))).toBeUndefined();
  });
});
