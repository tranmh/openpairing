/**
 * The Player columns an import writes (`persistTrfImportInput` and the
 * re-sync `refreshTrfImportInput`): the TRF fields always, and `club`,
 * `nationalId`, `clubNumber`, `pkz`, `active` only when the importer set them
 * (SWI / SWT). A TRF row without them is written exactly as before.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const playerCreates: Record<string, unknown>[] = [];

const tx = new Proxy(
  {},
  {
    get: (_t, model: string) =>
      model === "$queryRaw"
        ? async () => []
        : new Proxy(
            {},
            {
              get: (_m, method: string) => async (args?: { data?: Record<string, unknown> }) => {
                if (model === "player" && method === "create") playerCreates.push(args!.data!);
                return model === "tournament" ? { id: "t1", publicSlug: "slug" } : { id: `${model}-${playerCreates.length}` };
              },
            },
          ),
  },
);

vi.mock("@/lib/db", () => ({
  db: { $transaction: async (cb: (t: unknown) => unknown) => cb(tx) },
}));
vi.mock("@/lib/validations/tournament", () => ({
  tournamentFormSchema: { parse: (x: unknown) => x },
}));
vi.mock("@/lib/validations/tournament-data", () => ({
  toTournamentDbData: (x: { name: string }) => ({ name: x.name, publicSlug: "slug" }),
}));
vi.mock("@/lib/tournament-status", () => ({ syncTournamentStatus: vi.fn(async () => null) }));
vi.mock("@/lib/arbiter/upsert-alias", () => ({ upsertArbiterAlias: vi.fn(async () => undefined) }));

import { importPlayerData, persistTrfImportInput, refreshTrfImportInput } from "../persist";
import { syncTournamentStatus } from "@/lib/tournament-status";
import type { TrfImportInput, TrfImportPlayer } from "@/lib/trf/transform";

const TRF_PLAYER: TrfImportPlayer = {
  name: "Trf,Player",
  ratingNational: 1500,
  ratingInternational: 1600,
  fideId: "123",
  federation: "GER",
  sex: "M",
  title: "FM",
  birthDate: "2001-01-01",
  startingRank: 1,
  pairingNumber: 1,
};

const SWT_PLAYER: TrfImportPlayer = {
  name: "Swt,Player",
  ratingNational: 1200,
  ratingInternational: 0,
  club: "Crafted Club",
  nationalId: "C0999-12",
  clubNumber: 42,
  pkz: "19900001",
  active: false,
  startingRank: 2,
  pairingNumber: 2,
};

const input = (players: TrfImportPlayer[]): TrfImportInput =>
  ({
    tournament: { name: "Imported" },
    players,
    rounds: [],
    warnings: [],
    inferredStatus: "COMPLETED",
  }) as never;

const TRF_COLUMNS = {
  name: "Trf,Player",
  ratingNational: 1500,
  ratingInternational: 1600,
  fideId: "123",
  federation: "GER",
  sex: "M",
  title: "FM",
  birthDate: new Date("2001-01-01"),
  startingRank: 1,
  tournamentId: "t1",
};

beforeEach(() => {
  playerCreates.length = 0;
  vi.mocked(syncTournamentStatus).mockClear();
});

describe("import player columns", () => {
  it("a TRF row: the same nine columns as before, no club / ids / active", async () => {
    await persistTrfImportInput(input([TRF_PLAYER]), { createdById: "u1" });
    expect(playerCreates).toEqual([TRF_COLUMNS]);
  });

  it("an SWT row: club, nationalId, clubNumber, pkz and active are written", async () => {
    await persistTrfImportInput(input([SWT_PLAYER]), { createdById: "u1" });
    expect(playerCreates[0]).toMatchObject({
      name: "Swt,Player",
      club: "Crafted Club",
      nationalId: "C0999-12",
      clubNumber: 42,
      pkz: "19900001",
      active: false,
      birthDate: null,
    });
  });

  it("the re-sync writes the same columns", async () => {
    await refreshTrfImportInput("t1", input([TRF_PLAYER, SWT_PLAYER]), { sourceContentHash: "h" });
    expect(playerCreates[0]).toEqual(TRF_COLUMNS);
    expect(playerCreates[1]).toMatchObject({ club: "Crafted Club", nationalId: "C0999-12", active: false });
  });

  it("an active player keeps active: true explicit only when set", () => {
    expect(importPlayerData({ ...TRF_PLAYER, active: true })).toMatchObject({ active: true });
    expect("active" in importPlayerData(TRF_PLAYER)).toBe(false);
  });
});

// An import is not a finish (the completion mail's clock, the badge hook).
describe("the status sync after an import", () => {
  it("the TRF / SWT import and its re-sync are synced as imports", async () => {
    await persistTrfImportInput(input([TRF_PLAYER]), { createdById: "u1" });
    await refreshTrfImportInput("t1", input([TRF_PLAYER]), { sourceContentHash: "h" });
    const calls = vi.mocked(syncTournamentStatus).mock.calls;
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(call[2]).toEqual({ imported: true });
  });
});
