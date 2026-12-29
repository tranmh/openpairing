import { describe, test, expect } from "vitest";
import type { TournamentRef } from "../map-evaluation";
import {
  formatResultToken,
  mapGame,
  normalizeColor,
  type RawGameBundle,
} from "../map-game";

const persons = (id: number) =>
  ({ 1: "10011111", 2: "10022222" })[id as 1 | 2] ?? null;
const tournaments = (id: number): TournamentRef | null =>
  id === 900123 ? { legacyId: 900123, observedAt: null } : null;

const bundle: RawGameBundle = {
  game: { id: 77001, idTournament: 900123, idAppointment: 501, board: 3 },
  results: [
    { idGame: 77001, idPerson: 1, color: 1, points: 1, rating: 1498 },
    { idGame: 77001, idPerson: 2, color: 0, points: 0, rating: 1602 },
  ],
  appointment: { id: 501, round: 4, appointment: "2019-02-10" },
  display: { id: 1, display: "1-0", pointsWhite: 1, pointsBlack: 0 },
};

describe("mapGame", () => {
  test("flattens game × results × appointment × resultsDisplay", () => {
    const result = mapGame(bundle, persons, tournaments);
    expect(result.kind).toBe("mapped");
    if (result.kind !== "mapped") return;
    expect(result.game).toEqual({
      legacyId: 77001,
      tournamentLegacyId: 900123,
      round: 4,
      board: 3,
      whitePkz: "10011111",
      blackPkz: "10022222",
      result: "1-0",
      pointsWhite: 1,
      pointsBlack: 0,
      playedOn: new Date("2019-02-10T00:00:00.000Z"),
    });
  });

  test("derives the result token when resultsDisplay is missing", () => {
    const result = mapGame(
      {
        ...bundle,
        display: null,
        results: [
          { idGame: 77001, idPerson: 1, color: "w", points: 0.5 },
          { idGame: 77001, idPerson: 2, color: "s", points: 0.5 },
        ],
      },
      persons,
      tournaments,
    );
    if (result.kind !== "mapped") throw new Error("expected mapped");
    expect(result.game).toMatchObject({
      result: "½-½",
      pointsWhite: 0.5,
      pointsBlack: 0.5,
    });
  });

  test("keeps a half-orphan game with the resolvable side only", () => {
    const result = mapGame(
      {
        ...bundle,
        results: [
          { idGame: 77001, idPerson: 1, color: 1, points: 1 },
          // Opponent was dropped by the Datenschutz gate.
          { idGame: 77001, idPerson: 999, color: 0, points: 0 },
        ],
      },
      persons,
      tournaments,
    );
    if (result.kind !== "mapped") throw new Error("expected mapped");
    expect(result.game).toMatchObject({
      whitePkz: "10011111",
      blackPkz: null,
    });
  });

  test("drops a fully orphaned game", () => {
    expect(
      mapGame(
        {
          ...bundle,
          results: [
            { idGame: 77001, idPerson: 998, color: 1, points: 1 },
            { idGame: 77001, idPerson: 999, color: 0, points: 0 },
          ],
        },
        persons,
        tournaments,
      ),
    ).toEqual({ kind: "skipped", reason: "orphan-players" });
  });

  test("drops a game with no results rows at all", () => {
    expect(
      mapGame({ ...bundle, results: [] }, persons, tournaments),
    ).toEqual({ kind: "skipped", reason: "orphan-players" });
  });

  test("drops a game whose results carry an unknown colour encoding", () => {
    expect(
      mapGame(
        {
          ...bundle,
          results: [
            { idGame: 77001, idPerson: 1, color: "?", points: 1 },
            { idGame: 77001, idPerson: 2, color: null, points: 0 },
          ],
        },
        persons,
        tournaments,
      ),
    ).toEqual({ kind: "skipped", reason: "orphan-players" });
  });

  test("drops a game whose tournament was not imported", () => {
    expect(
      mapGame(
        { ...bundle, game: { ...bundle.game, idTournament: 5 } },
        persons,
        tournaments,
      ),
    ).toEqual({ kind: "skipped", reason: "unknown-tournament" });
  });

  test("drops a game with neither a display token nor points", () => {
    expect(
      mapGame(
        {
          ...bundle,
          display: null,
          results: [{ idGame: 77001, idPerson: 1, color: 1, points: null }],
        },
        persons,
        tournaments,
      ),
    ).toEqual({ kind: "skipped", reason: "no-result" });
  });

  test("tolerates a missing appointment (round and date null)", () => {
    const result = mapGame(
      { ...bundle, appointment: null },
      persons,
      tournaments,
    );
    if (result.kind !== "mapped") throw new Error("expected mapped");
    expect(result.game).toMatchObject({ round: null, playedOn: null });
  });

  test("skips a game without a legacy id", () => {
    expect(
      mapGame(
        { ...bundle, game: { ...bundle.game, id: "" } },
        persons,
        tournaments,
      ),
    ).toEqual({ kind: "skipped", reason: "no-legacy-id" });
  });
});

describe("normalizeColor", () => {
  test.each([
    [1, "white"],
    ["1", "white"],
    ["w", "white"],
    ["WHITE", "white"],
    [0, "black"],
    [2, "black"],
    ["s", "black"],
    ["schwarz", "black"],
    ["x", null],
    [null, null],
  ])("%s → %s", (input, expected) => {
    expect(normalizeColor(input)).toBe(expected);
  });
});

describe("formatResultToken", () => {
  test.each([
    [1, 0, "1-0"],
    [0, 1, "0-1"],
    [0.5, 0.5, "½-½"],
    [0, 0, "0-0"],
  ])("%s/%s → %s", (w, b, expected) => {
    expect(formatResultToken(w, b)).toBe(expected);
  });

  test("returns null when both sides are unknown", () => {
    expect(formatResultToken(null, null)).toBeNull();
  });
});
