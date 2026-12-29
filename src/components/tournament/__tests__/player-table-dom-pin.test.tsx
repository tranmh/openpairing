import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { digestRow, normalizeReactIds, pinDateFormatting } from "@/test/dom-pin";

/**
 * Byte-level DOM pin for PlayerTable, written BEFORE the component split
 * (docs/plans/maintainability-refactoring.md, Issue 5 / E3B). The split —
 * types, player-table-api.ts, use-player-actions.ts, buildPlayerColumns(ctx),
 * toolbar and dialogs — must not change a single byte of any cell below.
 *
 * Static rendering covers the first render from props: toolbar (search,
 * column picker, filter, the mutating group), starting-order notice, the
 * TanStack table with every default-visible column and the per-row actions,
 * empty state, read-only gating, subgroup column and the school relabelling.
 *
 * Not covered (effects / events never run under renderToStaticMarkup):
 * the rating-lists fetch (so the update-ratings dropdown has no list items),
 * every open dialog or sheet (PlayerForm, import, move, resort, bulk confirm,
 * reset snapshot, FIDE break-glass, subgroup manager), sorting / filtering /
 * column-visibility changes, row selection and the bulk bar it reveals.
 * Those paths are covered by the Playwright UI specs listed in
 * docs/plans/client-refactor-source-text-tests.md.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/tournaments/t1/players",
  useSearchParams: () => new URLSearchParams(),
}));

import { PlayerTable } from "../player-table";

let restoreDates: () => void;
beforeAll(() => {
  vi.useFakeTimers({ now: new Date("2026-06-15T12:00:00Z"), toFake: ["Date"] });
  restoreDates = pinDateFormatting();
});
afterAll(() => {
  restoreDates();
  vi.useRealTimers();
});

const ALL_TYPES = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;

const base = {
  title: null,
  ratingNationalAtStart: null,
  ratingInternationalAtStart: null,
  fideId: null,
  nationalId: null,
  birthDate: null,
  federation: null,
  sex: null,
  email: null,
  club: null,
  clubNumber: null,
  klassenstufe: null,
  kFactor: null,
  group: null,
  subgroupId: null,
  type: null,
  pointsAdd: null,
};

/** Sorted by national rating (the default sorting display), so no notice. */
const PLAYERS = [
  {
    ...base,
    id: "p1",
    name: "Alpha, Anna",
    title: "WGM",
    ratingNational: 2210,
    ratingInternational: 2250,
    ratingNationalAtStart: 2200,
    ratingInternationalAtStart: 2240,
    fideId: "1234567",
    nationalId: "C0101-123",
    birthDate: "1990-04-12T00:00:00.000Z",
    federation: "GER",
    sex: "F",
    email: "anna@example.org",
    club: "SK Example",
    clubNumber: 12345,
    klassenstufe: "10",
    kFactor: 20,
    group: "A",
    subgroupId: "sg1",
    startingRank: 1,
    active: true,
  },
  {
    ...base,
    id: "p2",
    name: "Beta, Bert",
    ratingNational: 1980,
    ratingInternational: 0,
    nationalId: "C0101-456",
    birthDate: "2012-09-30T00:00:00.000Z",
    federation: "GER",
    sex: "M",
    club: "SV Sample",
    clubNumber: 23456,
    klassenstufe: "6",
    group: "B",
    subgroupId: "sg2",
    type: "U14",
    startingRank: 2,
    pointsAdd: 0.5,
    active: true,
  },
  // Withdrawn player (inactive).
  {
    ...base,
    id: "p3",
    name: "Gamma, Gina",
    ratingNational: 1750,
    ratingInternational: 1800,
    fideId: "7654321",
    federation: "AUT",
    sex: "F",
    club: "SK Example",
    group: "A",
    startingRank: 3,
    active: false,
  },
  // Unrated, manually added (no ids, no club).
  {
    ...base,
    id: "p4",
    name: "Delta, Dirk",
    ratingNational: 0,
    ratingInternational: 0,
    startingRank: 4,
    active: true,
  },
];

/** Same players, but the starting list is not sorted by rating (pre-R1 notice). */
const UNSORTED = PLAYERS.map((p, i) =>
  i === 1 ? { ...p, ratingNational: 2400, ratingInternational: 2380 } : p,
);

const SUBGROUPS = [
  { id: "sg1", name: "Gruppe Nord", players: [{ id: "p1", name: "Alpha, Anna", startingRank: 1 }] },
  { id: "sg2", name: "Gruppe Süd", players: [{ id: "p2", name: "Beta, Bert", startingRank: 2 }] },
];

const CATEGORIES = [
  { id: "c1", type: "AGE" as const, name: "U14", maxValue: 14 },
  { id: "c2", type: "RATING" as const, name: "U2000", maxValue: 2000, minValue: null },
];

function renderTable(props: Record<string, unknown>): string {
  return normalizeReactIds(
    renderToStaticMarkup(
      <PlayerTable
        tournamentId="t1"
        publicSlug="example-open-2026"
        initialPlayers={PLAYERS as never}
        ageGroups={[]}
        {...props}
      />,
    ),
  );
}

