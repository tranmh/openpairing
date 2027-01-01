import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";

/**
 * The read-only (foreign ARBITER) view of the players page.
 *
 * A foreign arbiter viewing someone else's tournament gets `readOnly: true`
 * from getTournamentAccess(). The mutating APIs already 403 for them; this
 * is the UI half (defense in depth): every mutating affordance must be
 * removed at the rendering level — not merely disabled — while every read
 * affordance (search, column picker, category filter) stays.
 *
 * PlayerTable is mounted with src/test/component-harness.ts (no DOM): its
 * effects run on `runEffects()` to see which requests the table would send,
 * and a re-render with one prop changed shows whether a memo was recomputed
 * (the columns TanStack Table receives are recorded). Closed dialogs render
 * nothing statically, so the dialogs whose mounting matters are replaced by
 * markers.
 */

vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);

/** The columns PlayerTable hands TanStack Table, one entry per render. */
const tableColumns = vi.hoisted(() => [] as unknown[]);
vi.mock("@tanstack/react-table", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-table")>();
  return {
    ...actual,
    useReactTable: (options: Parameters<typeof actual.useReactTable>[0]) => {
      tableColumns.push(options.columns);
      return actual.useReactTable(options);
    },
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/tournaments/t1/players",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

vi.mock("../player-table-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../player-table-api")>()),
  fetchRatingLists: vi.fn(async () => ({ ok: true, data: [] })),
}));

/** Rating lists the update-ratings dropdown offers (normally fetched in an effect). */
const injected: { ratingLists: unknown[] | null } = { ratingLists: null };
vi.mock("../use-player-actions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../use-player-actions")>();
  return {
    ...actual,
    usePlayerActions: (args: Parameters<typeof actual.usePlayerActions>[0]) => {
      const actions = actual.usePlayerActions(args);
      if (!injected.ratingLists) return actions;
      return { ...actions, ratingLists: injected.ratingLists, visibleRatingLists: injected.ratingLists };
    },
  };
});

vi.mock("../player-form", () => ({ PlayerForm: () => <div data-mounted="PlayerForm" /> }));
vi.mock("../player-import-dialog", () => ({
  PlayerImportDialog: () => <div data-mounted="PlayerImportDialog" />,
}));
vi.mock("../resort-starting-rank-dialog", () => ({
  ResortStartingRankDialog: () => <div data-mounted="ResortStartingRankDialog" />,
}));
// A controlled AlertDialog (`open` prop) is a confirmation driven by table
// state — the bulk activate / deactivate / delete confirmation. The
// uncontrolled ones (randomize, per-row delete) open from their own trigger.
vi.mock("@/components/ui/alert-dialog", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui/alert-dialog")>();
  return {
    ...actual,
    AlertDialog: (props: React.ComponentProps<typeof actual.AlertDialog>) => (
      <div data-alert-dialog={props.open === undefined ? "uncontrolled" : "controlled"}>
        <actual.AlertDialog {...props} />
      </div>
    ),
  };
});

const db = vi.hoisted(() => ({
  tournament: { findUnique: vi.fn(), findMany: vi.fn() },
  stage: { findFirst: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db }));

vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => null) }));

const getTournamentAccess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess }));

vi.mock("@/lib/club-rating/seeding", () => ({ isSeededByClubRating: vi.fn(async () => false) }));

import { PlayerTable } from "../player-table";
import { fetchRatingLists } from "../player-table-api";
import PlayersPage from "@/app/(dashboard)/tournaments/[id]/players/page";
import { byType, findAll, mountComponent } from "@/test/component-harness";

beforeEach(() => {
  tableColumns.length = 0;
  injected.ratingLists = null;
  vi.mocked(fetchRatingLists).mockClear();
});

const PLAYERS = [
  { id: "p1", name: "Alpha, Anna", ratingNational: 2210, ratingInternational: 2250, startingRank: 1, active: true, group: "A" },
  { id: "p2", name: "Beta, Bert", ratingNational: 1980, ratingInternational: 0, startingRank: 2, active: true, group: "B" },
].map((p) => ({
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
  subgroupId: null,
  type: null,
  pointsAdd: null,
  ...p,
}));

const RATING_LISTS = [{ id: "rl1", type: "DSB", validityPeriod: "2026-Q2", importedAt: "2026-06-01T00:00:00.000Z" }];

type TableProps = React.ComponentProps<typeof PlayerTable>;

