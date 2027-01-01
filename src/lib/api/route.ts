// src/lib/api/route.ts
/**
 * Composable helpers for REST route handlers (docs/plans/maintainability-refactoring.md
 * Issue 2; conventions: src/app/api/CLAUDE.md).
 *
 *   type Params = { id: string };
 *
 *   export const PUT = route<Params>(
 *     "PUT /api/tournaments/[id]/categories",
 *     { ns: "common" },
 *     async (request, { id }) => {
 *       const { permission, session } = authed(await requireTournamentAccess(id));
 *       pass(await requireConfigPermission(permission));
 *       const body = await parseBody(request, categoryConfigPutSchema, { ns: "common", key: "validationFailed" });
 *       …
 *       return NextResponse.json(updated);
 *     },
 *   );
 *
 * Contract:
 * - Early exits (`authed`, `pass`, `readJson`, `validate`, `parseBody`,
 *   `parseRoundNumber`, `exit`, `blocked`) throw a `RouteExit`; `route()` returns its
 *   response. Anything else a handler throws is mapped by `route()`:
 *   `onError` (if it returns a response) → ZodError (400, details = issues) →
 *   ApiError (its status) → 500 through the admin-alerting `errorResponse`.
 * - Next's control-flow errors (`notFound()`, `redirect()`, `forbidden()`,
 *   `unauthorized()`, dynamic-rendering bailouts) are rethrown untouched,
 *   before `onError` or any mapping (`unstable_rethrow`): Next's app-route
 *   module turns them into the real response (empty-body 404, 307 + Location).
 *   They never alert and are never logged.
 * - Only 5xx responses alert. 4xx answers are built with `NextResponse.json`.
 * - Translations are resolved lazily, only when an error response is built.
 * - The helpers only ever call `request.json()` and `NextResponse.json()`, so
 *   route tests that mock `next/server` with just `NextResponse.json` and pass
 *   `{ json: () => … }` fake requests keep working.
 * - This module never imports the auth guards: routes keep calling
 *   `requireTournamentAccess()` & co. themselves (tests mock and grep them).
 *
 * Hazard: a `RouteExit` is an exception, and so is a Next control-flow error
 * (e.g. `resolvePublicTournament()` calls `notFound()`). An inner
 * `try { … } catch` around such a call swallows it unless the catch starts
 * with `rethrowControlFlow(err);` (or `if (isRouteExit(err)) throw err;` when
 * only helpers can throw there). Inside a `db.$transaction(async (tx) => …)`
 * callback, `exit()` rolls the transaction back (the throw propagates through
 * `$transaction`), while a `return NextResponse.json(…)` commits it. Use
 * `exit()` there deliberately for a guard re-checked under a lock (the round
 * lock re-checks answer their 4xx this way, so nothing written before the
 * guard survives), and never as a drop-in for a `return` whose writes must
 * commit. It is safe only when nothing between the `exit()` and the
 * `$transaction` call catches the exception.
 */
import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ZodError, type ZodType, type output } from "zod";
import { errorResponse } from "@/lib/api-error";
import {
  BLOCK_STATUS,
  blockBody,
  type BlockInstance,
  type MessageParams,
  type Translate,
} from "@/lib/blocks/response";

export { isRecordNotFound, isUniqueViolation } from "@/lib/db-errors";

/** Namespaces that carry `internalServerError` and `validationFailed`. */
export type RouteNamespace = "common" | "apiError";

/** Namespaces route error messages are looked up in. Extend when a route needs another. */
export type MessageNamespace =
  | RouteNamespace
  | "tournamentApi"
  | "stagesApi"
  | "auth"
  | "email"
  | "reports"
  | "admin"
  | "checkIn"
  | "kiosk"
  | "pairing"
  | "blocks"
  | "leagueApi"
  | "tournament.trfImport";

/**
 * A translated message: `t(ns)(key)`. Write it as an object literal at the
 * call site (`{ ns: "tournamentApi", key: "invalidRoundNumber" }`) so the
 * i18n key-existence test can check the key
 * (src/i18n/__tests__/namespaced-key-existence.test.ts).
 */
export interface Msg {
  ns: MessageNamespace;
  key: string;
}

/** A validation-failure message. `details: false` omits the Zod issues (routes that never exposed them). */
export interface ValidationMsg extends Msg {
  details?: false;
}

export interface RouteOptions {
  /** Namespace of the generic `internalServerError` (500) and default `validationFailed` (400) messages. */
  ns: RouteNamespace;
  /**
   * Message for a ZodError that reaches `route()` (a stray `schema.parse()`).
   * Defaults to `{ ns: opts.ns, key: "validationFailed" }`.
   */
  validation?: ValidationMsg;
  /**
   * Route-local mapping for errors the defaults do not know (domain error
   * classes, Prisma codes). Runs first, before the ZodError/ApiError
   * defaults; return a response to use it, or `undefined` to fall through.
   * Must not build a 5xx itself — fall through, or call `errorResponse`.
   */
  onError?: (err: unknown) => Response | undefined | Promise<Response | undefined>;
}