interface Cell {
  type: (typeof ALL_TYPES)[number];
  hasRounds: boolean;
  readOnly: boolean;
  school: boolean;
  subgroups: boolean;
}

function cell(c: Cell, extra: Record<string, unknown> = {}): string {
  return renderTable({
    tournamentType: c.type,
    hasRounds: c.hasRounds,
    readOnly: c.readOnly,
    isSchoolTournament: c.school,
    initialSubgroups: c.subgroups ? SUBGROUPS : [],
    ...extra,
  });
}

function label(c: Cell): string {
  return [c.type, c.hasRounds ? "rounds" : "pre", c.readOnly ? "ro" : "rw", c.school && "school", c.subgroups && "subgroups"]
    .filter(Boolean)
    .join("/");
}

/** Extra props applied per type on top of the base cell (editable, pre-R1). */
const VARIANTS: Record<string, Record<string, unknown>> = {
  empty: { initialPlayers: [] },
  unsortedNotice: { initialPlayers: UNSORTED },
  unsortedNoticeIntRating: { initialPlayers: UNSORTED, sortingDisplay: "INTERNATIONAL_RATING", fideRatingType: "FIDE_RAPID" },
  scheveningen: { rrMode: "scheveningen" },
  rrByRating: { rrSortOrder: "rating" },
  rrGrouped: { rrGrouped: true, rrSortOrder: "random" },
  moveTargets: { hasEvent: true, moveTargets: [{ id: "t2", name: "Example B-Open", type: "SWISS" }] },
  eventWithoutTargets: { hasEvent: true, moveTargets: [] },
  categories: { categories: CATEGORIES, ageGroups: ["U14", "U18"] },
  fideJavafo: { fideModeActive: true, pairingEngine: "JAVAFO", initialSubgroups: SUBGROUPS },
};

describe("fixture sanity", () => {
  it("renders every player row and gates the actions on readOnly", () => {
    const rw = cell({ type: "SWISS", hasRounds: false, readOnly: false, school: false, subgroups: false });
    for (const name of ["Alpha, Anna", "Beta, Bert", "Gamma, Gina", "Delta, Dirk"]) expect(rw).toContain(name);
    const ro = cell({ type: "SWISS", hasRounds: false, readOnly: true, school: false, subgroups: false });
    expect(ro).not.toBe(rw);
    expect(ro).not.toContain("player.addPlayer");
  });

  it("the unsorted fixture triggers the starting-order notice pre-R1", () => {
    const sorted = renderTable({ tournamentType: "SWISS" });
    const unsorted = renderTable({ tournamentType: "SWISS", initialPlayers: UNSORTED });
    expect(unsorted).not.toBe(sorted);
  });

  it("is deterministic across renders", () => {
    const c: Cell = { type: "ROUND_ROBIN", hasRounds: true, readOnly: false, school: true, subgroups: true };
    expect(cell(c)).toBe(cell(c));
  });
});

describe("representative full snapshots", () => {
  it("SWISS, pre-R1, editable, subgroups", () => {
    expect(cell({ type: "SWISS", hasRounds: false, readOnly: false, school: false, subgroups: true })).toMatchSnapshot();
  });

  it("ROUND_ROBIN scheveningen, rounds, read-only, school", () => {
    expect(
      cell({ type: "ROUND_ROBIN", hasRounds: true, readOnly: true, school: true, subgroups: false }, { rrMode: "scheveningen" }),
    ).toMatchSnapshot();
  });

  it("SWISS_TEAM, rounds, editable", () => {
    expect(cell({ type: "SWISS_TEAM", hasRounds: true, readOnly: false, school: false, subgroups: false })).toMatchSnapshot();
  });

  it("KNOCKOUT, empty player list, editable", () => {
    expect(renderTable({ tournamentType: "KNOCKOUT", initialPlayers: [] })).toMatchSnapshot();
  });
});

describe("digest matrices", () => {
  it("7 types × hasRounds × readOnly × school × subgroups", () => {
    const rows: string[] = [];
    const bools = [false, true];
    for (const type of ALL_TYPES) {
      for (const hasRounds of bools) {
        for (const readOnly of bools) {
          for (const school of bools) {
            for (const subgroups of bools) {
              const c: Cell = { type, hasRounds, readOnly, school, subgroups };
              rows.push(digestRow(label(c), cell(c)));
            }
          }
        }
      }
    }
    expect(rows.join("\n")).toMatchSnapshot();
  });

  it(`7 types × ${Object.keys(VARIANTS).length} prop variants × readOnly × hasRounds`, () => {
    const rows: string[] = [];
    for (const type of ALL_TYPES) {
      for (const [name, extra] of Object.entries(VARIANTS)) {
        for (const readOnly of [false, true]) {
          for (const hasRounds of [false, true]) {
            const c: Cell = { type, hasRounds, readOnly, school: false, subgroups: false };
            rows.push(digestRow(`${label(c)}/${name}`, cell(c, extra)));
          }
        }
      }
    }
    expect(rows.join("\n")).toMatchSnapshot();
  });
});