function tableProps(props: Record<string, unknown> = {}): TableProps {
  return {
    tournamentId: "t1",
    tournamentType: "SWISS",
    publicSlug: "example-open",
    initialPlayers: PLAYERS as never,
    ageGroups: [],
    ...props,
  } as TableProps;
}

/** Mount the table with `props`. */
const mountTable = (props: Record<string, unknown> = {}) => mountComponent(PlayerTable, tableProps(props));

/** The markup of a freshly mounted table. */
function render(props: Record<string, unknown> = {}): string {
  return mountTable(props).render().html;
}

/** The mutating toolbar group: every one of these must vanish for a read-only viewer. */
const MUTATING_TOOLBAR = [
  "player.updateRatings",
  "player.autoAssignGroups",
  "player.resortStartingRank",
  "player.randomize",
  "player.subgroups",
  "player.importPlayers",
  "player.resetSnapshot",
  "player.bulkActions",
  "player.addPlayer",
];

/**
 * Render with every toolbar button reachable (lists, Scheveningen, snapshot,
 * pre-R1): a Swiss (subgroups) and a Scheveningen round robin (auto-assign is
 * offered for that one only, review item (i)), markup of both joined.
 */
function renderFullToolbar(readOnly: boolean | undefined): string {
  injected.ratingLists = RATING_LISTS;
  const players = PLAYERS.map((p) => ({ ...p, ratingNationalAtStart: 2000 }));
  return (["SWISS", "ROUND_ROBIN"] as const)
    .map((tournamentType) =>
      render({
        ...(readOnly === undefined ? {} : { readOnly }),
        tournamentType,
        rrMode: "scheveningen",
        hasRounds: false,
        initialPlayers: players,
      }),
    )
    .join("\n");
}

describe("players page wires readOnly from getTournamentAccess", () => {
  function tournamentRow() {
    return {
      id: "t1",
      name: "Example Open",
      type: "SWISS",
      status: "IN_PROGRESS",
      publicSlug: "example-open",
      rounds: 7,
      eventId: null,
      players: [],
      roundsList: [],
      categoryConfigs: [],
      subgroups: [],
      _count: { teams: 0 },
      ageGroups: null,
      cutoffDate: null,
      dateFrom: new Date("2026-07-01T00:00:00Z"),
      isSchoolTournament: false,
      sortingDisplay: "NATIONAL_RATING",
      rrSortOrder: "rank",
      fideRatingType: null,
      pairingEngine: "BBP",
      fideMode: "NONE",
      timeControlType: null,
      federation: "GER",
      registrationOpen: false,
      checkInEnabled: false,
    };
  }

  /** The props the page hands to PlayerTable (the element tree, not rendered further). */
  async function playerTableProps(): Promise<Record<string, unknown>> {
    db.tournament.findUnique.mockResolvedValue(tournamentRow());
    db.stage.findFirst.mockResolvedValue(null);
    const tree = await PlayersPage({ params: Promise.resolve({ id: "t1" }) });
    const found = findAll(tree, byType(PlayerTable));
    expect(found).toHaveLength(1);
    return found[0].props;
  }

  it("asks getTournamentAccess for this tournament", async () => {
    getTournamentAccess.mockResolvedValue({ readOnly: false, access: "OWNER" });
    await playerTableProps();
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
  });

  it("passes the access's readOnly down to PlayerTable", async () => {
    getTournamentAccess.mockResolvedValue({ readOnly: true, access: "READ_ONLY" });
    expect((await playerTableProps()).readOnly).toBe(true);
    getTournamentAccess.mockResolvedValue({ readOnly: false, access: "OWNER" });
    expect((await playerTableProps()).readOnly).toBe(false);
  });

  it("missing access sends the visitor to the public view", async () => {
    getTournamentAccess.mockResolvedValue(null);
    await expect(playerTableProps()).rejects.toThrow("redirect:/public/tournaments/t1");
  });
});