/** Default message of `readJson()` / `parseBody()` for a malformed body (the most-used existing key). */
export const INVALID_JSON: Msg = { ns: "apiError", key: "invalidJson" };

/** Default message of `parseRoundNumber()`, as in every inline check it replaces. */
export const INVALID_ROUND_NUMBER: Msg = { ns: "tournamentApi", key: "invalidRoundNumber" };

type ErrorBody = { error: string; details?: unknown; code?: string };

/**
 * Early exit from a route handler. Carries either a ready response or an
 * error descriptor that `route()` renders (translating lazily).
 */
export class RouteExit extends Error {
  constructor(
    readonly response?: Response,
    readonly descriptor?: { status: number; msg: Msg; details?: unknown },
  ) {
    super("RouteExit");
    this.name = "RouteExit";
  }

  async toResponse(): Promise<Response> {
    if (this.response) return this.response;
    const { status, msg, details } = this.descriptor!;
    const body: ErrorBody = { error: await translate(msg) };
    if (details !== undefined) body.details = details;
    return NextResponse.json(body, { status });
  }
}

export function isRouteExit(err: unknown): err is RouteExit {
  return err instanceof RouteExit;
}

/**
 * First line of an inner `catch` that may see a `RouteExit` or a Next
 * control-flow error (`notFound()`, `redirect()`, …): rethrows both, returns
 * for anything else.
 */
export function rethrowControlFlow(err: unknown): void {
  if (isRouteExit(err)) throw err;
  unstable_rethrow(err);
}

/**
 * Translator for `blockBody` (src/lib/blocks/response.ts): one
 * `getTranslations(ns)` per namespace the block names, resolved lazily.
 */
export async function blockTranslator(): Promise<Translate> {
  const cache = new Map<string, (key: string, params?: MessageParams) => string>();
  const namespaces = new Set<string>(["blocks", "tournamentApi", "stagesApi", "pairing", "apiError", "common", "leagueApi"]);
  for (const ns of namespaces) {
    cache.set(ns, (await getTranslations(ns)) as unknown as (key: string, params?: MessageParams) => string);
  }
  return (ns, key, params) => {
    const t = cache.get(ns);
    if (!t) throw new Error(`blockTranslator: namespace ${ns} is not loaded`);
    return t(key, params);
  };
}

/**
 * The 409 answer of an explained block (docs/plans/arbiter-flexibility.md):
 * `{ error, code, block: { code, reason, consequence, overridable, ack,
 * workarounds } }`, `error` / `code` as the refusal answered before.
 */
export async function blockResponse(instance: BlockInstance, tournamentId: string): Promise<Response> {
  return NextResponse.json(blockBody(instance, await blockTranslator(), tournamentId), {
    status: BLOCK_STATUS,
  });
}

/**
 * Leave the handler with the 409 of an explained block (see `blockResponse`).
 * Like `exit()`, it throws: inside a `$transaction` callback it rolls the
 * transaction back.
 */
export function blocked(instance: BlockInstance, tournamentId: string): never {
  throw new BlockExit(instance, tournamentId);
}

class BlockExit extends RouteExit {
  constructor(
    readonly block: BlockInstance,
    readonly tournamentId: string,
  ) {
    super();
  }

  override async toResponse(): Promise<Response> {
    return blockResponse(this.block, this.tournamentId);
  }
}

/** Leave the handler with `response` (any status; a 5xx built here does not alert — use errorResponse). */
export function exit(response: Response): never {
  throw new RouteExit(response);
}

function fail(status: number, msg: Msg, details?: unknown): never {
  throw new RouteExit(undefined, { status, msg, details });
}

async function translate({ ns, key }: Msg): Promise<string> {
  const t = await getTranslations(ns);
  return t(key);
}

/**
 * Unwrap a `require*` guard result from `@/lib/auth-helpers`: exits with the
 * guard's error response, otherwise returns the narrowed success value.
 * Only for guards shaped `{ error: NextResponse } | { …success }`.
 */
export function authed<T extends object>(result: T): Exclude<T, { error: Response }> {
  if ("error" in result && result.error) exit(result.error as Response);
  return result as Exclude<T, { error: Response }>;
}

/**
 * Second-step guards that return `NextResponse | null` (requireConfigPermission,
 * requireOwnerPermission, assertEventAttachable): exits with the response
 * when one is given.
 */
export function pass(response: Response | null | undefined): void {
  if (response) exit(response);
}

/** `await request.json()`; a malformed (or unreadable) body exits with 400 `invalid`. */
export async function readJson(
  request: Pick<Request, "json">,
  invalid: Msg = INVALID_JSON,
): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    fail(400, invalid);
  }
}

