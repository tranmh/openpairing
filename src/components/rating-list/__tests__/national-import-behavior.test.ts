import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

/**
 * NationalImport, the multi-step national rating-list import (CSV with a
 * column mapping, or the fixed-width BSB281 format), driven without a DOM.
 *
 * The component is mounted with src/test/component-harness.ts: each render
 * returns its element tree, whose handlers a test calls directly (click,
 * change, drag, drop), and the next render shows the updated state. Its
 * `useState` values and `useRef` objects are read from the harness.
 * `FileReader` is a stub that "reads" the content registered for a `File`.
 */

vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);

// Key-echo translator that also shows the params (counts, file names).
vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: (namespace: string) => (key: string, params?: Record<string, unknown>) =>
    `${namespace}.${key}${params ? `(${Object.entries(params).map(([k, v]) => `${k}=${v}`).join(",")})` : ""}`,
}));

vi.mock("@/lib/client/api-fetch", () => ({ apiFetch: vi.fn() }));

const bsbFailure = vi.hoisted(() => ({ error: null as Error | null }));
vi.mock("@/lib/parsers/bsb281", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/parsers/bsb281")>();
  return {
    ...actual,
    parseBsb281: (content: string) => {
      if (bsbFailure.error) throw bsbFailure.error;
      return actual.parseBsb281(content);
    },
  };
});

import { apiFetch } from "@/lib/client/api-fetch";
import { NationalImport, guessField } from "../national-import";
import { findAll, mountComponent, textOf, type Mounted } from "@/test/component-harness";
import type { Element } from "@/test/element-tree";

// --- the mounted component ------------------------------------------------

type El = Element;

let onImported: Mock<() => void>;
let mounted: Mounted;

/** Mount a fresh wizard; returns its first render's markup. */
function mount(): string {
  onImported = vi.fn();
  mounted = mountComponent(NationalImport, { onImported });
  return mounted.render().html;
}

const view = () => mounted.render().tree;
const html = () => mounted.render().html;
/** The component's state values right now (a copy). */
const states = () => [...mounted.slots];
const refValues = () => mounted.refs.map((ref) => ref.current);
const text = (node: unknown) => textOf(node, { separator: "" });

function find(predicate: (el: El) => boolean, what: string): El {
  const found = findAll(view(), predicate)[0];
  expect(found, what).toBeDefined();
  return found!;
}

const button = (label: string) =>
  find((el) => el.type === "button" && text(el).startsWith(label), `button ${label}`);
const importButton = () => button("ratingList.importEntries");
const dropZone = () => find((el) => typeof el.props.onDrop === "function", "the drop zone");
const fileInput = () => find((el) => el.type === "input" && el.props.type === "file", "the file input");
const select = (header: string) =>
  find((el) => el.type === "select" && el.props["aria-label"] === header, `select ${header}`);

// --- files ------------------------------------------------------------------

const contents = new Map<File, string>();
class FakeFileReader {
  onload: ((e: { target: { result: string } }) => void) | null = null;
  onerror: (() => void) | null = null;
  readAsText(file: File) {
    this.onload?.({ target: { result: contents.get(file) ?? "" } });
  }
}

function file(name: string, content: string): File {
  const f = new File([content], name);
  contents.set(f, content);
  return f;
}

function drop(f?: File) {
  const preventDefault = vi.fn();
  (dropZone().props.onDrop as (e: unknown) => void)({
    preventDefault,
    dataTransfer: { files: f ? [f] : [] },
  });
  return preventDefault;
}

function changeMapping(header: string, value: string) {
  (select(header).props.onChange as (e: unknown) => void)({ target: { value } });
}

const CSV = "Name,Elo,Club\nAda Lovelace,2100,London\n\nAlan Turing,2050,Cambridge\n   \nGrace Hopper,1990,Navy\n";

