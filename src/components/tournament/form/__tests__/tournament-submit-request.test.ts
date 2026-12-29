import { describe, it, expect, vi } from "vitest";
import { tournamentDefaults, type TournamentFormValues } from "@/lib/validations/tournament";
import { isFideModeLocked } from "../../fide-mode-break-glass-dialog";
import { sendTournamentForm } from "../tournament-submit-request";

/**
 * Pins the request TournamentForm sends on save (create = POST, edit = PUT,
 * FIDE-mode break-glass retry = the same payload plus `breakGlass: true`).
 *
 * Static rendering (the DOM pin) never runs the submit handler, so this is the
 * only automated proof that moving the request out of tournament-form.tsx and
 * onto apiFetch did not change it. `legacyRequest` below is the inline call as
 * it stood in tournament-form.tsx before the split (onSubmit), transcribed
 * verbatim; every case asserts the new function issues the very same call.
 */

type Mode = "create" | "edit";
type FetchMock = ReturnType<typeof vi.fn<(input: string, init?: RequestInit) => Promise<Response>>>;

/** The pre-split inline request of TournamentForm.onSubmit, verbatim. */
async function legacyRequest(
  fetch: (input: string, init?: RequestInit) => Promise<Response>,
  mode: Mode,
  initialData: { id?: string } | undefined,
  data: TournamentFormValues,
  breakGlass?: unknown,
) {
  const url = mode === "create" ? "/api/tournaments" : `/api/tournaments/${initialData?.id}`;
  const method = mode === "create" ? "POST" : "PUT";

  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      breakGlass === true ? { ...data, breakGlass: true } : data,
    ),
  });
  return response;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockFetch(response: () => Response): FetchMock {
  return vi.fn(async (_input: string, _init?: RequestInit) => response());
}

const DATA: TournamentFormValues = {
  ...tournamentDefaults,
  name: "Example Open 2026",
  rounds: 7,
  dateFrom: "2026-07-01",
  dateTo: "2026-07-05",
};

/** Both calls, made with the same inputs, must be identical (incl. key order). */
async function expectSameCallAsLegacy(mode: Mode, tournamentId: string | undefined, breakGlass: boolean) {
  const legacy = mockFetch(() => json(201, { id: "t1" }));
  await legacyRequest(legacy, mode, tournamentId === undefined ? undefined : { id: tournamentId }, DATA, breakGlass);

  const current = mockFetch(() => json(201, { id: "t1" }));
  await sendTournamentForm({ mode, tournamentId, data: DATA, breakGlass, fetchImpl: current });

  expect(current).toHaveBeenCalledTimes(1);
  expect(current.mock.calls).toEqual(legacy.mock.calls);
  const [legacyUrl, legacyInit] = legacy.mock.calls[0]!;
  const [url, init] = current.mock.calls[0]!;
  expect(url).toBe(legacyUrl);
  expect(Object.keys(init!)).toEqual(Object.keys(legacyInit!));
  expect(Object.keys(init!.headers as Record<string, string>)).toEqual(
    Object.keys(legacyInit!.headers as Record<string, string>),
  );
  expect(init!.body).toBe(legacyInit!.body);
  return current.mock.calls[0]!;
}