/** `await request.formData()`; a body that is no form exits with 400. */
export async function readForm(request: Pick<Request, "formData">): Promise<FormData> {
  try {
    return await request.formData();
  } catch {
    fail(400, { ns: "tournamentApi", key: "uploadInvalidFormData" });
  }
}

/** `schema.safeParse(data)`; failure exits with 400 `{ error: t(msg), details: issues }`. */
export function validate<S extends ZodType>(schema: S, data: unknown, msg: ValidationMsg): output<S> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) fail(400, msg, msg.details === false ? undefined : parsed.error.issues);
  return parsed.data;
}

/** `readJson` + `validate`. Call it where the route read its body before (lazily, after the guards). */
export async function parseBody<S extends ZodType>(
  request: Pick<Request, "json">,
  schema: S,
  msg: ValidationMsg,
  invalid: Msg = INVALID_JSON,
): Promise<output<S>> {
  return validate(schema, await readJson(request, invalid), msg);
}

/** Largest round number the `Round.roundNumber` column (Postgres int4) holds. */
export const MAX_ROUND_NUMBER = 2_147_483_647;

/**
 * A round number of the URL: decimal digits only, 1 … MAX_ROUND_NUMBER;
 * anything else exits with 400 `tournamentApi.invalidRoundNumber`. Strict on
 * purpose: `parseInt` read "1.5" or "2abc" as round 1 / 2 (a DELETE of
 * `/rounds/1.5` deleted round 1), and a number past int4 reached Prisma as a
 * validation error (a 500 that alerted the admin).
 */
export function parseRoundNumber(raw: string, msg: Msg = INVALID_ROUND_NUMBER): number {
  if (typeof raw !== "string" || !/^[0-9]+$/.test(raw)) fail(400, msg);
  const roundNumber = Number(raw);
  if (!Number.isSafeInteger(roundNumber) || roundNumber < 1 || roundNumber > MAX_ROUND_NUMBER) {
    fail(400, msg);
  }
  return roundNumber;
}

function isZodError(err: unknown): err is ZodError {
  return (
    err instanceof ZodError ||
    (err instanceof Error && err.name === "ZodError" && Array.isArray((err as ZodError).issues))
  );
}

/**
 * Structural ApiError check: tests mock `@/lib/api-error` with factories
 * that only provide `errorResponse`, and touching a missing `ApiError`
 * export on a vitest mock throws.
 */
function isApiError(err: unknown): err is { status: number; i18nKey: string; code?: string } {
  return (
    err instanceof Error &&
    err.name === "ApiError" &&
    typeof (err as { status?: unknown }).status === "number" &&
    typeof (err as { i18nKey?: unknown }).i18nKey === "string"
  );
}

async function mapError(label: string, opts: RouteOptions, err: unknown): Promise<Response> {
  // Next control-flow errors belong to Next (see the module comment).
  unstable_rethrow(err);
  if (isRouteExit(err)) return err.toResponse();

  if (opts.onError) {
    try {
      const mapped = await opts.onError(err);
      if (mapped) return mapped;
    } catch (mapperErr) {
      unstable_rethrow(mapperErr);
      if (isRouteExit(mapperErr)) return mapperErr.toResponse();
      console.error(`[${label}] onError threw`, mapperErr);
    }
  }

  if (isZodError(err)) {
    const msg = opts.validation ?? { ns: opts.ns, key: "validationFailed" };
    const body: ErrorBody = { error: await translate(msg) };
    if (msg.details !== false) body.details = err.issues;
    return NextResponse.json(body, { status: 400 });
  }

  if (isApiError(err)) {
    // Same shape as the hand-written catch sites: the i18n key lives in
    // `tournamentApi`, `code` is the machine-readable discriminator.
    const message = await translate({ ns: "tournamentApi", key: err.i18nKey });
    if (err.status >= 500) return errorResponse(err.status, message, { route: label, error: err });
    return NextResponse.json({ error: message, code: err.code }, { status: err.status });
  }

  console.error(`[${label}]`, err);
  return errorResponse(500, await translate({ ns: opts.ns, key: "internalServerError" }), {
    route: label,
    error: err,
  });
}

/**
 * Wrap a route handler: awaits `params`, runs `handler`, maps anything it
 * throws (see the module comment). `label` is a static
 * `"<METHOD> /api/<path with [segments]>"` string; it keys admin alerts.
 *
 * Type parameters: `P` = the dynamic segments (`{ id: string }`); `R` =
 * `NextRequest` when the handler needs `nextUrl`/`cookies`.
 */
export function route<P = Record<string, never>, R extends Request = Request>(
  label: string,
  opts: RouteOptions,
  handler: (request: R, params: P) => Promise<Response>,
): (request: R, ctx?: { params: Promise<P> }) => Promise<Response> {
  return async (request, ctx) => {
    try {
      const params = (ctx ? await ctx.params : {}) as P;
      return await handler(request, params);
    } catch (err) {
      return mapError(label, opts, err);
    }
  };
}
