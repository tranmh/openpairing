import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * The tournament overview page's `readOnly` gating, rendered for real.
 *
 * The layout guarantees getTournamentAccess(id) is non-null before this page
 * renders; a foreign ARBITER resolves to READ_ONLY and must see the overview
 * shell with every mutating affordance hidden (the APIs 403 as a backstop).
 * Read artifacts (TRF / SWT / DWZ exports) stay visible; the backup export
 * carries registration tokens and secrets, so it is hidden.
 *
 * The client components are stubbed to `<i data-testid="Name">`: only which of
 * them the page renders, in which order and with which props, is under test.
 */

const { stub } = vi.hoisted(() => ({
  stub: (name: string) =>
    function Stub(props: Record<string, unknown>) {
      return <i data-testid={name} data-props={JSON.stringify(props)} />;
    },
}));

vi.mock("@/components/tournament/invite-link-panel", () => ({ InviteLinkPanel: stub("InviteLinkPanel") }));
vi.mock("@/components/tournament/duplicate-button", () => ({ DuplicateButton: stub("DuplicateButton") }));
vi.mock("@/components/tournament/convert-type-button", () => ({ ConvertTypeButton: stub("ConvertTypeButton") }));
vi.mock("@/components/tournament/split-dialog", () => ({ SplitDialog: stub("SplitDialog") }));
vi.mock("@/components/tournament/restore-backup-dialog", () => ({
  RestoreBackupDialog: stub("RestoreBackupDialog"),
}));
vi.mock("@/components/tournament/swt-overwrite-dialog", () => ({
  SwtOverwriteDialog: stub("SwtOverwriteDialog"),
}));
vi.mock("@/components/tournament/wam-group-dialog", () => ({ WamGroupDialog: stub("WamGroupDialog") }));
vi.mock("@/components/tournament/dwz-export-button", () => ({ DwzExportButton: stub("DwzExportButton") }));
vi.mock("@/components/tournament/trf-export-button", () => ({ TrfExportButton: stub("TrfExportButton") }));
vi.mock("@/components/tournament/swt-export-button", () => ({ SwtExportButton: stub("SwtExportButton") }));
vi.mock("@/components/tournament/tournament-hero", () => ({ TournamentHero: stub("TournamentHero") }));
vi.mock("@/components/tournament/tournament-status-control", () => ({
  TournamentStatusControl: stub("TournamentStatusControl"),
}));
vi.mock("@/components/tournament/notify-completed-button", () => ({
  NotifyCompletedButton: stub("NotifyCompletedButton"),
}));
vi.mock("@/components/ui/section-help", () => ({ SectionHelp: stub("SectionHelp") }));