describe("PlayerTable readOnly prop", () => {
  it("defaults to editable when readOnly is omitted", () => {
    const html = renderFullToolbar(undefined);
    for (const key of MUTATING_TOOLBAR) expect(html, key).toContain(key);
  });

  it("omits the actions column (edit / withdraw / delete) entirely when readOnly", () => {
    const rw = render({ readOnly: false });
    expect(rw).toContain('aria-label="common.edit"');
    expect(rw).toContain('aria-label="player.withdraw"');
    expect(rw).toContain('aria-label="common.delete"');
    const ro = render({ readOnly: true });
    expect(ro).not.toContain('aria-label="common.edit"');
    expect(ro).not.toContain('aria-label="player.withdraw"');
    expect(ro).not.toContain('aria-label="common.delete"');
    // Removed from the columns, not hidden: one header cell fewer.
    const headers = (html: string) => (html.match(/<th\b/g) ?? []).length;
    expect(headers(rw) - headers(ro)).toBeGreaterThanOrEqual(1);
  });

  it("rebuilds the columns when readOnly changes (no stale actions column)", () => {
    const table = mountTable({ readOnly: false });
    expect(table.render().html).toContain('aria-label="common.edit"');
    // Control: the same props again reuse the memoized columns — so the
    // check below is about readOnly, not about a memo that never caches.
    table.render(tableProps({ readOnly: false }));
    expect(tableColumns).toHaveLength(2);
    expect(tableColumns[1]).toBe(tableColumns[0]);
    // Same mounted table, re-rendered read-only.
    const ro = table.render(tableProps({ readOnly: true })).html;
    expect(tableColumns[2]).not.toBe(tableColumns[1]);
    expect(ro).not.toContain('aria-label="common.edit"');
    expect(ro).not.toContain('aria-label="common.delete"');
  });

  it("gates the mutating toolbar group (update ratings, resort, import, bulk, add, …)", () => {
    const rw = renderFullToolbar(false);
    const ro = renderFullToolbar(true);
    for (const key of MUTATING_TOOLBAR) {
      expect(rw, key).toContain(key);
      expect(ro, key).not.toContain(key);
    }
  });

  it("keeps read affordances (search, column picker, filter) for a read-only viewer", () => {
    const ro = render({ readOnly: true });
    expect(ro).toContain('placeholder="player.searchPlaceholder"');
    expect(ro).toContain("player.columns");
    expect(ro).toContain('data-testid="players-filter-trigger"');
    // …and the rows themselves.
    expect(ro).toContain("Alpha, Anna");
  });

  it("hides the empty-state add button when readOnly", () => {
    const rw = render({ readOnly: false, initialPlayers: [] });
    const ro = render({ readOnly: true, initialPlayers: [] });
    expect(rw).toContain("player.noPlayers");
    expect(ro).toContain("player.noPlayers");
    expect(rw).toMatch(/<div class="bg-empty">[\s\S]*player\.addPlayer/);
    expect(ro).not.toContain("player.addPlayer");
  });

  it("renders the Scheveningen group cell as plain text when readOnly", () => {
    const chip = /<button type="button" class="bg-chip on"[^>]*>A<\/button>/;
    expect(render({ readOnly: false, rrMode: "scheveningen" })).toMatch(chip);
    const ro = render({ readOnly: true, rrMode: "scheveningen" });
    expect(ro).not.toContain("bg-chip");
    expect(ro).toMatch(/<td>A<\/td>/);
  });

  it("does not mount the mutating dialogs when readOnly", () => {
    const props = { hasRounds: true, publicSlug: "example-open" };
    const rw = render({ ...props, readOnly: false });
    const ro = render({ ...props, readOnly: true });
    for (const dialog of ["PlayerForm", "PlayerImportDialog", "ResortStartingRankDialog"]) {
      expect(rw, dialog).toContain(`data-mounted="${dialog}"`);
      expect(ro, dialog).not.toContain(`data-mounted="${dialog}"`);
    }
    // The bulk activate / deactivate / delete confirmation.
    expect(rw).toContain('data-alert-dialog="controlled"');
    expect(ro).not.toContain("data-alert-dialog");
  });

  it("skips the rating-lists fetch when readOnly", async () => {
    const ro = mountTable({ readOnly: true });
    ro.render();
    ro.runEffects();
    expect(fetchRatingLists).not.toHaveBeenCalled();

    const rw = mountTable({ readOnly: false });
    rw.render();
    rw.runEffects();
    expect(fetchRatingLists).toHaveBeenCalledTimes(1);
  });

  it("fetches only the non-empty rating lists", async () => {
    const fetchImpl = vi.fn(async () => new Response("[]", { status: 200 }));
    const { fetchRatingLists: real } =
      await vi.importActual<typeof import("../player-table-api")>("../player-table-api");
    await real({ fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(String((fetchImpl.mock.calls[0] as unknown[])[0])).toBe("/api/rating-lists?nonEmpty=1");
  });
});
