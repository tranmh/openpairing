import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { TournamentForm } from "@/components/tournament/tournament-form";
import { tournamentFormSchema } from "@/lib/validations/tournament";
import { dashboardAccess, findElement, rendered, runPage } from "@/test/server-page";
import { rowFromSelect } from "./edit-page-fixture";
import EditTournamentPage from "../page";

/**
 * The edit page hands the form every field of the form schema, loaded from
 * the database. Bug: registrationOpen, checkInEnabled, resultEntryMode and
 * others were once missing, so they were reset to their defaults on save.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: vi.fn() }));

const params = Promise.resolve({ id: "t1" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(db.tournament.findUnique).mockImplementation((async (args: {
    select: Record<string, unknown>;
  }) => rowFromSelect(args.select, { id: "t1" })) as never);
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
});

async function initialData(): Promise<Record<string, unknown>> {
  const page = rendered(await runPage(() => EditTournamentPage({ params })));
  return findElement(page, TournamentForm).props.initialData;
}

describe("edit page – formData completeness", () => {
  // Keys the edit page intentionally omits: not stored on the Tournament model.
  // parentDivisionId: the division above is chosen in the season's Ligenplan
  // (src/components/league/season-panel.tsx); the settings form leaves it out
  // and the PUT writes only the fields a body names, so its save keeps it.
  const intentionallyOmitted = ["replays", "parentDivisionId", "playoffDivisionId", "koRoundGames", "koRoundSections"];
  const requiredKeys = Object.keys(tournamentFormSchema.shape).filter(
    (key) => !intentionallyOmitted.includes(key),
  );

  it("formData includes all tournament form schema fields", async () => {
    // When a field is added to the schema it must be selected and mapped too.
    const data = await initialData();
    const missing = requiredKeys.filter((key) => data[key] === undefined);
    expect(
      missing,
      `Edit page formData is missing these schema fields: ${missing.join(", ")}. ` +
        "Select and map them, or add them to intentionallyOmitted if they should be excluded.",
    ).toEqual([]);
  });

  it.each(["registrationOpen", "checkInEnabled", "resultEntryMode"])(
    "formData carries the stored %s (regression)",
    async (key) => {
      expect((await initialData())[key]).toBe(`value:${key}`);
    },
  );

  it("formData carries the stored registrationDeadline (regression)", async () => {
    expect((await initialData()).registrationDeadline).toBe("2026-05-01T10:30");
  });

  it("formData carries the stored pairingEngine (regression)", async () => {
    // Arbiters could switch SWISS pairings from bbpPairings to JaVaFo in the
    // form, but the edit page never loaded the stored value, so on every edit
    // it silently reset to the BBP_PAIRINGS default and the switch did not
    // stick across reloads.
    vi.mocked(db.tournament.findUnique).mockImplementation((async (args: {
      select: Record<string, unknown>;
    }) => rowFromSelect(args.select, { pairingEngine: "JAVAFO" })) as never);
    expect((await initialData()).pairingEngine).toBe("JAVAFO");
  });
});

/**
 * Decision 2026-12-13 (open-issues A11): the settings form and the settings
 * PUT read the same round facts — the rounds that are not PENDING
 * placeholders. A tiny round table answers both the relation count and
 * `db.round.count` by their `where`.
 */
describe("edit page – the round facts of the settings locks", () => {
  function seedRounds(statuses: string[]) {
    type Where = { status?: { not?: string } } | undefined;
    const matching = (where: Where) =>
      statuses.filter((s) => !where?.status?.not || s !== where.status.not).length;
    vi.mocked(db.tournament.findUnique).mockImplementation((async (args: {
      select: Record<string, { select?: Record<string, unknown> }>;
    }) => {
      const row = rowFromSelect(args.select, { id: "t1" });
      const rounds = args.select._count?.select?.roundsList;
      row._count = {
        players: 0,
        teams: 0,
        roundsList: matching(typeof rounds === "object" ? (rounds as { where?: Where }).where : undefined),
      };
      return row;
    }) as never);
    vi.mocked(db.round.count).mockImplementation((async (args?: { where?: Where }) =>
      matching(args?.where)) as never);
  }

  async function lockProps() {
    const page = rendered(await runPage(() => EditTournamentPage({ params })));
    const { hasGeneratedRounds, chess960Locked } = findElement(page, TournamentForm).props;
    return { hasGeneratedRounds, chess960Locked };
  }

  it("a PENDING placeholder alone locks nothing (as the server decides)", async () => {
    seedRounds(["PENDING"]);
    expect(await lockProps()).toEqual({ hasGeneratedRounds: false, chess960Locked: false });
  });

  it("a paired round locks", async () => {
    seedRounds(["PENDING", "PAIRED"]);
    expect(await lockProps()).toEqual({ hasGeneratedRounds: true, chess960Locked: true });
  });
});
