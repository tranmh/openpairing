import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { tournamentDefaults } from "@/lib/validations/tournament";

/**
 * Read-only (foreign-arbiter) UI gating.
 *
 * An ARBITER viewing a tournament they don't own/collaborate on gets
 * READ_ONLY access: the mutating APIs already 403, but the UI must hide
 * every mutating affordance (defense in depth). Each component is rendered
 * read-only and editable (renderToStaticMarkup, no DOM) and the two outputs
 * are compared:
 *
 *  - team-table.tsx  — add/edit/delete team, sort, TeamForm sheet
 *  - tournament-form.tsx — fieldset-disabled view-only mode, no save, no
 *    invite-token panel, no collaborators panel, no danger zone
 *  - description-tab.tsx / description-editor.tsx — the TipTap
 *    contenteditable is NOT covered by `fieldset disabled`, so it needs its
 *    own gate
 *  - check-in-dashboard.tsx — scan / mark-absent / per-row check-in
 *  - tournament-hero.tsx — read-only badge and the flags it hands TournamentNav
 *
 * Components whose rendering is out of scope here (sheets, panels that fetch
 * in effects) are replaced by markers, so "mounted or not" is observable.
 */

// TeamTable's columns check mounts it with the component harness (state,
// memos and callbacks kept between renders); every other render here is a
// plain static render.
vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);

/** The columns TeamTable hands TanStack Table, one entry per render. */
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

/** One stable translator per namespace (as next-intl's are within a page): memo deps stay equal. */
vi.mock("next-intl", () => {
  const translators = new Map<string, unknown>();
  return {
    useTranslations: (namespace?: string) => {
      const key = namespace ?? "";
      if (!translators.has(key)) {
        const t = (k: string) => (namespace ? `${namespace}.${k}` : k);
        t.has = () => false;
        translators.set(key, t);
      }
      return translators.get(key);
    },
    useLocale: () => "en",
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/tournaments/t1/edit",
  useSearchParams: () => new URLSearchParams(),
}));

// TipTap: the options DescriptionEditor builds its editor from, and an
// editor object that renders (immediatelyRender: false yields none on SSR).
const editorOptions = vi.hoisted(() => [] as Array<{ editable?: boolean }>);
vi.mock("@tiptap/react", () => ({
  useEditor: (options: { editable?: boolean }) => {
    editorOptions.push(options);
    return { isActive: () => false, commands: { setContent: () => {} } };
  },
  EditorContent: () => <div data-mounted="EditorContent" />,
}));

// Both locale panels render statically (the inactive one too).
vi.mock("@/components/ui/tabs", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { Tabs: Pass, TabsList: Pass, TabsTrigger: Pass, TabsContent: Pass };
});

function marker(name: string) {
  const Marker = () => <div data-mounted={name} />;
  Marker.displayName = name;
  return Marker;
}
vi.mock("../description-upload", () => ({ DescriptionUpload: marker("DescriptionUpload") }));
vi.mock("../team-form", () => ({ TeamForm: marker("TeamForm") }));
vi.mock("../invite-link-panel", () => ({ InviteLinkPanel: marker("InviteLinkPanel") }));
vi.mock("../collaborators-config", () => ({ CollaboratorsConfig: marker("CollaboratorsConfig") }));
vi.mock("../danger-zone", () => ({ DangerZone: marker("DangerZone") }));
vi.mock("../form/tournament-submit-request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../form/tournament-submit-request")>()),
  sendTournamentForm: vi.fn(async () => ({ ok: true, status: 200, data: { id: "t1" } })),
}));

// The form's submit handler, as handed to react-hook-form.
const submitHandlers = vi.hoisted(() => [] as Array<(data: unknown) => unknown>);
vi.mock("react-hook-form", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-hook-form")>();
  return {
    ...actual,
    useForm: (options: Parameters<typeof actual.useForm>[0]) => {
      const form = actual.useForm(options);
      return {
        ...form,
        handleSubmit: (fn: (data: unknown) => unknown) => {
          submitHandlers.push(fn);
          return form.handleSubmit(fn as never);
        },
      };
    },
  };
});

