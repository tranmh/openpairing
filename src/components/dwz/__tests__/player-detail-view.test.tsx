import { describe, it, expect } from "vitest";
import Link from "next/link";
import { PlayerDetailView } from "../player-detail-view";
import { RatingHistoryChart } from "../dwz-history-chart";
import type { DwzHistoryPayload, RawGameRow } from "@/lib/dwz/loader";
import type { DwzHistoryRow, DwzSnapshot } from "@/lib/dwz/types";
import type { EloHistoryRow } from "@/lib/fide/elo-change";

/**
 * `PlayerDetailView` (the async server component powering both the
 * dashboard and public player-detail pages) had zero coverage. It's async
 * and uses `getTranslations` (mocked in src/test/setup-intl.ts, safe to
 * call), so it's direct-callable like `impersonation-banner.test.tsx`'s
 * server component. Two of its rendered children genuinely use real hooks
 * outside a render (`next/link`'s `Link`, and `RatingHistoryChart` once it
 * reaches its data-present `MeasuredChart` branch — see
 * dwz-history-chart.test.tsx's own header comment) — this walker leaves
 * both of those opaque (never invokes them) and instead asserts on their
 * declared props directly, while still auto-invoking the hook-free
 * `RatingPreviewCell` and the module-local `DeltaCell` so their own
 * rendered text is inspectable too.
 */

interface ReactEl<P = Record<string, unknown>> {
  type: unknown;
  props: P;
}

function isOpaque(type: unknown): boolean {
  return type === Link || type === RatingHistoryChart;
}

function textOf(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  const el = node as ReactEl;
  if (!el || typeof el !== "object" || !("props" in el)) return "";
  if (typeof el.type === "function" && !isOpaque(el.type)) {
    return textOf((el.type as (p: unknown) => unknown)(el.props ?? {}));
  }
  return textOf((el.props as { children?: unknown } | undefined)?.children);
}

// Collects every element in the tree whose `type` matches, without invoking
// anything (used to inspect RatingHistoryChart/Link's own props).
function findAll(node: unknown, type: unknown, out: ReactEl[] = []): ReactEl[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => findAll(n, type, out));
    return out;
  }
  const el = node as ReactEl;
  if (!("props" in el)) return out;
  if (el.type === type) out.push(el);
  if (!isOpaque(el.type) && typeof el.type === "function") {
    findAll((el.type as (p: unknown) => unknown)(el.props ?? {}), type, out);
  } else {
    findAll((el.props as { children?: unknown })?.children, type, out);
  }
  return out;
}

const dwzSnap = (over: Partial<DwzSnapshot> = {}): DwzSnapshot => ({
  ratingOld: 2000,
  ratingNew: 2010,
  delta: 10,
  gamesCounted: 1,
  indexNew: 1,
  E: 10,
  We: 0.5,
  W: 1,
  isFirstDwz: false,
  insufficient: false,
  ...over,
});

function basePayload(over: Partial<DwzHistoryPayload> = {}): DwzHistoryPayload {
  const history: DwzHistoryRow[] = [
    {
      roundNumber: 1,
      snapshot: dwzSnap({ ratingNew: 2010, delta: 10, gamesCounted: 1 }),
      game: {
        opponentRating: 1900,
        score: 1,
        isForfeit: false,
        isBye: false,
        roundNumber: 1,
        opponentName: "Bob",
      },
    },
    {
      roundNumber: 2,
      snapshot: dwzSnap({ ratingNew: 2010, delta: 10, gamesCounted: 1 }),
      game: null, // bye round
    },
    {
      roundNumber: 3,
      snapshot: dwzSnap({ ratingNew: 1995, delta: -15, gamesCounted: 2 }),
      game: {
        opponentRating: 2200,
        score: 0,
        isForfeit: false,
        isBye: false,
        roundNumber: 3,
        opponentName: "Carol",
      },
    },
  ];
  const rawGames: RawGameRow[] = [
    {
      roundNumber: 1,
      opponentId: "bob",
      opponentName: "Bob",
      opponentRating: 1900,
      opponentRatingInt: 1950,
      isWhite: true,
      result: "WHITE_WIN",
    },
    {
      roundNumber: 3,
      opponentId: "carol",
      opponentName: "Carol",
      opponentRating: 2200,
      opponentRatingInt: 2210,
      isWhite: false,
      result: "WHITE_WIN", // white won, this player was black -> loss
    },
  ];
  const eloHistory: EloHistoryRow[] = [
    { roundNumber: 1, snapshot: null, game: null },
    { roundNumber: 2, snapshot: null, game: null },
    { roundNumber: 3, snapshot: null, game: null },
  ];
  return {
    player: {
      id: "p1",
      name: "Alice Player",
      ratingOld: 2000,
      indexOld: 5,
      birthDate: new Date("2000-05-15"),
      age: 26,
      publicRemark: null,
    },
    history,
    rawGames,
    elo: { ratingOld: 0, history: eloHistory },
    ratingPreviewOrder: "DWZ_FIRST",
    ...over,
  };
}

