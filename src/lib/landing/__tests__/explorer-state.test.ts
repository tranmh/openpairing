import { describe, it, expect } from "vitest";
import {
  DEFAULT_FILTER,
  DEFAULT_PAGE,
  isDefaultState,
  parseFilter,
  parsePage,
  parseView,
  serializeQuery,
} from "../explorer-state";

function urlSearchParams(qs: string): URLSearchParams {
  return new URLSearchParams(qs);
}

describe("parseFilter", () => {
  it("returns the default filter for an empty query string", () => {
    expect(parseFilter(urlSearchParams(""))).toEqual(DEFAULT_FILTER);
  });

  it("reads q, type, status, sort", () => {
    const f = parseFilter(urlSearchParams("q=berlin&type=SWISS,KNOCKOUT&status=IN_PROGRESS&sort=name_asc"));
    expect(f).toEqual({
      q: "berlin",
      types: ["SWISS", "KNOCKOUT"],
      statuses: ["IN_PROGRESS"],
      sort: "name_asc",
    });
  });

  it("drops unknown type / status values", () => {
    const f = parseFilter(urlSearchParams("type=SWISS,FAKE&status=COMPLETED,WHATEVER"));
    expect(f.types).toEqual(["SWISS"]);
    expect(f.statuses).toEqual(["COMPLETED"]);
  });

  it("falls back to date_desc on unknown sort", () => {
    expect(parseFilter(urlSearchParams("sort=bogus")).sort).toBe("date_desc");
  });
});

describe("parsePage", () => {
  it("defaults to 1 when missing", () => {
    expect(parsePage(urlSearchParams(""))).toBe(DEFAULT_PAGE);
  });

  it("parses a numeric page", () => {
    expect(parsePage(urlSearchParams("page=3"))).toBe(3);
  });

  it("clamps to >= 1 (negative becomes 1)", () => {
    expect(parsePage(urlSearchParams("page=-5"))).toBe(1);
  });

  it("falls back to 1 when non-numeric", () => {
    expect(parsePage(urlSearchParams("page=abc"))).toBe(1);
  });

  it("clamps page=0 to 1 (not passed through as 0)", () => {
    expect(parsePage(urlSearchParams("page=0"))).toBe(1);
  });

  it("truncates a fractional page instead of rounding", () => {
    // parseInt already stops at the decimal point, so "2.9" parses as 2 —
    // pin this so a future switch to Number()/parseFloat can't silently
    // round up to 3.
    expect(parsePage(urlSearchParams("page=2.9"))).toBe(2);
  });

  it("has no upper bound — an absurdly large page passes through unclamped", () => {
    // parsePage itself does not cap against a known total (it can't — the
    // total isn't known until the DB query runs); the page.tsx caller relies
    // on Prisma's skip/take just returning an empty page rather than
    // crashing for a huge offset. Documented here so a future refactor that
    // adds bounds elsewhere doesn't accidentally assume parsePage already
    // clamps the top end.
    expect(parsePage(urlSearchParams("page=99999999999999999999999999999"))).toBeGreaterThan(1);
  });
});

describe("serializeQuery", () => {
  it("returns empty for the default state on page 1", () => {
    expect(serializeQuery(DEFAULT_FILTER, 1)).toBe("");
  });

  it("preserves search query", () => {
    expect(serializeQuery({ ...DEFAULT_FILTER, q: "berlin" }, 1)).toBe("?q=berlin");
  });

  it("preserves page when > 1", () => {
    expect(serializeQuery(DEFAULT_FILTER, 3)).toBe("?page=3");
  });

  it("preserves sort when not default", () => {
    expect(serializeQuery({ ...DEFAULT_FILTER, sort: "size_desc" }, 1)).toBe(
      "?sort=size_desc",
    );
  });

  it("omits page=1 to keep the canonical URL clean", () => {
    expect(serializeQuery(DEFAULT_FILTER, 1)).toBe("");
  });
});

describe("parseView", () => {
  it("defaults to grid when the param is missing", () => {
    expect(parseView(urlSearchParams(""))).toBe("grid");
  });

  it("defaults to grid for an unrecognised value", () => {
    expect(parseView(urlSearchParams("view=calendar"))).toBe("grid");
    expect(parseView(urlSearchParams("view=bogus"))).toBe("grid");
  });

  it("returns map only for the exact value 'map'", () => {
    expect(parseView(urlSearchParams("view=map"))).toBe("map");
  });
});

describe("serializeQuery view param", () => {
  it("omits view when grid (default)", () => {
    expect(serializeQuery(DEFAULT_FILTER, 1, "grid")).toBe("");
    // Regression: the 2-arg form still works and defaults to grid.
    expect(serializeQuery(DEFAULT_FILTER, 1)).toBe("");
  });

  it("includes view=map when the map is active", () => {
    expect(serializeQuery(DEFAULT_FILTER, 1, "map")).toBe("?view=map");
  });

  it("appends view=map alongside other params", () => {
    expect(serializeQuery({ ...DEFAULT_FILTER, q: "berlin" }, 1, "map")).toBe(
      "?q=berlin&view=map",
    );
  });
});

describe("round-trip: parse(serialize(state)) === state", () => {
  it("survives a full filter+page round-trip", () => {
    const state = {
      filter: {
        q: "berlin",
        types: ["SWISS" as const, "KNOCKOUT" as const],
        statuses: ["COMPLETED" as const],
        sort: "size_desc" as const,
      },
      page: 4,
    };
    const qs = serializeQuery(state.filter, state.page);
    // Strip leading "?" because URLSearchParams accepts both forms but our
    // helper produces the leading "?".
    const params = urlSearchParams(qs.replace(/^\?/, ""));
    expect(parseFilter(params)).toEqual(state.filter);
    expect(parsePage(params)).toBe(state.page);
  });
});

describe("isDefaultState", () => {
  it("is true for the default filter on page 1", () => {
    expect(isDefaultState(DEFAULT_FILTER, 1)).toBe(true);
  });

  it("is false when page > 1", () => {
    // This is the regression we are fixing: clicking Next must put the
    // explorer into a non-default state so the client fetch runs.
    expect(isDefaultState(DEFAULT_FILTER, 2)).toBe(false);
  });

  it("is false when any filter is set", () => {
    expect(isDefaultState({ ...DEFAULT_FILTER, q: "x" }, 1)).toBe(false);
    expect(isDefaultState({ ...DEFAULT_FILTER, types: ["SWISS"] }, 1)).toBe(false);
    expect(isDefaultState({ ...DEFAULT_FILTER, statuses: ["COMPLETED"] }, 1)).toBe(
      false,
    );
    expect(isDefaultState({ ...DEFAULT_FILTER, sort: "name_asc" }, 1)).toBe(false);
  });
});
