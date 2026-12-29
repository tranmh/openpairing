/**
 * Explained blocks over HTTP (docs/plans/arbiter-flexibility.md, "Shared
 * mechanism"): the round POST with its query flags and acknowledgements, the
 * readiness GET, `forceComplete`, and the assertions on a 409
 *
 *   { error, code, block: { code, reason, consequence, overridable, ack, workarounds[] } }
 *
 * An overridable (class i) block is accepted with `?ack=CODE` (repeatable or
 * comma-separated) or a body `acknowledge: [CODE]`; class ii never is.
 *
 * Every request goes through `driver.rawRequest`, so the helpers work under
 * both the `api` and the `ui` driver and never throw on a non-2xx answer.
 */
import { expect } from "@playwright/test";
import type { TournamentDriver } from "../drivers/tournament-driver";

// ─── Wire shapes ──────────────────────────────────────────────────────────

/** What `driver.rawRequest` answers: status, parsed body, headers. */
export type RawResponse = Awaited<ReturnType<TournamentDriver["rawRequest"]>>;

/** One way out of a block: an action the page runs, or a link. */
export interface BlockWorkaround {
  id: string;
  kind: "action" | "link";
  label: string;
  href?: string;
  params?: Record<string, string | number>;
}

/** The `block` member of a 409 explained block (translated, interpolated texts). */
export interface BlockPayload {
  code: string;
  reason: string;
  /** What accepting changes; null for a class-ii block. */
  consequence: string | null;
  overridable: boolean;
  /** The code to acknowledge (usually `code`; null for class ii). */
  ack: string | null;
  workarounds: BlockWorkaround[];
  detail?: string;
}

/** A whole 409 body: legacy `error` / `code` plus `block`, and route-specific extras. */
export interface BlockedBody {
  error: string;
  code: string;
  block: BlockPayload;
  [key: string]: unknown;
}

/** `GET …/rounds/next/readiness`: every prelude block of the next round, nothing written. */
export interface ReadinessBody {
  ready: boolean;
  nextRoundNumber: number | null;
  pairingSystem: string | null;
  pairingSystemLabel: string | null;
  blocks: BlockedBody[];
}

// ─── Requests ─────────────────────────────────────────────────────────────

/** Query flags and body of `POST /api/tournaments/{id}/rounds`. */
export interface PostRoundOptions {
  /** `?preview=1`: the pairing preview, nothing written. */
  preview?: boolean;
  /** `?manual=1`: the round made by hand. */
  manual?: boolean;
  /** `?bracket=WINNER|LOSER`: the side of a double-elimination round made by hand. */
  bracket?: "WINNER" | "LOSER";
  /** `?force=1`: the legacy acknowledgement of PARTICIPANTS_NOT_SORTED. */
  force?: boolean;
  /** `?unratedLottery=1`: draw the unrated players' starting ranks first. */
  unratedLottery?: boolean;
  /** `?ack=A,B`: acknowledged block codes (one comma-separated parameter). */
  ack?: string[];
  /** Extra raw query text, appended as is (e.g. `"ack=A&ack=B"`); a leading `?` / `&` is dropped. */
  query?: string;
  /** JSON body (e.g. `{ acknowledge: [...] }`, `{ previewHash, previewToken }`); none when omitted. */
  body?: unknown;
}

/** The query string (with its leading `?`, or empty) the options of `postRound` / `forceComplete` produce. */
export function roundQuery(opts: Omit<PostRoundOptions, "body">): string {
  const parts: string[] = [];
  if (opts.preview) parts.push("preview=1");
  if (opts.manual) parts.push("manual=1");
  if (opts.bracket) parts.push(`bracket=${opts.bracket}`);
  if (opts.force) parts.push("force=1");
  if (opts.unratedLottery) parts.push("unratedLottery=1");
  if (opts.ack && opts.ack.length > 0) parts.push(`ack=${opts.ack.join(",")}`);
  const raw = opts.query?.replace(/^[?&]/, "");
  if (raw) parts.push(raw);
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}

/** `POST /api/tournaments/{tid}/rounds` — generate (or preview, or make by hand) the next round. */
export function postRound(
  driver: TournamentDriver,
  tid: string,
  opts: PostRoundOptions = {},
): Promise<RawResponse> {
  return driver.rawRequest("POST", `/api/tournaments/${tid}/rounds${roundQuery(opts)}`, opts.body);
}

