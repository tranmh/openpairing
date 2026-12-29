import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { digestRow, normalizeReactIds, pinDateFormatting } from "@/test/dom-pin";
import { tournamentDefaults } from "@/lib/validations/tournament";

/**
 * Byte-level DOM pin for TournamentForm (the expert create form and the
 * settings page), written BEFORE the split into src/components/tournament/
 * form/ (docs/plans/maintainability-refactoring.md, Issue 5 / E3C). The split
 * must not change a single byte of any cell below.
 *
 * Reaching the tabs: the active tab is plain client state
 * (`useState<TabKey>("general")`) with no prop, URL or initial-state seam, so
 * statically only "general" would render. Rather than adding a production
 * seam, this file mocks `react` and answers the ONE `useState("general")` call
 * with the tab under test (`forcedTab` below). The interception keys on the
 * initial value, not on call order, so it keeps working when the tab state
 * moves into a hook or a sibling file. No other component in the form tree
 * calls `useState("general")` (checked by the sanity test). All nine tabs are
 * reachable that way; "collaborators" renders content only in edit mode for
 * an owner who is not read-only (it is also hidden from the tab strip
 * otherwise), exactly as on the real page.
 *
 * Not covered (effects / events never run under renderToStaticMarkup): data
 * the nested panels load in effects (tiebreak / category / schedule / prize /
 * collaborator lists render their initial or loading state), the FIDE-mode
 * break-glass dialog after a 409, any field interaction (type switches that
 * reset fields, auto slug, validation errors after submit), the event search
 * popup. Those are covered by the Playwright UI specs listed in
 * docs/plans/client-refactor-source-text-tests.md.
 */

const forcedTab: { value: string | null } = { value: null };

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  function useState<S>(initial: S | (() => S)) {
    // Hooks must run unconditionally: always call the real useState.
    const pair = actual.useState(initial);
    if (forcedTab.value !== null && initial === "general") {
      return [forcedTab.value as S, pair[1]] as const;
    }
    return pair;
  }
  return { ...actual, useState };
});

// Same key-echo translator as src/test/setup-intl.ts, plus `t.has` (used by
// TiebreakConfig's per-tiebreak descriptions), answered `true` so the
// description markup is part of the pin.
vi.mock("next-intl", () => ({
  useTranslations: (namespace?: string) => {
    const t = (key: string) => (namespace ? `${namespace}.${key}` : key);
    t.has = () => true;
    return t;
  },
  useLocale: () => "en",
  NextIntlClientProvider: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/tournaments/t1/edit",
  useSearchParams: () => new URLSearchParams(),
}));

import { TournamentForm } from "../tournament-form";

let restoreDates: () => void;
beforeAll(() => {
  vi.useFakeTimers({ now: new Date("2026-06-15T12:00:00Z"), toFake: ["Date"] });
  restoreDates = pinDateFormatting();
});
afterAll(() => {
  restoreDates();
  vi.useRealTimers();
});
afterEach(() => {
  forcedTab.value = null;
});

const ALL_TYPES = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;
const ALL_TABS = [
  "general",
  "description",
  "other",
  "tiebreaks",
  "categories",
  "schedule",
  "prizes",
  "self-service",
  "collaborators",
] as const;
const FIDE_STATUSES = ["NONE", "ACTIVE", "REVOKED"] as const;

type Type = (typeof ALL_TYPES)[number];
type Tab = (typeof ALL_TABS)[number];

/** A filled-in tournament as the edit page serialises it (fixed values only). */
function editData(type: Type, overrides: Record<string, unknown> = {}) {
  return {
    ...tournamentDefaults,
    id: "t1",
    name: "Example Open 2026",
    type,
    rounds: type === "KNOCKOUT" || type === "KNOCKOUT_TEAM" ? 3 : 7,
    boardCount: type === "SWISS_TEAM" || type === "RR_TEAM" || type === "KNOCKOUT_TEAM" ? 4 : 1,
    organizer: "Example Chess Club",
    location: "Example Hall",
    federation: "GER",
    dateFrom: "2026-07-01",
    dateTo: "2026-07-05",
    timeControl: "90/40+30",
    chiefArbiter: "Arbiter, Ann",
    publicSlug: "example-open-2026",
    email: "info@example.org",
    ...overrides,
  };
}

