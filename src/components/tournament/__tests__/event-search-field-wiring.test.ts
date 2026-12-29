import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type React from "react";
import { tournamentDefaults } from "@/lib/validations/tournament";

/**
 * The Event picker of the tournament form: `EventSearchField`, a debounced,
 * paginated search, instead of a native <select> fed by fetching the whole
 * Event pool (`/api/events?pageSize=200`) on mount — broken once the system
 * grows past 200 events.
 *
 * Everything is mounted with src/test/component-harness.ts:
 *
 * - The form side renders TournamentForm's general tab, and mounts the form
 *   and the event field it wires (with the props the general section hands
 *   it) with their effects run, to show the picker is the search field,
 *   bound to `eventId`, and that mounting the form fetches no events.
 * - The field itself is mounted with its effects run after every render;
 *   timers are faked and `apiFetch` answers with promises the test resolves —
 *   enough to type, wait for the debounce, page, pick, clear and race two
 *   responses.
 */

vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);

// Key-echo translator like src/test/setup-intl.ts, plus `t.has` (TiebreakConfig).
vi.mock("next-intl", () => ({
  useTranslations: (namespace?: string) => {
    const t = (key: string) => (namespace ? `${namespace}.${key}` : key);
    t.has = () => false;
    return t;
  },
  useLocale: () => "en",
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/tournaments/new/expert",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/client/api-fetch", () => ({ apiFetch: vi.fn() }));

import { apiFetch } from "@/lib/client/api-fetch";
import { Input } from "@/components/ui/input";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { EventSearchField } from "../event-search-field";
import { GeneralBasicsSection } from "../form/general-basics-section";
import { TournamentForm } from "../tournament-form";
import { byType, findAll, findOne, mountComponent, textOf, type Mounted } from "@/test/component-harness";

type FieldProps = React.ComponentProps<typeof EventSearchField>;
type FormProps = React.ComponentProps<typeof TournamentForm>;

// --- apiFetch answers -------------------------------------------------------

type Deferred = { url: string; resolve: (value: unknown) => void; reject: (err: unknown) => void };
let requests: Deferred[] = [];

function answerLater() {
  vi.mocked(apiFetch).mockImplementation(((url: string) =>
    new Promise((resolve, reject) => requests.push({ url, resolve, reject }))) as never);
}

const searchUrls = () => requests.map((r) => r.url).filter((u) => u.startsWith("/api/events?"));

function event(id: string, name: string) {
  return { id, name, location: null, dateFrom: null, dateTo: null };
}

// --- the mounted field ----------------------------------------------------------

let props: FieldProps;
let field: Mounted<FieldProps> | null = null;

/** One render of the field (its effects run after it). */
const render = () => field!.render(props);
const view = () => render().tree;
const markup = () => render().html;

function mount(value: string | null = null) {
  props = { value, onChange: vi.fn() };
  field = mountComponent(EventSearchField, props, { autoRunEffects: true });
  return view();
}

function unmount() {
  field?.unmount();
  field = null;
}

const searchInput = () => findAll(view(), byType(Input))[0];
const pagination = () => findAll(view(), byType(PaginationControls))[0];
const resultButtons = () =>
  findAll(view(), (el) => el.type === "button" && typeof el.props.onClick === "function");

function type(query: string) {
  (searchInput()!.props.onChange as (e: unknown) => void)({ target: { value: query } });
  view();
}

async function settle() {
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  requests = [];
  vi.mocked(apiFetch).mockReset();
  answerLater();
});

afterEach(() => {
  unmount();
  vi.useRealTimers();
});

// --- the form ------------------------------------------------------------------

function renderForm(formProps: Record<string, unknown>): string {
  return mountComponent(TournamentForm, formProps as unknown as FormProps).render().html;
}

/** The general tab's "Event" field block. */
function eventFieldBlock(html: string): string {
  const label = html.indexOf(">event.eventField<");
  expect(label, "the event field renders").toBeGreaterThan(-1);
  return html.slice(label, html.indexOf("event.eventFieldHelp", label));
}

function sectionProps(eventId: string | null | undefined) {
  return {
    values: { ...tournamentDefaults, eventId },
    setValue: vi.fn(),
    register: vi.fn(() => ({})),
    errors: {},
    mode: "create",
  } as unknown as React.ComponentProps<typeof GeneralBasicsSection>;
}

describe("tournament-form Event picker wiring", () => {
  it("mounting the form does NOT fetch the event pool (no /api/events?pageSize=200)", async () => {
    vi.useRealTimers();
    // The form's own effects (and its hooks')…
    const form = mountComponent(TournamentForm, { mode: "create" } as FormProps);
    const html = form.render().html;
    form.runEffects();
    // …and the event field's, with the props the general section wires.
    const wired = findOne(
      mountComponent(GeneralBasicsSection, sectionProps(tournamentDefaults.eventId)).render().tree,
      byType(EventSearchField),
    ).props as unknown as FieldProps;
    const picker = mountComponent(EventSearchField, wired);
    picker.render();
    picker.runEffects();
    await Promise.resolve();
    expect(eventFieldBlock(html)).toContain('aria-label="event.searchPlaceholder"');
    const eventCalls = vi.mocked(apiFetch).mock.calls.map(([url]) => url).filter((u) => u.startsWith("/api/events"));
    expect(eventCalls).toEqual([]);
  });

  it("renders the EventSearchField, not a native <select> of events", () => {
    const block = eventFieldBlock(renderForm({ mode: "create" }));
    expect(block).toMatch(/<input [^>]*placeholder="event.searchPlaceholder"/);
    expect(block).not.toContain("<select");
    expect(block).not.toContain("<option");
  });

  it("shows the selected event (with a clear button) for a tournament that has one", () => {
    const block = eventFieldBlock(
      renderForm({ mode: "edit", initialData: { ...tournamentDefaults, id: "t1", name: "Open", eventId: "evt-1234567890" } }),
    );
    expect(block).toContain('aria-label="event.clearSelection"');
    expect(block).not.toContain("event.searchPlaceholder");
  });

  it("binds the picker to RHF eventId: value in, setValue(\"eventId\", id) out", () => {
    const find = (p: React.ComponentProps<typeof GeneralBasicsSection>) =>
      findOne(mountComponent(GeneralBasicsSection, p).render().tree, byType(EventSearchField));

    const withEvent = sectionProps("evt-1");
    const field = find(withEvent);
    expect(field.props.value).toBe("evt-1");
    (field.props.onChange as (id: string | null) => void)("evt-2");
    expect(withEvent.setValue).toHaveBeenCalledWith("eventId", "evt-2", { shouldDirty: true });
    (field.props.onChange as (id: string | null) => void)(null);
    expect(withEvent.setValue).toHaveBeenLastCalledWith("eventId", null, { shouldDirty: true });

    expect(find(sectionProps("")).props.value).toBeNull();
    expect(find(sectionProps(undefined)).props.value).toBeNull();
  });
});

describe("EventSearchField search", () => {
  it("does not fetch anything on mount without a query", async () => {
    mount();
    await vi.advanceTimersByTimeAsync(1000);
    expect(apiFetch).not.toHaveBeenCalled();
    expect(markup()).not.toContain("event.noResults");
  });

  it("requires at least 2 chars before searching", async () => {
    mount();
    type("a");
    await vi.advanceTimersByTimeAsync(1000);
    expect(apiFetch).not.toHaveBeenCalled();
    type("ab");
    await vi.advanceTimersByTimeAsync(300);
    expect(searchUrls()).toEqual(["/api/events?q=ab&page=1&pageSize=10"]);
  });

  it("uses the paginated /api/events search endpoint", async () => {
    mount();
    type("Spring");
    await vi.advanceTimersByTimeAsync(300);
    const [url, options] = vi.mocked(apiFetch).mock.calls[0];
    const parsed = new URL(url, "http://x");
    expect(parsed.pathname).toBe("/api/events");
    expect(Object.fromEntries(parsed.searchParams)).toEqual({ q: "Spring", page: "1", pageSize: "10" });
    expect(options).toEqual({ errorBody: "skip" });
  });

  it("debounces the search: one request for the last query, 300 ms after typing stops", async () => {
    mount();
    type("Sp");
    await vi.advanceTimersByTimeAsync(200);
    type("Spr");
    await vi.advanceTimersByTimeAsync(200);
    type("Spri");
    await vi.advanceTimersByTimeAsync(299);
    expect(apiFetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(searchUrls()).toEqual(["/api/events?q=Spri&page=1&pageSize=10"]);
  });

  it("shows the results, the loading state while waiting and the no-results text", async () => {
    mount();
    type("Spring");
    await vi.advanceTimersByTimeAsync(300);
    expect(markup()).toContain("common.loading");
    requests[0].resolve({ ok: true, data: { items: [event("e1", "Spring Festival")], total: 1 } });
    await settle();
    expect(markup()).toContain("Spring Festival");
    expect(markup()).not.toContain("common.loading");

    type("Nothing");
    await vi.advanceTimersByTimeAsync(300);
    requests[1].resolve({ ok: true, data: { items: [], total: 0 } });
    await settle();
    expect(markup()).toContain("event.noResults");
  });

  it("resets to page 1 on query change", async () => {
    mount();
    type("Open");
    await vi.advanceTimersByTimeAsync(300);
    requests[0].resolve({ ok: true, data: { items: [event("e1", "Open 1")], total: 25 } });
    await settle();
    (pagination()!.props.onPageChange as (p: number) => void)(2);
    view();
    await vi.advanceTimersByTimeAsync(300);
    expect(searchUrls().at(-1)).toBe("/api/events?q=Open&page=2&pageSize=10");
    requests[1].resolve({ ok: true, data: { items: [event("e11", "Open 11")], total: 25 } });
    await settle();
    expect(pagination()!.props.page).toBe(2);

    type("Opens");
    expect(pagination()!.props.page).toBe(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(searchUrls().at(-1)).toBe("/api/events?q=Opens&page=1&pageSize=10");
  });

  it("picking a result selects it; clearing hands back null", async () => {
    mount();
    type("Spring");
    await vi.advanceTimersByTimeAsync(300);
    requests[0].resolve({ ok: true, data: { items: [event("e1", "Spring Festival")], total: 1 } });
    await settle();
    const pick = resultButtons().find((el) => textOf(el).includes("Spring Festival"))!;
    (pick.props.onClick as () => void)();
    expect(props.onChange).toHaveBeenCalledWith("e1");

    props = { ...props, value: "e1" };
    expect(markup()).toContain("Spring Festival");
    const clear = findOne(view(), (el) => el.props["aria-label"] === "event.clearSelection");
    (clear.props.onClick as () => void)();
    expect(props.onChange).toHaveBeenLastCalledWith(null);
  });
});

describe("EventSearchField avoids stale-result races", () => {
  // The fetch is fired *after* the debounce timer expires, but typing more
  // characters during the in-flight request schedules another fetch. If the
  // older response resolved after the newer one, the stale results would
  // overwrite the user's current query. Cancellation must be in scope of each
  // effect run, not just timer cancellation, because the timer is gone by
  // the time the response is being parsed.
  it("a response that arrives after the query changed is ignored", async () => {
    mount();
    type("Sp");
    await vi.advanceTimersByTimeAsync(300);
    type("Spring");
    await vi.advanceTimersByTimeAsync(300);
    expect(searchUrls()).toEqual([
      "/api/events?q=Sp&page=1&pageSize=10",
      "/api/events?q=Spring&page=1&pageSize=10",
    ]);

    requests[1].resolve({ ok: true, data: { items: [event("new", "Spring Festival")], total: 1 } });
    await settle();
    requests[0].resolve({ ok: true, data: { items: [event("old", "Spa Open")], total: 40 } });
    await settle();

    const html = markup();
    expect(html).toContain("Spring Festival");
    expect(html).not.toContain("Spa Open");
    expect(pagination()).toBeUndefined(); // the stale total (40) did not land either
    expect(html).not.toContain("common.loading");
  });

  it("a failed stale response does not clear the current results", async () => {
    mount();
    type("Sp");
    await vi.advanceTimersByTimeAsync(300);
    type("Spring");
    await vi.advanceTimersByTimeAsync(300);
    requests[1].resolve({ ok: true, data: { items: [event("new", "Spring Festival")], total: 1 } });
    await settle();
    requests[0].resolve({ ok: false, status: 500 });
    await settle();
    expect(markup()).toContain("Spring Festival");
  });

  it("an unmounted field ignores a response still in flight", async () => {
    mount();
    type("Spring");
    await vi.advanceTimersByTimeAsync(300);
    const mounted = field!;
    const before = [...mounted.slots];
    const updates = mounted.setterCalls.length;
    unmount();
    requests[0].resolve({ ok: true, data: { items: [event("e1", "Spring Festival")], total: 1 } });
    await settle();
    // The harness does not drop a setter call after unmount: none was made.
    expect(mounted.setterCalls).toHaveLength(updates);
    expect(mounted.slots).toEqual(before);
  });
});

describe("EventSearchField preselected event", () => {
  it("hydrates a preselected eventId via /api/events/{id}", async () => {
    mount("evt-1234567890");
    expect(requests.map((r) => r.url)).toEqual(["/api/events/evt-1234567890"]);
    expect(markup()).toContain("common.loading");
    requests[0].resolve({ ok: true, data: { name: "Spring Festival" } });
    await settle();
    expect(markup()).toContain("Spring Festival");
    // Never searches while an event is selected.
    await vi.advanceTimersByTimeAsync(1000);
    expect(searchUrls()).toEqual([]);
  });

  it("drops the label in the same render when the selection is cleared from outside", async () => {
    mount("evt-1234567890");
    requests[0].resolve({ ok: true, data: { name: "Spring Festival" } });
    await settle();
    expect(markup()).toContain("Spring Festival");
    // The parent clears the value: the field adjusts its state while rendering.
    props = { ...props, value: null };
    const html = markup();
    expect(html).not.toContain("Spring Festival");
    expect(html).toContain('placeholder="event.searchPlaceholder"');
    // A later selection starts without the old label (loading until hydrated).
    props = { ...props, value: "evt-2" };
    expect(markup()).not.toContain("Spring Festival");
  });

  it("falls back to the short id when the event cannot be loaded", async () => {
    mount("evt-1234567890");
    requests[0].resolve({ ok: false, status: 404 });
    await settle();
    expect(markup()).toContain("#evt-1234");
  });
});

describe("EventSearchField a11y and i18n", () => {
  it("the search Input has an aria-label so screen readers announce it", () => {
    // The <Label> in the parent form is not associated with the Input via
    // htmlFor/id (the picker is a div, not a single input), so the field
    // must self-describe.
    mount();
    expect(searchInput()!.props["aria-label"]).toBe("event.searchPlaceholder");
    expect(markup()).toMatch(/<input [^>]*aria-label="event.searchPlaceholder"/);
  });

  it("uses i18n keys under the event namespace", async () => {
    mount();
    expect(markup()).toContain('placeholder="event.searchPlaceholder"');
    type("zz");
    await vi.advanceTimersByTimeAsync(300);
    requests[0].resolve({ ok: true, data: { items: [], total: 0 } });
    await settle();
    expect(markup()).toContain(">event.noResults<");
    unmount();

    mount("e1");
    expect(markup()).toContain('aria-label="event.clearSelection"');
  });
});