/** `GET …/rounds/next/readiness`, asserted 200. */
export async function readiness(driver: TournamentDriver, tid: string): Promise<ReadinessBody> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/next/readiness`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as ReadinessBody;
}

/** The block codes a readiness answer lists, in the prelude's order. */
export function blockCodes(r: ReadinessBody): string[] {
  return r.blocks.map((b) => b.block.code);
}

/** Options of `forceComplete`. */
export interface ForceCompleteOptions {
  /** The result the open games get (default on the server: DOUBLE_FORFEIT). */
  result?: string;
  /** Body `acknowledge: [...]`. */
  acknowledge?: string[];
  /** Query `?ack=A,B`. */
  ack?: string[];
  /** Further body members. */
  body?: Record<string, unknown>;
}

/** `PATCH …/rounds/{n} { action: "forceComplete" }` — complete a stuck round; not asserted. */
export function forceComplete(
  driver: TournamentDriver,
  tid: string,
  roundNumber: number,
  opts: ForceCompleteOptions = {},
): Promise<RawResponse> {
  return driver.rawRequest(
    "PATCH",
    `/api/tournaments/${tid}/rounds/${roundNumber}${roundQuery({ ack: opts.ack })}`,
    {
      action: "forceComplete",
      ...(opts.result !== undefined ? { result: opts.result } : {}),
      ...(opts.acknowledge ? { acknowledge: opts.acknowledge } : {}),
      ...opts.body,
    },
  );
}

/** `body` with `codes` added to its `acknowledge` list (the body spelling of an acceptance). */
export function withAck<T extends Record<string, unknown>>(
  body: T,
  ...codes: string[]
): T & { acknowledge: string[] } {
  const before = Array.isArray(body.acknowledge) ? (body.acknowledge as string[]) : [];
  return { ...body, acknowledge: [...before, ...codes] };
}

// ─── Assertions ───────────────────────────────────────────────────────────

/** Extra checks of `expectBlock`, off by default. */
export interface ExpectBlockOptions {
  /** The legacy top-level `code` equals the block code and `error` is a string. */
  legacy?: boolean;
  /** An overridable block names itself as `ack` and has a non-empty consequence. */
  ack?: boolean;
  /** The whole payload is well-formed (`expectBlockPayload`). */
  payload?: boolean;
}

/**
 * A 409 explained block with this `code` and class (overridable or not);
 * returns the `block` member. The options add stricter checks.
 */
export function expectBlock(
  res: RawResponse,
  code: string,
  overridable: boolean,
  opts: ExpectBlockOptions = {},
): BlockPayload {
  expect(res.status, JSON.stringify(res.body)).toBe(409);
  const body = res.body as BlockedBody;
  if (opts.legacy) {
    expect(body.code).toBe(code);
    expect(typeof body.error).toBe("string");
  }
  const block = body.block;
  expect(block.code).toBe(code);
  expect(block.overridable).toBe(overridable);
  if (opts.ack && overridable) {
    expect(block.ack).toBe(code);
    expect(block.consequence ?? "").not.toBe("");
  }
  if (opts.payload) expectBlockPayload(block, code, overridable);
  return block;
}

/** The block payload carries translated, fully interpolated text and well-formed workarounds. */
export function expectBlockPayload(block: BlockPayload, code: string, overridable: boolean): void {
  expect(block.code).toBe(code);
  expect(block.overridable).toBe(overridable);
  expect(block.ack).toBe(overridable ? code : null);
  expect(typeof block.reason).toBe("string");
  expect(block.reason.length).toBeGreaterThan(0);
  expect(block.reason).not.toMatch(/[{}]/);
  if (overridable) {
    expect(typeof block.consequence).toBe("string");
    expect((block.consequence ?? "").length).toBeGreaterThan(0);
    expect(block.consequence).not.toMatch(/[{}]/);
  } else {
    expect(block.consequence).toBeNull();
  }
  expect(Array.isArray(block.workarounds)).toBe(true);
  for (const w of block.workarounds) {
    expect(["action", "link"]).toContain(w.kind);
    expect(w.label.length).toBeGreaterThan(0);
    expect(w.label).not.toMatch(/[{}]/);
  }
}

/**
 * The strictest form: a 409 with a non-empty legacy `error`, the legacy
 * `code`, and a fully well-formed `block`; returns the whole body.
 */
export function expectBlocked(res: RawResponse, code: string, overridable: boolean): BlockedBody {
  expect(res.status, JSON.stringify(res.body)).toBe(409);
  const body = res.body as BlockedBody;
  expect(typeof body.error).toBe("string");
  expect(body.error.length).toBeGreaterThan(0);
  expect(body.code).toBe(code);
  expect(body.block).toBeDefined();
  expectBlockPayload(body.block, code, overridable);
  return body;
}