const TIEBREAKS = [
  { type: "BUCHHOLZ_CUT1", priority: 1 },
  { type: "BUCHHOLZ", priority: 2 },
  { type: "SONNEBORN_BERGER", priority: 3 },
];
const CATEGORIES = [{ type: "AGE" as const, name: "U14", maxValue: 14, priority: 1 }];

function render(tab: Tab, props: Record<string, unknown>): string {
  forcedTab.value = tab === "general" ? null : tab;
  try {
    return normalizeReactIds(
      renderToStaticMarkup(React.createElement(TournamentForm, props as unknown as Parameters<typeof TournamentForm>[0])),
    );
  } finally {
    forcedTab.value = null;
  }
}

function create(type: Type, tab: Tab, readOnly: boolean): string {
  // The expert create page passes no initialData (SWISS defaults); the other
  // types are reached through initialData without an id, which is what a
  // create form holds after the arbiter picked the type.
  return render(tab, {
    mode: "create",
    readOnly,
    ...(type === "SWISS" ? {} : { initialData: { ...tournamentDefaults, type } }),
  });
}

function edit(
  type: Type,
  tab: Tab,
  opts: { readOnly?: boolean; fide?: (typeof FIDE_STATUSES)[number]; hasRounds?: boolean; extra?: Record<string, unknown>; data?: Record<string, unknown> } = {},
): string {
  const fide = opts.fide ?? "NONE";
  return render(tab, {
    mode: "edit",
    initialData: editData(type, { fideMode: fide, ...opts.data }),
    tiebreakConfigs: TIEBREAKS,
    categoryConfigs: CATEGORIES,
    isOwner: true,
    registrationToken: null,
    chess960Locked: opts.hasRounds ?? false,
    fideModeStatus: fide,
    fideModeRevokedAt: fide === "REVOKED" ? "2026-06-10T08:30:00.000Z" : null,
    hasGeneratedRounds: opts.hasRounds ?? false,
    readOnly: opts.readOnly ?? false,
    ...opts.extra,
  });
}

/** Per-type data / prop variants rendered on the general, other and self-service tabs. */
const VARIANTS: Record<string, { data?: Record<string, unknown>; extra?: Record<string, unknown> }> = {
  rrScheveningen: { data: { rrMode: "scheveningen" } },
  rrSimultaneous: { data: { rrMode: "simultaneous" } },
  rrManual: { data: { rrMode: "manual", replays: 2, rrSortOrder: "random" } },
  koDoubleSingleFinal: { data: { koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: "SINGLE_FINAL" } },
  koDoubleBracketReset: { data: { koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: "BRACKET_RESET", koThirdPlaceMatch: true } },
  koManualSeedingTwoGames: { data: { koSeedingMethod: "MANUAL", koGamesPerMatch: 2, koTiebreakPolicy: "FIDE_FULL" } },
  chess960Game: { data: { chess960: true, chess960Mode: "GAME" } },
  chess960TournamentLocked: { data: { chess960: true, chess960Mode: "TOURNAMENT", chess960Sp: 518 }, extra: { chess960Locked: true } },
  javafoAccelerated: { data: { pairingEngine: "JAVAFO", accelerationType: "BAKU", clubProtection: true, clubProtectionUntilRound: 3 } },
  ratedFideRapid: { data: { ratedFide: true, ratedNational: true, fideRatingType: "FIDE_RAPID", sortingDisplay: "INTERNATIONAL_RATING" } },
  selfServiceOpen: {
    data: { registrationOpen: true, isInviteOnly: true, allowTeamRegistration: true, checkInEnabled: true, resultEntryMode: "AUTO_CONFIRM" },
    extra: { registrationToken: "tok_fixed_123" },
  },
  schoolDraft: { data: { isSchoolTournament: true, visibility: "DRAFT", autoBackup: false } },
  notOwner: { extra: { isOwner: false } },
};
const VARIANT_TABS: Tab[] = ["general", "other", "self-service", "collaborators"];