const db = vi.hoisted(() => ({
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
  tournament: { findUnique: vi.fn(async () => ({ chess960: false, heroImageUrl: null, eventId: null })) },
  tournamentImage: { findFirst: vi.fn(async () => null) },
}));
vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => null) }));
const getTournamentAccess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess }));

import { TeamTable } from "../team-table";
import { TournamentForm } from "../tournament-form";
import { DescriptionTab } from "../description-tab";
import { DescriptionEditor } from "../description-editor";
import { CheckInDashboard } from "../check-in-dashboard";
import { TournamentHero } from "../tournament-hero";
import { TournamentNav } from "@/components/nav/tournament-nav";
import { sendTournamentForm } from "../form/tournament-submit-request";
import { byType, findAll, mountComponent } from "@/test/component-harness";

beforeEach(() => {
  tableColumns.length = 0;
  editorOptions.length = 0;
  submitHandlers.length = 0;
  vi.mocked(sendTournamentForm).mockClear();
  getTournamentAccess.mockReset();
});

/** A static render. */
function render(element: React.ReactElement): string {
  return renderToStaticMarkup(element);
}

function count(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

interface Control {
  /** The opening tag. */
  tag: string;
  /** The text inside a button / link (tags stripped). */
  text: string;
}

/**
 * Every control of the markup a user can operate: buttons, links, form
 * fields, and anything with an interactive role, a tab stop or
 * `contenteditable` — minus the disabled ones and hidden inputs.
 */
function enabledControls(html: string): Control[] {
  const controls: Control[] = [];
  const opening = /<([a-z][a-z0-9-]*)\b[^>]*>/g;
  for (let m = opening.exec(html); m; m = opening.exec(html)) {
    const [tag, name] = m;
    const interactive =
      ["button", "input", "select", "textarea"].includes(name) ||
      (name === "a" && /\shref=/.test(tag)) ||
      /\srole="(button|link|checkbox|radio|switch|combobox|listbox|option|menuitem|tab|slider|spinbutton|textbox)"/.test(tag) ||
      /\scontenteditable="(true|)"/.test(tag) ||
      /\stabindex="(?!-)/.test(tag);
    if (!interactive) continue;
    if (/\sdisabled=""/.test(tag) || /\saria-disabled="true"/.test(tag)) continue;
    if (name === "input" && /\stype="hidden"/.test(tag)) continue;
    const close = name === "button" || name === "a" ? html.indexOf(`</${name}>`, m.index) : -1;
    const inner = close > 0 ? html.slice(m.index + tag.length, close) : "";
    controls.push({ tag, text: inner.replace(/<[^>]*>/g, "").trim() });
  }
  return controls;
}

describe("team-table.tsx read-only gating", () => {
  const MEMBERS = [
    { id: "m1", boardNumber: 1, playerId: "p1", player: { id: "p1", name: "Alpha, Anna", ratingNational: 2100, ratingInternational: 2150 } },
  ];
  const TEAMS = [
    { id: "tm1", name: "SK Example", shortName: null, startingRank: 1, active: true, members: MEMBERS },
    { id: "tm2", name: "SV Sample", shortName: null, startingRank: 2, active: false, members: [] as typeof MEMBERS },
  ];
  const props = { tournamentId: "t1", initialTeams: TEAMS, boardCount: 4, sortingDisplay: "NATIONAL_RATING" };
  const MUTATING = ["team.editTeam", "team.deleteTeam", "team.withdraw", "team.reinstate", "team.sort", "team.addTeam"];

  it("is editable when readOnly is omitted (defaults to false)", () => {
    const html = render(<TeamTable {...props} />);
    for (const key of MUTATING) expect(html, key).toContain(key);
  });

  it("only renders the actions (edit / withdraw / reinstate / delete) column when not read-only", () => {
    const rw = render(<TeamTable {...props} readOnly={false} />);
    const ro = render(<TeamTable {...props} readOnly />);
    for (const key of ["team.editTeam", "team.deleteTeam", "team.withdraw", "team.reinstate"]) {
      expect(rw, key).toContain(`aria-label="${key}"`);
      expect(ro, key).not.toContain(`aria-label="${key}"`);
      expect(ro, key).not.toContain(`title="${key}"`);
    }
    expect(ro).toContain("team.withdrawnBadge");
    expect(count(rw, "<th") - count(ro, "<th")).toBe(1);
    // The rosters stay visible.
    expect(ro).toContain("SK Example");
  });

  it("recomputes the columns when readOnly changes (no stale actions column)", () => {
    const table = mountComponent(TeamTable, { ...props, readOnly: false });
    expect(table.render().html).toContain('aria-label="team.editTeam"');
    // Control: the same props again reuse the memoized columns — so the
    // check below is about readOnly, not about a memo that never caches.
    table.render({ ...props, readOnly: false });
    expect(tableColumns).toHaveLength(2);
    expect(tableColumns[1]).toBe(tableColumns[0]);
    // Same mounted component, re-rendered read-only: the memoized columns
    // must not survive.
    const ro = table.render({ ...props, readOnly: true }).html;
    expect(tableColumns[2]).not.toBe(tableColumns[1]);
    expect(ro).not.toContain("team.editTeam");
    expect(ro).not.toContain("team.deleteTeam");
  });

  it("leaves no enabled control but the audited read-only ones (a new ungated button fails here)", () => {
    // Open-ended: anything a read-only viewer could operate must be on this
    // list, with the reason it cannot change the tournament.
    const READ_ONLY_SAFE: Array<{ why: string; is: (c: Control) => boolean }> = [
      { why: "the search filters the list in the browser", is: (c) => c.tag.includes('placeholder="team.searchTeams"') },
      { why: "a help hint opens a tooltip", is: (c) => c.tag.includes('data-testid="help-hint"') },
      {
        why: "a column header sorts the list in the browser",
        is: (c) => ["#", "common.name", "team.avgRating"].includes(c.text),
      },
    ];
    for (const teams of [TEAMS, []]) {
      const ro = render(<TeamTable {...props} initialTeams={teams} readOnly />);
      const unaudited = enabledControls(ro).filter((c) => !READ_ONLY_SAFE.some((safe) => safe.is(c)));
      expect(unaudited, `teams: ${teams.length}`).toEqual([]);
    }
    // Control: the editable table has controls outside that list.
    const rw = enabledControls(render(<TeamTable {...props} readOnly={false} />));
    expect(rw.filter((c) => !READ_ONLY_SAFE.some((safe) => safe.is(c))).length).toBeGreaterThan(0);
    // …and the list matches what the read-only table offers (no stale entries).
    const ro = enabledControls(render(<TeamTable {...props} readOnly />));
    for (const safe of READ_ONLY_SAFE) expect(ro.some(safe.is), safe.why).toBe(true);
  });

  it("hides the toolbar sort dropdown and add-team button when read-only", () => {
    const ro = render(<TeamTable {...props} readOnly />);
    expect(ro).not.toContain("team.sort");
    expect(ro).not.toContain("team.addTeam");
    // The search stays.
    expect(ro).toContain('placeholder="team.searchTeams"');
  });

  it("does not render the TeamForm sheet when read-only", () => {
    expect(render(<TeamTable {...props} readOnly={false} />)).toContain('data-mounted="TeamForm"');
    expect(render(<TeamTable {...props} readOnly />)).not.toContain('data-mounted="TeamForm"');
  });

  it("hides the empty-state add-team button when read-only", () => {
    const rw = render(<TeamTable {...props} initialTeams={[]} readOnly={false} />);
    const ro = render(<TeamTable {...props} initialTeams={[]} readOnly />);
    expect(rw).toContain("team.noTeams");
    expect(ro).toContain("team.noTeams");
    // Toolbar + empty state.
    expect(count(rw, "team.addTeam")).toBe(2);
    expect(ro).not.toContain("team.addTeam");
  });
});

describe("tournament-form.tsx read-only (view-only settings) mode", () => {
  type Tab = "general" | "description" | "other" | "tiebreaks" | "prizes" | "self-service" | "collaborators";

  function form(tab: Tab, extra: Record<string, unknown> = {}): string {
    return render(
      <TournamentForm
        mode="edit"
        initialTab={tab}
        initialData={{
          ...tournamentDefaults,
          id: "t1",
          name: "Example Open",
          publicSlug: "example-open",
          isInviteOnly: true,
        }}
        tiebreakConfigs={[{ type: "BUCHHOLZ", priority: 1 }]}
        isOwner
        registrationToken="tok"
        {...extra}
      />,
    );
  }

  /** The markup inside the disabled fieldset (up to its own closing tag). */
  function fieldsetBody(html: string): string {
    const open = html.indexOf('<fieldset disabled=""');
    expect(open, "a disabled fieldset").toBeGreaterThan(-1);
    const tags = /<fieldset\b|<\/fieldset>/g;
    tags.lastIndex = open;
    let depth = 0;
    for (let m = tags.exec(html); m; m = tags.exec(html)) {
      depth += m[0] === "</fieldset>" ? -1 : 1;
      if (depth === 0) return html.slice(open, m.index);
    }
    throw new Error("unclosed fieldset");
  }

  it("is editable when readOnly is omitted (defaults to false)", () => {
    const html = form("general");
    expect(html).toContain("tournament.saveChanges");
    expect(html).not.toMatch(/<fieldset[^>]*disabled/);
  });

  it("wraps the tab panels in a disabled fieldset while keeping the tab strip outside", () => {
    const ro = form("general", { readOnly: true });
    expect(ro).toMatch(/<fieldset disabled=""/);
    expect(form("general", { readOnly: false })).not.toMatch(/<fieldset[^>]*disabled/);
    // The tab strip comes BEFORE the fieldset, so a read-only visitor can
    // still browse all tabs.
    const tablist = ro.indexOf('role="tablist"');
    expect(tablist).toBeGreaterThan(-1);
    expect(tablist).toBeLessThan(ro.indexOf("<fieldset"));
    expect(fieldsetBody(ro)).not.toContain('role="tab"');
    // …and the general tab's fields are inside it.
    expect(fieldsetBody(ro)).toMatch(/<input/);
  });

  it("refuses to submit and hides the save button when read-only", async () => {
    const ro = form("general", { readOnly: true });
    expect(ro).not.toContain('type="submit"');
    expect(ro).not.toContain("tournament.saveChanges");
    // Cancel stays.
    expect(ro).toContain("common.cancel");
    await submitHandlers.at(-1)!({ ...tournamentDefaults, name: "Example Open" });
    expect(sendTournamentForm).not.toHaveBeenCalled();

    submitHandlers.length = 0;
    form("general", { readOnly: false });
    await submitHandlers.at(-1)!({ ...tournamentDefaults, name: "Example Open" });
    expect(sendTournamentForm).toHaveBeenCalledTimes(1);
  });

  it("hides the invite-token panel when read-only", () => {
    expect(form("self-service", { readOnly: false })).toContain('data-mounted="InviteLinkPanel"');
    expect(form("self-service", { readOnly: true })).not.toContain('data-mounted="InviteLinkPanel"');
  });

  it("never renders the collaborators tab or panel (403-for-readonly GET) when read-only", () => {
    const rw = form("collaborators", { readOnly: false });
    expect(rw).toContain("tabs.collaborators");
    expect(rw).toContain('data-mounted="CollaboratorsConfig"');
    const ro = form("collaborators", { readOnly: true });
    expect(ro).not.toContain("tabs.collaborators");
    expect(ro).not.toContain('data-mounted="CollaboratorsConfig"');
  });

  it("hides the danger zone when read-only", () => {
    expect(form("other", { readOnly: false })).toContain('data-mounted="DangerZone"');
    expect(form("other", { readOnly: true })).not.toContain('data-mounted="DangerZone"');
  });

  it("passes readOnly down to the description tab (no upload, editor not editable)", () => {
    const rw = form("description", { readOnly: false });
    expect(rw).toContain('data-mounted="DescriptionUpload"');
    expect(editorOptions.map((o) => o.editable)).toEqual([true, true]);
    editorOptions.length = 0;
    const ro = form("description", { readOnly: true });
    expect(ro).not.toContain('data-mounted="DescriptionUpload"');
    expect(editorOptions.map((o) => o.editable)).toEqual([false, false]);
  });

  // TiebreakConfig and PrizeConfig carry no `readOnly` prop of their own —
  // they rely entirely on the enclosing `<fieldset disabled>` (native HTML
  // disables every descendant form control: inputs, selects, the drag-handle
  // buttons). If either tab panel moved outside the fieldset, a foreign
  // read-only arbiter could reorder tiebreaks or edit prize amounts.
  it("renders the TiebreakConfig panel inside the disabled fieldset", () => {
    const ro = form("tiebreaks", { readOnly: true });
    expect(ro).toContain("tiebreak.saveTiebreaks");
    expect(fieldsetBody(ro)).toContain("tiebreak.saveTiebreaks");
    expect(fieldsetBody(ro)).toContain("tiebreak.moveTiebreak");
    expect(ro.replace(fieldsetBody(ro), "")).not.toContain("tiebreak.");
  });

  it("renders the PrizeConfig panel inside the disabled fieldset", () => {
    const ro = form("prizes", { readOnly: true });
    const panel = fieldsetBody(ro);
    expect(panel).toContain('aria-label="prize.currency"');
    expect(panel).toContain('aria-label="prize.splitMethod"');
    // Nothing of the prizes panel outside the fieldset.
    expect(ro.replace(panel, "")).not.toContain("prize.");
  });
});

describe("description editor read-only gating (contenteditable escapes fieldset disabled)", () => {
  const tab = (readOnly: boolean) =>
    render(
      <DescriptionTab
        tournamentId="t1"
        valueDe="<p>Hallo</p>"
        valueEn=""
        onChangeDe={() => {}}
        onChangeEn={() => {}}
        readOnly={readOnly}
      />,
    );

  it("description-tab hides uploads and disables both editors when read-only", () => {
    const rw = tab(false);
    expect(count(rw, 'data-mounted="DescriptionUpload"')).toBe(2);
    expect(editorOptions.map((o) => o.editable)).toEqual([true, true]);
    editorOptions.length = 0;
    const ro = tab(true);
    expect(ro).not.toContain('data-mounted="DescriptionUpload"');
    // Two locales, each with a non-editable editor.
    expect(editorOptions.map((o) => o.editable)).toEqual([false, false]);
    expect(count(ro, 'data-mounted="EditorContent"')).toBe(2);
  });

  it("description-tab is editable when readOnly is omitted", () => {
    render(<DescriptionTab tournamentId="t1" valueDe="" valueEn="" onChangeDe={() => {}} onChangeEn={() => {}} />);
    expect(editorOptions.map((o) => o.editable)).toEqual([true, true]);
  });

  it("description-editor honors editable: contenteditable off, toolbar hidden", () => {
    const ro = render(<DescriptionEditor value="" onChange={() => {}} editable={false} />);
    expect(editorOptions.at(-1)!.editable).toBe(false);
    expect(ro).not.toContain('role="toolbar"');
    expect(ro).toContain('data-mounted="EditorContent"');

    const rw = render(<DescriptionEditor value="" onChange={() => {}} />);
    expect(editorOptions.at(-1)!.editable).toBe(true);
    expect(rw).toContain('role="toolbar"');
  });
});

describe("check-in-dashboard.tsx read-only gating", () => {
  const PLAYERS = [
    { id: "p1", name: "Alpha, Anna", startingRank: 1, email: null, checkedIn: true, checkInMethod: "QR", checkedAt: null },
    { id: "p2", name: "Beta, Bert", startingRank: 2, email: null, checkedIn: false, checkInMethod: null, checkedAt: null },
  ];
  const dashboard = (readOnly?: boolean) =>
    render(
      <CheckInDashboard
        players={PLAYERS}
        tournamentId="t1"
        total={2}
        checkedIn={1}
        {...(readOnly === undefined ? {} : { readOnly })}
      />,
    );

  it("is editable when readOnly is omitted (defaults to false)", () => {
    const html = dashboard();
    expect(html).toContain("checkIn.scanQr");
    expect(html).toContain("checkIn.markAbsent");
  });

  it("hides the scan-QR and mark-absent toolbar buttons when read-only", () => {
    const rw = dashboard(false);
    expect(rw).toContain("checkIn.scanQr");
    expect(rw).toContain("checkIn.markAbsent");
    const ro = dashboard(true);
    expect(ro).not.toContain("checkIn.scanQr");
    expect(ro).not.toContain("checkIn.markAbsent");
  });

  it("omits the actions column header and per-row check-in button when read-only", () => {
    const rw = dashboard(false);
    expect(rw).toContain("common.actions");
    expect(rw).toMatch(/<button[^>]*>checkIn\.checkIn<\/button>/);
    const ro = dashboard(true);
    expect(ro).not.toContain("common.actions");
    expect(ro).not.toMatch(/<button[^>]*>checkIn\.checkIn<\/button>/);
    expect(count(rw, "<th") - count(ro, "<th")).toBe(1);
  });

  it("keeps read affordances (status column, checked-in count) for a read-only viewer", () => {
    const ro = dashboard(true);
    expect(ro).toContain("1/2");
    expect(ro).toContain("common.status");
    expect(ro).toMatch(/<span class="bg-tag ok">[\s\S]*?checkIn\.checkedIn<\/span>/);
    expect(ro).toContain('<span class="bg-tag muted">checkIn.notCheckedIn</span>');
  });
});

describe("tournament-hero.tsx read-only badge + prop threading", () => {
  const base = { id: "t1", name: "Example Open", type: "SWISS", status: "IN_PROGRESS" as const };

  /** The hero's element tree and the props it hands TournamentNav. */
  async function hero(props: Record<string, unknown> = {}) {
    const tree = await TournamentHero({ ...base, ...props } as Parameters<typeof TournamentHero>[0]);
    const navs = findAll(tree, byType(TournamentNav));
    expect(navs).toHaveLength(1);
    return { nav: navs[0].props, html: render(tree as React.ReactElement) };
  }

  it("re-derives readOnly from getTournamentAccess when the prop is omitted", async () => {
    getTournamentAccess.mockResolvedValue({ readOnly: true, canAccessConfig: true });
    const { nav } = await hero();
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
    expect(nav.readOnly).toBe(true);
    expect(nav.canAccessConfig).toBe(true);
  });

  it("an explicit readOnly override wins over the access lookup", async () => {
    getTournamentAccess.mockResolvedValue({ readOnly: true, canAccessConfig: true });
    expect((await hero({ readOnly: false })).nav.readOnly).toBe(false);
    getTournamentAccess.mockReset();
    const both = await hero({ readOnly: true, canAccessConfig: false });
    expect(getTournamentAccess).not.toHaveBeenCalled();
    expect(both.nav).toMatchObject({ readOnly: true, canAccessConfig: false });
  });

  it("shows the read-only badge only when read-only", async () => {
    getTournamentAccess.mockResolvedValue({ readOnly: true, canAccessConfig: false });
    expect((await hero()).html).toContain("tournament.readOnlyBadge");
    getTournamentAccess.mockResolvedValue({ readOnly: false, canAccessConfig: true });
    expect((await hero()).html).not.toContain("tournament.readOnlyBadge");
    expect((await hero({ readOnly: true, canAccessConfig: true })).html).toContain("tournament.readOnlyBadge");
  });

  it("forwards the resolved readOnly (never the raw undefined prop) down to TournamentNav", async () => {
    getTournamentAccess.mockResolvedValue({ readOnly: false, canAccessConfig: true });
    const { nav } = await hero();
    expect(nav.readOnly).toBe(false);
    expect("readOnly" in nav && nav.readOnly !== undefined).toBe(true);
  });

  it("fails closed: without an access, canAccessConfig is false (not TournamentNav's default true)", async () => {
    getTournamentAccess.mockResolvedValue(null);
    const { nav } = await hero();
    expect(nav.canAccessConfig).toBe(false);
  });
});