describe("sendTournamentForm — request (create / edit / break-glass)", () => {
  it("create: POST /api/tournaments with the form values as JSON", async () => {
    const [url, init] = await expectSameCallAsLegacy("create", undefined, false);
    expect(url).toBe("/api/tournaments");
    expect(init).toEqual({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(DATA),
    });
  });

  it("create ignores a tournament id (the expert create page has none)", async () => {
    const [url] = await expectSameCallAsLegacy("create", "t1", false);
    expect(url).toBe("/api/tournaments");
  });

  it("edit: PUT /api/tournaments/<id> with the form values as JSON", async () => {
    const [url, init] = await expectSameCallAsLegacy("edit", "t1", false);
    expect(url).toBe("/api/tournaments/t1");
    expect(init).toEqual({
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(DATA),
    });
  });

  // F-A6: the settings PUT keeps an omitted field; the form clears on purpose
  // by sending the key — a detached event as `eventId: null`, an emptied
  // description as "" — so the request must carry it.
  it("edit: a detached event and emptied descriptions are sent, not dropped (F-A6)", async () => {
    const fetchImpl = mockFetch(() => json(200, { id: "t1" }));
    await sendTournamentForm({
      mode: "edit",
      tournamentId: "t1",
      data: { ...DATA, eventId: null, descriptionDe: "", descriptionEn: null },
      breakGlass: false,
      fetchImpl,
    });
    const sent = JSON.parse(fetchImpl.mock.calls[0][1]!.body as string);
    expect(sent).toMatchObject({ eventId: null, descriptionDe: "", descriptionEn: null });
    expect(Object.keys(sent)).toEqual(expect.arrayContaining(["eventId", "descriptionDe", "descriptionEn"]));
  });

  it("edit without an id keeps the old `/api/tournaments/undefined` URL", async () => {
    const [url] = await expectSameCallAsLegacy("edit", undefined, false);
    expect(url).toBe("/api/tournaments/undefined");
  });

  it("break-glass retry: the same payload with breakGlass: true appended", async () => {
    const [url, init] = await expectSameCallAsLegacy("edit", "t1", true);
    expect(url).toBe("/api/tournaments/t1");
    expect(init!.method).toBe("PUT");
    expect(init!.body).toBe(JSON.stringify({ ...DATA, breakGlass: true }));
    expect(JSON.parse(init!.body as string)).toEqual({ ...DATA, breakGlass: true });
  });

  it("break-glass on create appends the flag too (as the inline call did)", async () => {
    const [, init] = await expectSameCallAsLegacy("create", undefined, true);
    expect(init!.body).toBe(JSON.stringify({ ...DATA, breakGlass: true }));
  });
});

describe("sendTournamentForm — response reading matches the inline handler", () => {
  it("success: the parsed body (the handler routes to result.id)", async () => {
    const res = await sendTournamentForm({
      mode: "create",
      tournamentId: undefined,
      data: DATA,
      breakGlass: false,
      fetchImpl: mockFetch(() => json(201, { id: "new-id" })),
    });
    expect(res).toEqual({ ok: true, status: 201, data: { id: "new-id" } });
  });

  it("success with a non-JSON body rejects, as `await response.json()` did (outer catch → saveFailed)", async () => {
    await expect(
      sendTournamentForm({
        mode: "edit",
        tournamentId: "t1",
        data: DATA,
        breakGlass: false,
        fetchImpl: mockFetch(() => new Response("<html>", { status: 200 })),
      }),
    ).rejects.toThrow();
  });

  it("FIDE-mode lock: the whole error body is handed back so isFideModeLocked sees the code", async () => {
    const res = await sendTournamentForm({
      mode: "edit",
      tournamentId: "t1",
      data: DATA,
      breakGlass: false,
      fetchImpl: mockFetch(() => json(409, { error: "locked", code: "FIDE_MODE_LOCKED" })),
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(409);
    expect(res.error).toBe("locked");
    expect(isFideModeLocked(res.body)).toBe(true);
  });

  it("error with a message: body.error is a string (the handler shows it)", async () => {
    const res = await sendTournamentForm({
      mode: "edit",
      tournamentId: "t1",
      data: DATA,
      breakGlass: false,
      fetchImpl: mockFetch(() => json(400, { error: "Type change rejected" })),
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(400);
    expect((res.body as { error?: unknown }).error).toBe("Type change rejected");
    expect(isFideModeLocked(res.body)).toBe(false);
  });

  it("error with a non-JSON body: no throw, empty body (the old try/catch kept the generic message)", async () => {
    const res = await sendTournamentForm({
      mode: "edit",
      tournamentId: "t1",
      data: DATA,
      breakGlass: false,
      fetchImpl: mockFetch(() => new Response("Bad Gateway", { status: 502 })),
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(502);
    expect(res.body).toEqual({});
    expect(isFideModeLocked(res.body)).toBe(false);
  });

  it("a network error rejects exactly like fetch did", async () => {
    await expect(
      sendTournamentForm({
        mode: "create",
        tournamentId: undefined,
        data: DATA,
        breakGlass: false,
        fetchImpl: vi.fn(async () => {
          throw new TypeError("Failed to fetch");
        }),
      }),
    ).rejects.toThrow("Failed to fetch");
  });
});