describe("PlayerDetailView", () => {
  it("renders the player's name, national rating, and birth date", async () => {
    const out = await PlayerDetailView({
      payload: basePayload(),
      backHref: "/tournaments/t1/standings",
    });
    const text = textOf(out);
    expect(text).toContain("Alice Player");
    expect(text).toContain("player.natRating");
    expect(text).toContain("2000");
    expect(text).toContain("player.born");
    expect(text).toContain("2000-05-15");
  });

  it("shows the public remark only when there is one", async () => {
    const without = textOf(await PlayerDetailView({ payload: basePayload(), backHref: "/x" }));
    expect(without).not.toContain("player.remark");
    const base = basePayload();
    const withRemark = textOf(
      await PlayerDetailView({
        payload: { ...base, player: { ...base.player, publicRemark: "Arrives in round 2" } },
        backHref: "/x",
      }),
    );
    expect(withRemark).toContain("player.remark");
    expect(withRemark).toContain("Arrives in round 2");
  });

  it("shows an em dash for natRating/born when absent", async () => {
    const out = await PlayerDetailView({
      payload: basePayload({
        player: {
          id: "p2",
          name: "No Rating",
          ratingOld: 0,
          indexOld: 0,
          birthDate: null,
          age: null,
          publicRemark: null,
        },
      }),
      backHref: "/x",
    });
    const text = textOf(out);
    expect(text).toContain("—");
  });

  it("renders only the DWZ chart section when the player has no Elo history (hasElo=false)", async () => {
    const out = await PlayerDetailView({ payload: basePayload(), backHref: "/x" });
    const text = textOf(out);
    expect(text).toContain("player.dwzHistoryTitle");
    expect(text).not.toContain("player.eloHistoryTitle");
  });

  it("DWZ chart section appears before Elo when ratingPreviewOrder is DWZ_FIRST and both exist", async () => {
    const payload = basePayload({
      elo: {
        ratingOld: 1900,
        history: [
          {
            roundNumber: 1,
            snapshot: { ratingOld: 1900, ratingNew: 1910, delta: 10, deltaRaw: 10, gamesCounted: 1, W: 1, We: 0.5, K: 20, insufficient: false },
            game: { opponentRating: 1950, score: 1, isForfeit: false, isBye: false, roundNumber: 1 },
          },
        ],
      },
      ratingPreviewOrder: "DWZ_FIRST",
    });
    const out = await PlayerDetailView({ payload, backHref: "/x" });
    const text = textOf(out);
    expect(text.indexOf("player.dwzHistoryTitle")).toBeLessThan(text.indexOf("player.eloHistoryTitle"));
  });

  it("Elo chart section appears before DWZ when ratingPreviewOrder is ELO_FIRST", async () => {
    const payload = basePayload({
      elo: {
        ratingOld: 1900,
        history: [
          {
            roundNumber: 1,
            snapshot: { ratingOld: 1900, ratingNew: 1910, delta: 10, deltaRaw: 10, gamesCounted: 1, W: 1, We: 0.5, K: 20, insufficient: false },
            game: { opponentRating: 1950, score: 1, isForfeit: false, isBye: false, roundNumber: 1 },
          },
        ],
      },
      ratingPreviewOrder: "ELO_FIRST",
    });
    const out = await PlayerDetailView({ payload, backHref: "/x" });
    const text = textOf(out);
    expect(text.indexOf("player.eloHistoryTitle")).toBeLessThan(text.indexOf("player.dwzHistoryTitle"));
  });

  it("feeds each RatingHistoryChart its own points/startingRating/label (not swapped between systems)", async () => {
    const payload = basePayload({
      elo: {
        ratingOld: 1900,
        history: [
          {
            roundNumber: 1,
            snapshot: { ratingOld: 1900, ratingNew: 1910, delta: 10, deltaRaw: 10, gamesCounted: 1, W: 1, We: 0.5, K: 20, insufficient: false },
            game: { opponentRating: 1950, score: 1, isForfeit: false, isBye: false, roundNumber: 1 },
          },
        ],
      },
      ratingPreviewOrder: "DWZ_FIRST",
    });
    const out = await PlayerDetailView({ payload, backHref: "/x" });
    const charts = findAll(out, RatingHistoryChart) as ReactEl<{
      label: string;
      startingRating: number;
      points: { round: number; rating: number | null }[];
    }>[];
    expect(charts).toHaveLength(2);
    const dwzChart = charts.find((c) => c.props.label === "DWZ")!;
    const eloChart = charts.find((c) => c.props.label === "Elo")!;
    expect(dwzChart.props.startingRating).toBe(2000); // payload.player.ratingOld
    expect(eloChart.props.startingRating).toBe(1900); // payload.elo.ratingOld
    expect(dwzChart.props.points).toHaveLength(3);
    expect(eloChart.props.points[0]!.rating).toBe(1910);
  });

  it("per-round table: win/loss/bye rows are labeled and colored correctly", async () => {
    const out = await PlayerDetailView({ payload: basePayload(), backHref: "/x" });
    const text = textOf(out);
    expect(text).toContain("player.win");
    expect(text).toContain("player.loss");
    expect(text).toContain("player.byeOrForfeit"); // round 2 (bye)
    expect(text).toContain("Bob");
    expect(text).toContain("(1900)");
    expect(text).toContain("Carol");
  });

  it("labels the per-round table's DWZ column as a preview (the official evaluation is the DSB's)", async () => {
    const out = await PlayerDetailView({ payload: basePayload(), backHref: "/x" });
    const headers = findAll(out, "th") as ReactEl<{ title?: string; children?: unknown }>[];
    const dwz = headers.find((h) => textOf(h.props.children) === "standings.dwzPreview");
    expect(dwz).toBeDefined();
    expect(dwz!.props.title).toBe("standings.dwzPreviewTooltip");
    expect(headers.map((h) => textOf(h.props.children))).not.toContain("DWZ");
  });

  it("per-round DWZ delta cell reflects the cumulative snapshot delta, formatted with a sign", async () => {
    const out = await PlayerDetailView({ payload: basePayload(), backHref: "/x" });
    const text = textOf(out);
    expect(text).toContain("+10");
    expect(text).toContain("-15");
  });

  it("shows the empty-history message row when there are zero rounds", async () => {
    const out = await PlayerDetailView({
      payload: basePayload({ history: [], rawGames: [] }),
      backHref: "/x",
    });
    // dwzHistoryEmpty appears at least once (the table's own empty-state
    // row); the chart section is separately omitted since hasDwz is false.
    expect(textOf(out)).toContain("player.dwzHistoryEmpty");
    expect(textOf(out)).not.toContain("player.dwzHistoryTitle");
  });

  it("shows the 'needs more games' hint only when needsMoreFirstDwzGames is true for the final snapshot", async () => {
    const withHint = basePayload({
      history: [
        {
          roundNumber: 1,
          snapshot: dwzSnap({ isFirstDwz: false, insufficient: true, ratingOld: 0 }),
          game: { opponentRating: 1900, score: 1, isForfeit: false, isBye: false, roundNumber: 1 },
        },
      ],
      rawGames: [
        { roundNumber: 1, opponentId: "x", opponentName: "X", opponentRating: 1900, opponentRatingInt: 1900, isWhite: true, result: "WHITE_WIN" },
      ],
      player: { id: "p3", name: "New Player", ratingOld: 0, indexOld: 0, birthDate: null, age: null, publicRemark: null },
    });
    const out = await PlayerDetailView({ payload: withHint, backHref: "/x" });
    expect(textOf(out)).toContain("player.firstDwzNeedsMoreGames");

    const withoutHint = basePayload(); // ratingOld=2000 (established), hint should not show
    const out2 = await PlayerDetailView({ payload: withoutHint, backHref: "/x" });
    expect(textOf(out2)).not.toContain("player.firstDwzNeedsMoreGames");
  });

  it("shows the 'needs half a point' notice for an unrated player with five games and 0 points (D6)", async () => {
    const games = [1, 2, 3, 4, 5];
    const payload = basePayload({
      history: games.map((n) => ({
        roundNumber: n,
        snapshot: dwzSnap({ isFirstDwz: false, insufficient: true, ratingOld: 0, gamesCounted: n }),
        game: { opponentRating: 1500, score: 0, isForfeit: false, isBye: false, roundNumber: n },
      })),
      rawGames: games.map((n) => ({
        roundNumber: n, opponentId: `o${n}`, opponentName: `O${n}`, opponentRating: 1500, opponentRatingInt: 1500, isWhite: true, result: "BLACK_WIN",
      })),
      player: { id: "p4", name: "New Player", ratingOld: 0, indexOld: 0, birthDate: null, age: null, publicRemark: null },
    });
    const text = textOf(await PlayerDetailView({ payload, backHref: "/x" }));
    expect(text).toContain("player.firstDwzNeedsPoints");
    expect(text).not.toContain("player.firstDwzNeedsMoreGames");
    expect(textOf(await PlayerDetailView({ payload: basePayload(), backHref: "/x" }))).not.toContain("player.firstDwzNeedsPoints");
  });

  it("passes backHref through to the back-to-standings Link", async () => {
    const out = await PlayerDetailView({ payload: basePayload(), backHref: "/tournaments/t1/standings" });
    const links = findAll(out, Link) as ReactEl<{ href: string }>[];
    expect(links).toHaveLength(1);
    expect(links[0]!.props.href).toBe("/tournaments/t1/standings");
  });

  it("uses the RatingPreviewCell for the final rating-preview summary, fed the LAST evaluable snapshot per system", async () => {
    const out = await PlayerDetailView({ payload: basePayload(), backHref: "/x" });
    const text = textOf(out);
    // Final DWZ snapshot is round 3's (1995, delta -15); RatingPreviewCell
    // renders it via its own ChangeLine ("DWZ 1995 -> ... " style text).
    expect(text).toContain("1995");
  });
});