/** One BSB281 record: membership no. (8) + name (31) + rating (4) + country (3). */
function bsbLine(id: string, name: string, rating: string, country: string): string {
  return id.padEnd(8) + name.padEnd(31) + rating.padStart(4, "0") + country;
}
const BSB = [bsbLine("12345678", "Player One", "1500", "GER"), bsbLine("87654321", "Player Two", "1600", "USA")].join("\n");

/** The form data of the last import request. */
function lastRequest(): { url: string; body: FormData } {
  const [url, options] = vi.mocked(apiFetch).mock.calls.at(-1)!;
  return { url, body: (options as { rawBody: FormData }).rawBody };
}

const isUploadStep = (markup: string) => markup.includes('role="radiogroup"') && markup.includes("ratingList.dragDrop");

beforeEach(() => {
  vi.stubGlobal("FileReader", FakeFileReader);
  vi.mocked(apiFetch).mockReset();
  bsbFailure.error = null;
});

// --- tests -------------------------------------------------------------------

describe("NationalImport — guessField header auto-detection", () => {
  it.each(["name", "player", "player name"])("recognizes %j as the 'name' column", (h) => {
    expect(guessField(h)).toBe("name");
  });

  it.each(["rating", "elo", "rtg"])("recognizes %j as the 'rating' column", (h) => {
    expect(guessField(h)).toBe("rating");
  });

  it.each(["id", "national id", "nationalid", "nat_id"])(
    "recognizes %j as nationalId (not confused with fideId)",
    (h) => {
      expect(guessField(h)).toBe("nationalId");
    },
  );

  it.each(["fide id", "fideid", "fide_id", "fide"])("recognizes %j as fideId", (h) => {
    expect(guessField(h)).toBe("fideId");
  });

  it("lower-cases and trims the header before matching (case/whitespace-insensitive)", () => {
    expect(guessField("  Player Name ")).toBe("name");
    expect(guessField("ELO")).toBe("rating");
    expect(guessField("\tFIDE_ID\n")).toBe("fideId");
  });

  it("falls back to 'skip' for any unrecognized header (never crashes/returns undefined)", () => {
    for (const h of ["", "  ", "surname", "rating2", "name;", "Ψ"]) expect(guessField(h), h).toBe("skip");
  });

  it("pre-selects the guessed field for every column of the loaded file", () => {
    mount();
    drop(file("list.csv", "Player,RTG,Fide ID,Notes\nA,1,2,x\n"));
    expect(select("Player").props.value).toBe("name");
    expect(select("RTG").props.value).toBe("rating");
    expect(select("Fide ID").props.value).toBe("fideId");
    expect(select("Notes").props.value).toBe("skip");
  });
});

describe("NationalImport — import validity gate", () => {
  it("requires BOTH a name and a rating column mapped before import is allowed", () => {
    mount();
    drop(file("list.csv", CSV));
    expect(importButton().props.disabled).toBe(false);
    expect(html()).not.toContain("ratingList.nameAndRatingRequired");

    changeMapping("Name", "club");
    expect(importButton().props.disabled).toBe(true);
    expect(html()).toContain("ratingList.nameAndRatingRequired");

    changeMapping("Name", "name");
    changeMapping("Elo", "nationalId");
    expect(importButton().props.disabled).toBe(true);

    changeMapping("Elo", "rating");
    expect(importButton().props.disabled).toBe(false);
  });

  it("columns explicitly set to 'skip' do not count as mapped", () => {
    mount();
    drop(file("list.csv", CSV));
    changeMapping("Name", "skip");
    expect(importButton().props.disabled).toBe(true);
    changeMapping("Elo", "skip");
    changeMapping("Club", "skip");
    expect(importButton().props.disabled).toBe(true);
    expect(html()).toContain("ratingList.nameAndRatingRequired");
  });

  it("entryCount subtracts exactly 1 for the header row and ignores blank lines", () => {
    mount();
    drop(file("list.csv", CSV));
    // 3 data rows; blank and whitespace-only lines do not count.
    expect(text(importButton())).toBe('ratingList.importEntries(count=3)');
  });
});

