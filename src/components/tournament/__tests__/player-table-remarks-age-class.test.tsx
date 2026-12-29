import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ColumnDef } from "@tanstack/react-table";
import { buildPlayerColumns } from "../player-table-column-defs";
import type { Player, PlayerColumnsContext } from "../player-table-types";

/**
 * The remark and age-class columns of the players table
 * (docs/plans/jonas-swt-overwrite-remarks-age-class.md, Phase B). The staff
 * remark column is not built for a read-only viewer at all.
 */

const tr = ((key: string) => key) as unknown as PlayerColumnsContext["t"];

function ctx(over: Partial<PlayerColumnsContext> = {}): PlayerColumnsContext {
  return {
    t: tr,
    tc: tr,
    th: tr,
    canMove: false,
    hasRounds: false,
    isSchoolTournament: false,
    rrMode: "standard",
    readOnly: false,
    tournamentType: "SWISS",
    subgroups: [],
    ageClasses: [12, 18],
    ageClassCutoff: "2026-01-01T00:00:00.000Z",
    handleSetGroup: vi.fn(),
    handleAssignSubgroup: vi.fn(),
    handleEdit: vi.fn(),
    handleToggleActive: vi.fn(),
    handleDelete: vi.fn(),
    ...over,
  };
}

const ids = (cols: ColumnDef<Player>[]) =>
  cols.map((c) => c.id ?? (c as { accessorKey?: string }).accessorKey);

const player = (over: Partial<Player>): Player =>
  ({ id: "p", name: "P", startingRank: 1, active: true, birthDate: null, ...over }) as Player;

function column(cols: ColumnDef<Player>[], id: string) {
  const col = cols.find((c) => (c.id ?? (c as { accessorKey?: string }).accessorKey) === id);
  if (!col) throw new Error(`no column ${id}`);
  return col as ColumnDef<Player> & { accessorFn: (row: Player) => unknown };
}

function cellText(col: ReturnType<typeof column>, row: Player): string {
  const value = col.accessorFn(row);
  const out = (col.cell as (c: unknown) => unknown)({ row: { original: row }, getValue: () => value });
  return typeof out === "string" ? out : renderToStaticMarkup(out as React.ReactElement);
}

describe("remark columns", () => {
  test("staff: both remark columns are built", () => {
    expect(ids(buildPlayerColumns(ctx()))).toEqual(expect.arrayContaining(["publicRemark", "staffRemark"]));
  });

  test("read-only viewer: no staff remark column, the public one stays", () => {
    const cols = ids(buildPlayerColumns(ctx({ readOnly: true })));
    expect(cols).toContain("publicRemark");
    expect(cols).not.toContain("staffRemark");
  });

  test("remark cells show the text with the full text on hover", () => {
    const cols = buildPlayerColumns(ctx());
    const html = cellText(column(cols, "staffRemark"), player({ staffRemark: "pays on site" }));
    expect(html).toContain('title="pays on site"');
    expect(cellText(column(cols, "publicRemark"), player({ publicRemark: null }))).toBe("");
  });
});

describe("age-class column", () => {
  const cols = buildPlayerColumns(ctx());
  const age = column(cols, "ageClass");

  test("youngest class the player fits; – without one or without a birth date", () => {
    expect(cellText(age, player({ birthDate: "2015-03-01T00:00:00.000Z" }))).toBe("U12");
    expect(cellText(age, player({ birthDate: "2008-01-01T00:00:00.000Z" }))).toBe("U18");
    expect(cellText(age, player({ birthDate: "2007-12-31T00:00:00.000Z" }))).toBe("–");
    expect(cellText(age, player({ birthDate: null }))).toBe("–");
  });

  test("sorts by the class (years), players without one last", () => {
    expect(age.accessorFn(player({ birthDate: "2015-03-01T00:00:00.000Z" }))).toBe(12);
    expect(age.accessorFn(player({ birthDate: null }))).toBeUndefined();
    expect((age as { sortUndefined?: unknown }).sortUndefined).toBe("last");
  });

  test("covers every tournament type (one PlayerTable for all seven)", () => {
    for (const type of ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"]) {
      const built = ids(buildPlayerColumns(ctx({ tournamentType: type })));
      expect(built, type).toEqual(expect.arrayContaining(["ageClass", "publicRemark", "staffRemark"]));
    }
  });
});