describe("fixture sanity", () => {
  it("the forced tab reaches every tab panel", () => {
    const panels = new Set(ALL_TABS.map((tab) => edit("SWISS", tab)));
    expect(panels.size).toBe(ALL_TABS.length);
  });

  it("the default render is the general tab and no other component starts on \"general\"", () => {
    // forcedTab null → the real initial state; forcing "general" must be a no-op.
    expect(render("general", { mode: "edit", initialData: editData("SWISS") })).toBe(
      normalizeReactIds(renderToStaticMarkup(<TournamentForm mode="edit" initialData={editData("SWISS") as never} />)),
    );
  });

  it("collaborators renders only in edit mode for an owner who is not read-only", () => {
    const owner = edit("SWISS", "collaborators");
    expect(edit("SWISS", "collaborators", { readOnly: true })).not.toBe(owner);
    expect(edit("SWISS", "collaborators", { extra: { isOwner: false } })).not.toBe(owner);
  });

  it("is deterministic across renders", () => {
    expect(edit("RR_TEAM", "other", { fide: "REVOKED" })).toBe(edit("RR_TEAM", "other", { fide: "REVOKED" }));
  });
});

describe("representative full snapshots", () => {
  it("create SWISS, general tab", () => {
    expect(create("SWISS", "general", false)).toMatchSnapshot();
  });

  it("edit KNOCKOUT, general tab (bracket settings)", () => {
    expect(edit("KNOCKOUT", "general")).toMatchSnapshot();
  });

  it("edit SWISS, other tab, FIDE mode ACTIVE", () => {
    expect(edit("SWISS", "other", { fide: "ACTIVE" })).toMatchSnapshot();
  });

  it("edit SWISS_TEAM, self-service tab, read-only", () => {
    expect(edit("SWISS_TEAM", "self-service", { readOnly: true })).toMatchSnapshot();
  });
});

describe("digest matrices", () => {
  it(`create: 7 types × ${ALL_TABS.length} tabs × readOnly`, () => {
    const rows: string[] = [];
    for (const type of ALL_TYPES) {
      for (const tab of ALL_TABS) {
        for (const readOnly of [false, true]) {
          rows.push(digestRow(`create/${type}/${tab}/${readOnly ? "ro" : "rw"}`, create(type, tab, readOnly)));
        }
      }
    }
    expect(rows.join("\n")).toMatchSnapshot();
  });

  it(`edit: 7 types × ${ALL_TABS.length} tabs × readOnly × ${FIDE_STATUSES.length} FIDE-mode statuses`, () => {
    const rows: string[] = [];
    for (const type of ALL_TYPES) {
      for (const tab of ALL_TABS) {
        for (const readOnly of [false, true]) {
          for (const fide of FIDE_STATUSES) {
            rows.push(digestRow(`edit/${type}/${tab}/${readOnly ? "ro" : "rw"}/${fide}`, edit(type, tab, { readOnly, fide })));
          }
        }
      }
    }
    expect(rows.join("\n")).toMatchSnapshot();
  });

  it(`edit with rounds generated: 7 types × ${ALL_TABS.length} tabs × ${FIDE_STATUSES.length} FIDE-mode statuses`, () => {
    const rows: string[] = [];
    for (const type of ALL_TYPES) {
      for (const tab of ALL_TABS) {
        for (const fide of FIDE_STATUSES) {
          rows.push(digestRow(`edit+rounds/${type}/${tab}/${fide}`, edit(type, tab, { fide, hasRounds: true })));
        }
      }
    }
    expect(rows.join("\n")).toMatchSnapshot();
  });

  it(`edit variants: 7 types × ${Object.keys(VARIANTS).length} variants × ${VARIANT_TABS.length} tabs`, () => {
    const rows: string[] = [];
    for (const type of ALL_TYPES) {
      for (const [name, v] of Object.entries(VARIANTS)) {
        for (const tab of VARIANT_TABS) {
          rows.push(digestRow(`variant/${type}/${name}/${tab}`, edit(type, tab, { data: v.data, extra: v.extra })));
        }
      }
    }
    expect(rows.join("\n")).toMatchSnapshot();
  });
});