describe("NationalImport — step state machine", () => {
  it("starts on the 'upload' step", () => {
    expect(isUploadStep(mount())).toBe(true);
  });

  it("a successful file parse advances straight to 'mapping' (skipping any intermediate step)", () => {
    mount();
    drop(file("list.csv", CSV));
    const markup = html();
    expect(markup).toContain('ratingList.mapColumns(fileName=list.csv)');
    expect(markup).toContain("<select");
    expect(markup).not.toContain("ratingList.importingFile");
  });

  it("a CSV parse failure surfaces the error but does NOT advance the step", () => {
    mount();
    drop(file("empty.csv", "   \n\n"));
    const markup = html();
    expect(isUploadStep(markup)).toBe(true);
    expect(markup).toContain("File is empty");
  });

  it("a BSB281 parse failure surfaces the error but does NOT advance the step", () => {
    mount();
    (button("ratingList.formatBsb281").props.onClick as () => void)();
    bsbFailure.error = new Error("bad BSB281 record");
    drop(file("list.bsb", BSB));
    const markup = html();
    expect(isUploadStep(markup)).toBe(true);
    expect(markup).toContain("bad BSB281 record");
  });

  it("shows the importing step while the request runs", async () => {
    let finish!: (value: unknown) => void;
    vi.mocked(apiFetch).mockReturnValue(new Promise((resolve) => (finish = resolve)) as never);
    mount();
    drop(file("list.csv", CSV));
    const pending = (importButton().props.onClick as () => Promise<void>)();
    expect(html()).toContain('ratingList.importingFile(fileName=list.csv)');
    finish({ ok: true });
    await pending;
  });

  it("CSV import failure returns the user to the mapping step so their choices survive", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: false, error: "Server says no" } as never);
    mount();
    drop(file("list.csv", CSV));
    changeMapping("Club", "skip");
    await (importButton().props.onClick as () => Promise<void>)();
    const markup = html();
    expect(markup).toContain('ratingList.mapColumns(fileName=list.csv)');
    expect(markup).toContain("Server says no");
    expect(select("Club").props.value).toBe("skip");
    expect(onImported).not.toHaveBeenCalled();
  });

  it("BSB281 import failure returns the user to the bsb281 preview", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: false, error: "" } as never);
    mount();
    (button("ratingList.formatBsb281").props.onClick as () => void)();
    drop(file("list.bsb", BSB));
    await (importButton().props.onClick as () => Promise<void>)();
    const markup = html();
    expect(markup).toContain('ratingList.bsb281PreviewTitle(fileName=list.bsb)');
    expect(markup).toContain("ratingList.failedImport");
  });

  it("import success fully resets state (not just the step) before notifying the parent", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: true } as never);
    const fresh = (mount(), states());
    drop(file("list.csv", CSV));
    let atNotify: { markup: string; states: unknown[] } | null = null;
    onImported.mockImplementation(() => {
      atNotify = { markup: html(), states: states() };
    });
    await (importButton().props.onClick as () => Promise<void>)();
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(isUploadStep(atNotify!.markup)).toBe(true);
    expect(atNotify!.states).toEqual(fresh);
  });

  it("Cancel (resetState) clears every piece of wizard state, including the file", () => {
    const fresh = (mount(), states());
    drop(file("list.csv", CSV));
    changeMapping("Club", "skip");
    expect(refValues().some((v) => v instanceof File), "fileRef holds the dropped file").toBe(true);
    (button("common.cancel").props.onClick as () => void)();
    // Exactly the state of a fresh wizard (the format, CSV here, is kept).
    expect(states()).toEqual(fresh);
    expect(isUploadStep(html())).toBe(true);
    // The remembered file is gone too (fileInputRef, fileRef).
    expect(refValues()).toEqual([null, null]);
  });

  it("Cancel on the BSB281 preview clears the parsed result and the file", () => {
    const fresh = (mount(), states());
    (button("ratingList.formatBsb281").props.onClick as () => void)();
    drop(file("list.bsb", BSB));
    (button("common.cancel").props.onClick as () => void)();
    const expected = fresh.map((v) => (v === "csv" ? "bsb281" : v));
    expect(states()).toEqual(expected);
    expect(refValues()).toEqual([null, null]);
  });
});