const db = vi.hoisted(() => ({
  tournament: { findUnique: vi.fn() },
  stage: { findMany: vi.fn() },
  team: { count: vi.fn(async () => 0) },
  player: { count: vi.fn(async () => 0) },
}));
vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/lib/wam/group-sizes", () => ({ loadWamGroupSizes: vi.fn(async () => []) }));
vi.mock("@/lib/wam/cut-groups", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/wam/cut-groups")>()),
  loadWamCutGroups: vi.fn(async () => []),
}));
const getTournamentAccess = vi.fn();
vi.mock("@/lib/tournament-access", () => ({
  getTournamentAccess: (...a: unknown[]) => getTournamentAccess(...a),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));

import TournamentDetailPage from "../page";

const MUTATING = [
  "ConvertTypeButton",
  "DuplicateButton",
  "SplitDialog",
  "WamGroupDialog",
  "RestoreBackupDialog",
  "InviteLinkPanel",
  "TournamentStatusControl",
  "NotifyCompletedButton",
];

function tournament(over: Record<string, unknown> = {}) {
  return {
    id: "t1",
    name: "Open",
    type: "WAM",
    status: "SETUP",
    rounds: 5,
    publicSlug: null,
    timeControlType: "STANDARD",
    timeControl: null,
    federation: null,
    registrationOpen: true,
    checkInEnabled: true,
    isInviteOnly: false,
    registrationToken: "secret-token",
    fideMode: false,
    boardCount: 4,
    isTestCopy: false,
    externalSource: null,
    lastSyncedAt: null,
    location: null,
    organizer: null,
    chiefArbiter: null,
    director: null,
    dateFrom: null,
    dateTo: null,
    ratedFide: false,
    ratedNational: false,
    _count: { players: 0, teams: 0, categoryConfigs: 0 },
    players: [],
    roundsList: [],
    roundSchedules: [],
    createdBy: { name: "Owner" },
    ...over,
  };
}

async function render(
  access: { readOnly: boolean; canAccessConfig?: boolean } | null,
  over: Record<string, unknown> = {},
  stages: { id: string; name: string; pairingSystem: string; isPlayoff: boolean; config: null }[] = [],
) {
  db.tournament.findUnique.mockResolvedValue(tournament(over));
  db.stage.findMany.mockResolvedValue(stages);
  getTournamentAccess.mockResolvedValue(access);
  const el = await TournamentDetailPage({ params: Promise.resolve({ id: "t1" }) });
  return renderToStaticMarkup(el);
}

/** The stubbed components in render order, with their props. */
function stubs(html: string) {
  return [...html.matchAll(/<i data-testid="([^"]+)" data-props="([^"]*)"><\/i>/g)].map(([, name, props]) => ({
    name,
    props: JSON.parse(props.replace(/&quot;/g, '"').replace(/&amp;/g, "&")) as Record<string, unknown>,
  }));
}
const names = (html: string) => stubs(html).map((s) => s.name);
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

beforeEach(() => vi.clearAllMocks());

describe("/tournaments/[id] overview page — readOnly gating", () => {
  it("returns notFound for a nonexistent tournament", async () => {
    getTournamentAccess.mockResolvedValue({ readOnly: false });
    db.tournament.findUnique.mockResolvedValue(null);
    await expect(TournamentDetailPage({ params: Promise.resolve({ id: "nope" }) })).rejects.toThrow(
      "NOT_FOUND",
    );
  });

  it("sends a visitor without access to the public view before reading the tournament", async () => {
    getTournamentAccess.mockResolvedValue(null);
    db.tournament.findUnique.mockClear();
    await expect(TournamentDetailPage({ params: Promise.resolve({ id: "t1" }) })).rejects.toThrow(
      "REDIRECT:/public/tournaments/t1",
    );
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });

  it("a writer (readOnly false from getTournamentAccess) gets every mutating affordance", async () => {
    const html = await render({ readOnly: false });
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
    for (const name of MUTATING) expect(names(html)).toContain(name);
    expect(hrefs(html)).toEqual(
      expect.arrayContaining(["/api/tournaments/t1/export/backup", "/tournaments/t1/edit"]),
    );
    expect(html).toContain("tournament.exportBackup");
    expect(html).toContain("tournament.editSetup");
  });

  it.each([
    ["READ_ONLY access", { readOnly: true }],
  ])("%s hides every mutating affordance, the backup export and edit setup", async (_label, access) => {
    const html = await render(access);
    for (const name of MUTATING) expect(names(html)).not.toContain(name);
    expect(hrefs(html)).not.toContain("/api/tournaments/t1/export/backup");
    expect(html).not.toContain("tournament.exportBackup");
    expect(html).not.toContain("tournament.editSetup");
    expect(html).not.toContain("secret-token");
  });

  it("read-only visitors keep the TRF, SWT and DWZ exports, in that order, without edit links", async () => {
    const html = await render({ readOnly: true }, { type: "SWISS" });
    const exports = stubs(html).filter((s) => /Export/.test(s.name));
    expect(exports.map((s) => s.name)).toEqual(["TrfExportButton", "SwtExportButton", "DwzExportButton"]);
    expect(exports[0].props).toMatchObject({ href: "/api/tournaments/t1/export/trf" });
    expect(exports[0].props.editPlayersHref).toBeUndefined();
    expect(exports[2].props.editPlayersHref).toBeUndefined();
    expect(exports[2].props.editSetupHref).toBeUndefined();
  });

  it("writers get the same exports with their edit links", async () => {
    const exports = stubs(await render({ readOnly: false }, { type: "SWISS" })).filter((s) =>
      /Export/.test(s.name),
    );
    expect(exports.map((s) => s.name)).toEqual(["TrfExportButton", "SwtExportButton", "DwzExportButton"]);
    expect(exports[0].props.editPlayersHref).toBe("/tournaments/t1/players");
    expect(exports[2].props.editSetupHref).toBe("/tournaments/t1/edit");
  });

  it.each(["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM", "WAM"])(
    "offers one SWT export for a classic %s, read-only",
    async (type) => {
      const swt = stubs(await render({ readOnly: true }, { type })).filter((s) => s.name === "SwtExportButton");
      expect(swt).toHaveLength(1);
      expect(swt[0].props.stageId).toBeUndefined();
    },
  );

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("offers no SWT export for %s", async (type) => {
    expect(names(await render({ readOnly: true }, { type }))).not.toContain("SwtExportButton");
  });

  it("a pipeline gets one SWT export per exportable stage, between TRF and DWZ, read-only", async () => {
    const html = await render({ readOnly: true }, { type: "SWISS" }, [
      { id: "s1", name: "Vorrunde", pairingSystem: "SWISS", isPlayoff: false, config: null },
      { id: "s2", name: "Finale", pairingSystem: "ROUND_ROBIN", isPlayoff: false, config: null },
      { id: "s3", name: "Stichkampf", pairingSystem: "ROUND_ROBIN", isPlayoff: true, config: null },
    ]);
    const exports = stubs(html).filter((s) => /Export/.test(s.name));
    expect(exports.map((s) => [s.name, s.props.stageId])).toEqual([
      ["TrfExportButton", undefined],
      ["TrfExportButton", undefined],
      ["SwtExportButton", "s1"],
      ["SwtExportButton", "s2"],
      ["DwzExportButton", undefined],
    ]);
    expect(exports[0].props.href).toBe("/api/tournaments/t1/export/trf?stageId=s1");
  });

  it("the registrations / check-in tiles need their flag and write access (they carry contact data)", async () => {
    expect(hrefs(await render({ readOnly: false }))).toEqual(
      expect.arrayContaining(["/tournaments/t1/registrations", "/tournaments/t1/check-in"]),
    );
    const readOnly = hrefs(await render({ readOnly: true }));
    expect(readOnly).not.toContain("/tournaments/t1/registrations");
    expect(readOnly).not.toContain("/tournaments/t1/check-in");
    const flagsOff = hrefs(
      await render({ readOnly: false }, { registrationOpen: false, checkInEnabled: false }),
    );
    expect(flagsOff).not.toContain("/tournaments/t1/registrations");
    expect(flagsOff).not.toContain("/tournaments/t1/check-in");
  });

  it("the SETUP get-started empty state (links to edit / import) is for writers only", async () => {
    expect(await render({ readOnly: false })).toContain("tournament.getStartedTitle");
    expect(await render({ readOnly: true })).not.toContain("tournament.getStartedTitle");
  });

  // "Send reports now" (C1): every type, for writers; never on a test copy.
  it.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])(
    "a writer of a %s gets the send-reports button with the tournament's status and visibility",
    async (type) => {
      const btn = stubs(await render({ readOnly: false }, { type, status: "COMPLETED", visibility: "PUBLISHED" })).find(
        (s) => s.name === "NotifyCompletedButton",
      );
      expect(btn?.props).toEqual({ tournamentId: "t1", status: "COMPLETED", published: true });
    },
  );

  it("a DRAFT tournament passes published: false (the button explains why it cannot send)", async () => {
    const btn = stubs(await render({ readOnly: false }, { status: "COMPLETED", visibility: "DRAFT" })).find(
      (s) => s.name === "NotifyCompletedButton",
    );
    expect(btn?.props).toEqual({ tournamentId: "t1", status: "COMPLETED", published: false });
  });

  it("a test copy offers no send-reports button", async () => {
    expect(names(await render({ readOnly: false }, { isTestCopy: true, status: "COMPLETED" }))).not.toContain(
      "NotifyCompletedButton",
    );
  });
});