describe("NationalImport — BSB281 format toggle", () => {
  const checked = (label: string) => button(label).props["aria-checked"];

  it("defaults to the CSV format", () => {
    mount();
    expect(checked("ratingList.formatCsv")).toBe(true);
    expect(checked("ratingList.formatBsb281")).toBe(false);
  });

  it("BSB281 branch parses client-side via parseBsb281 and skips column mapping entirely", () => {
    mount();
    (button("ratingList.formatBsb281").props.onClick as () => void)();
    expect(checked("ratingList.formatBsb281")).toBe(true);
    drop(file("list.bsb", BSB));
    const markup = html();
    expect(markup).toContain('ratingList.bsb281PreviewTitle(fileName=list.bsb)');
    expect(markup).not.toContain("<select");
    expect(markup).toContain("<td>Player One</td><td>1500</td><td>12345678</td><td>GER</td>");
    expect(text(importButton())).toBe('ratingList.importEntries(count=2)');
  });

  it("submits the bsb281 format field instead of a mapping when importing", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: true } as never);
    mount();
    (button("ratingList.formatBsb281").props.onClick as () => void)();
    const f = file("list.bsb", BSB);
    drop(f);
    await (importButton().props.onClick as () => Promise<void>)();
    const { url, body } = lastRequest();
    expect(url).toBe("/api/rating-lists");
    expect(body.get("type")).toBe("NATIONAL");
    expect(body.get("format")).toBe("bsb281");
    expect(body.has("mapping")).toBe(false);
    expect((body.get("file") as File).name).toBe(f.name);
  });

  it("a CSV import submits the column mapping and no format field", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: true } as never);
    mount();
    drop(file("list.csv", CSV));
    changeMapping("Club", "skip");
    await (importButton().props.onClick as () => Promise<void>)();
    const { body } = lastRequest();
    expect(body.has("format")).toBe(false);
    expect(JSON.parse(body.get("mapping") as string)).toEqual({ Name: "name", Elo: "rating", Club: "skip" });
  });

  it("the file input's accept attribute switches with the selected format", () => {
    mount();
    expect(fileInput().props.accept).toBe(".csv,.txt");
    (button("ratingList.formatBsb281").props.onClick as () => void)();
    expect(fileInput().props.accept).toBe(".bsb,.txt");
    (button("ratingList.formatCsv").props.onClick as () => void)();
    expect(fileInput().props.accept).toBe(".csv,.txt");
  });
});

describe("NationalImport — drag & drop", () => {
  const dropBorder = () => (dropZone().props.style as { border: string }).border;

  it("both dragover and drop call preventDefault (required for the browser to accept the drop)", () => {
    mount();
    const overPrevent = vi.fn();
    (dropZone().props.onDragOver as (e: unknown) => void)({ preventDefault: overPrevent });
    expect(overPrevent).toHaveBeenCalled();
    expect(drop()).toHaveBeenCalled();
  });

  it("dragover highlights the drop zone and drop always clears it, even without a file", () => {
    mount();
    const idle = dropBorder();
    (dropZone().props.onDragOver as (e: unknown) => void)({ preventDefault: vi.fn() });
    expect(dropBorder()).not.toBe(idle);
    drop();
    expect(dropBorder()).toBe(idle);
    expect(isUploadStep(html())).toBe(true);
  });

  it("a dropped file is read like a chosen one", () => {
    mount();
    (dropZone().props.onDragOver as (e: unknown) => void)({ preventDefault: vi.fn() });
    drop(file("list.csv", CSV));
    expect(html()).toContain('ratingList.mapColumns(fileName=list.csv)');
  });
});
