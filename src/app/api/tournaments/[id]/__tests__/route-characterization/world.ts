/**
 * An in-memory database for route characterization tests
 * (docs/plans/entropy-refactoring-round-2.md, Issue 3, step 0).
 *
 * The step-0 tests drive the real route handlers against this world through
 * the statement recorder (`../helpers/tx-recorder.ts`): every Prisma call is
 * logged in order and answered from the tables below, so the answers follow
 * from the data and not from the order or the shape of the reads. A move that
 * merges three reads of one row into one (Issue 3 does that) still sees the
 * same rows.
 *
 * Covered Prisma surface (what the routes under test use):
 * - reads: findUnique(OrThrow) / findFirst(OrThrow) / findMany / count /
 *   aggregate / groupBy with `where` (equality, `equals` / `not` / `in` /
 *   `notIn` / `lt(e)` / `gt(e)` / `contains` / `startsWith` / `endsWith` /
 *   `has`, `AND` / `OR` / `NOT`, compound unique keys, relation filters
 *   `is` / `isNot` / `some` / `none` / `every`), `select` / `include`
 *   (nested, `_count`), `orderBy`, `take`, `skip`, `distinct`;
 * - writes: create / createMany / createManyAndReturn / update / updateMany /
 *   upsert / delete / deleteMany with `connect` / `disconnect` / nested
 *   `create` / `createMany` / `deleteMany`, the number operators, unique keys
 *   (P2002), a missing row (P2025) and `onDelete` Cascade / SetNull;
 * - raw SQL: the `SELECT … FROM "Table" WHERE … [FOR …]` statements of
 *   `src/lib/rounds/lock.ts` and `src/lib/stages/stage-status.ts`
 *   (`world.onSql` adds an answer for anything else);
 * - transactions: a rolled-back `$transaction` restores the tables.
 *
 * Ids made by a default (`cuid()`) are `<model>-new-<n>`; `now()` /
 * `@updatedAt` are a fixed clock that ticks one second per write.
 */
import { SYNC_COLUMNS_OMIT } from "@/lib/offline/sync-columns";
import { counterpart, dataModel, type ModelDef, type RelationField } from "./prisma-schema";

export type Row = Record<string, unknown>;

class PrismaLikeError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly meta?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "PrismaClientKnownRequestError";
  }
}

const READ_METHODS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
]);

const BASE_TIME = Date.UTC(2026, 0, 1, 9, 0, 0);

/** Prisma.DbNull / Prisma.JsonNull: written to a Json column, stored as NULL. */
function isPrismaNull(val: unknown): boolean {
  return Boolean(val) && typeof val === "object" && Object.keys(val as object).length === 0 && /^Prisma\.\w+Null$/.test(String(val));
}

function clone<T>(value: T): T {
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (Array.isArray(value)) return value.map(clone) as T;
  if (value && typeof value === "object") {
    const out: Row = {};
    for (const [k, v] of Object.entries(value as Row)) out[k] = clone(v);
    return out as T;
  }
  return value;
}

function cmp(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  const av = a instanceof Date ? a.getTime() : a;
  const bv = b instanceof Date ? b.getTime() : b;
  if (typeof av === "number" && typeof bv === "number") return av - bv;
  return String(av) < String(bv) ? -1 : String(av) > String(bv) ? 1 : 0;
}

function equal(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  if (a && b && typeof a === "object" && typeof b === "object") return JSON.stringify(a) === JSON.stringify(b);
  return (a ?? null) === (b ?? null);
}

const FILTER_KEYS = new Set([
  "equals",
  "not",
  "in",
  "notIn",
  "lt",
  "lte",
  "gt",
  "gte",
  "contains",
  "startsWith",
  "endsWith",
  "mode",
  "has",
  "hasSome",
  "hasEvery",
  "isEmpty",
]);

function isFilterObject(v: unknown): v is Row {
  return (
    Boolean(v) &&
    typeof v === "object" &&
    !(v instanceof Date) &&
    !Array.isArray(v) &&
    Object.keys(v as Row).length > 0 &&
    Object.keys(v as Row).every((k) => FILTER_KEYS.has(k))
  );
}

function matchScalar(value: unknown, filter: unknown): boolean {
  if (!isFilterObject(filter)) return equal(value, filter);
  const insensitive = filter.mode === "insensitive";
  const norm = (v: unknown) => (insensitive && typeof v === "string" ? v.toLowerCase() : v);
  for (const [op, arg] of Object.entries(filter)) {
    if (arg === undefined) continue;
    switch (op) {
      case "equals":
        if (!equal(norm(value), norm(arg))) return false;
        break;
      case "not":
        if (isFilterObject(arg) ? matchScalar(value, arg) : equal(norm(value), norm(arg))) return false;
        // SQL: `col <> x` is not true for NULL.
        if (!isFilterObject(arg) && arg !== null && (value === null || value === undefined)) return false;
        break;
      case "in":
        if (!(arg as unknown[]).some((x) => equal(norm(value), norm(x)))) return false;
        break;
      case "notIn":
        if (value === null || value === undefined) return false;
        if ((arg as unknown[]).some((x) => equal(norm(value), norm(x)))) return false;
        break;
      case "lt":
        if (value === null || value === undefined || cmp(value, arg) >= 0) return false;
        break;
      case "lte":
        if (value === null || value === undefined || cmp(value, arg) > 0) return false;
        break;
      case "gt":
        if (value === null || value === undefined || cmp(value, arg) <= 0) return false;
        break;
      case "gte":
        if (value === null || value === undefined || cmp(value, arg) < 0) return false;
        break;
      case "contains":
        if (typeof value !== "string" || !String(norm(value)).includes(String(norm(arg)))) return false;
        break;
      case "startsWith":
        if (typeof value !== "string" || !String(norm(value)).startsWith(String(norm(arg)))) return false;
        break;
      case "endsWith":
        if (typeof value !== "string" || !String(norm(value)).endsWith(String(norm(arg)))) return false;
        break;
      case "has":
        if (!Array.isArray(value) || !value.some((x) => equal(x, arg))) return false;
        break;
      case "hasSome":
        if (!Array.isArray(value) || !(arg as unknown[]).some((a) => value.some((x) => equal(x, a)))) return false;
        break;
      case "hasEvery":
        if (!Array.isArray(value) || !(arg as unknown[]).every((a) => value.some((x) => equal(x, a)))) return false;
        break;
      case "isEmpty":
        if (!Array.isArray(value) || (value.length === 0) !== arg) return false;
        break;
      case "mode":
        break;
    }
  }
  return true;
}

type SqlHandler = (values: unknown[], world: World) => unknown;

export class World {
  private tables = new Map<string, Row[]>();
  private seq = 0;
  private clock = 0;
  private snapshots: Map<string, Row[]>[] = [];
  private sqlHandlers: { pattern: RegExp; fn: SqlHandler }[] = [];
  private failures = new Map<string, (args: unknown) => unknown>();

  reset(): void {
    this.tables.clear();
    this.seq = 0;
    this.clock = 0;
    this.snapshots = [];
    this.sqlHandlers = [];
    this.failures.clear();
  }

  // ── model helpers ──

  model(nameOrDelegate: string): ModelDef {
    const dm = dataModel();
    const name = dm.models.has(nameOrDelegate) ? nameOrDelegate : dm.byDelegate.get(nameOrDelegate);
    const def = name ? dm.models.get(name) : undefined;
    if (!def) throw new Error(`world: unknown model ${nameOrDelegate}`);
    return def;
  }

  /** The live rows of a model (mutating them changes the world). */
  rows(model: string): Row[] {
    const name = this.model(model).name;
    let t = this.tables.get(name);
    if (!t) {
      t = [];
      this.tables.set(name, t);
    }
    return t;
  }

  /** One row by id (live), or undefined. */
  get(model: string, id: string): Row | undefined {
    return this.rows(model).find((r) => r.id === id);
  }

  private now(): Date {
    return new Date(BASE_TIME + this.clock++ * 1000);
  }

  private defaultValue(model: ModelDef, field: string): unknown {
    const f = model.scalars.get(field)!;
    const raw = f.defaultRaw;
    if (raw === null) {
      if (f.updatedAt) return this.now();
      if (f.list) return [];
      if (f.optional) return null;
      switch (f.type) {
        case "String":
          return "";
        case "Int":
        case "Float":
        case "Decimal":
        case "BigInt":
          return 0;
        case "Boolean":
          return false;
        case "DateTime":
          return this.now();
        case "Json":
          return null;
        default:
          return null;
      }
    }
    if (raw === "cuid()" || raw === "uuid()" || raw.startsWith("cuid(") || raw.startsWith("uuid(")) {
      return `${model.name[0].toLowerCase()}${model.name.slice(1)}-new-${++this.seq}`;
    }
    if (raw === "autoincrement()") return ++this.seq;
    if (raw === "now()") return this.now();
    if (raw.startsWith("dbgenerated(")) return null;
    if (raw === "true" || raw === "false") return raw === "true";
    if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
    if (raw.startsWith('"')) {
      const s = JSON.parse(raw) as string;
      if (f.type === "Json") {
        try {
          return JSON.parse(s);
        } catch {
          return s;
        }
      }
      return s;
    }
    if (raw.startsWith("[")) return JSON.parse(raw.replace(/(\w+)/g, (w) => (/^\d+$/.test(w) ? w : `"${w}"`)));
    return raw; // an enum value
  }

  /** A full row: defaults for every scalar the data does not name. */
  private complete(model: ModelDef, data: Row): Row {
    const row: Row = {};
    for (const name of model.scalars.keys()) {
      // Prisma.DbNull / JsonNull in a create: stored as NULL, as on an update.
      if (isPrismaNull(data[name])) row[name] = null;
      else row[name] = name in data && data[name] !== undefined ? clone(data[name]) : this.defaultValue(model, name);
    }
    return row;
  }

  private assertUnique(model: ModelDef, row: Row, except?: Row): void {
    for (const key of model.uniques) {
      if (key.some((k) => row[k] === null || row[k] === undefined)) continue;
      const clash = this.rows(model.name).find(
        (other) => other !== except && key.every((k) => equal(other[k], row[k])),
      );
      if (clash) {
        throw new PrismaLikeError("P2002", `Unique constraint failed on the fields: (${key.join(", ")})`, {
          target: key,
          modelName: model.name,
        });
      }
    }
  }

  /** Insert rows as they are in the database (defaults filled in). */
  seed(model: string, rows: Row[]): Row[] {
    const def = this.model(model);
    return rows.map((data) => {
      const row = this.complete(def, data);
      this.assertUnique(def, row);
      this.rows(def.name).push(row);
      return row;
    });
  }

  /**
   * Answer a raw SQL statement matching `pattern` with `fn(values)`. A handler
   * that returns `undefined` falls through to the next one / the default
   * answer (e.g. a hook that changes the world when a lock is taken, standing
   * in for a concurrent commit).
   */
  onSql(pattern: RegExp, fn: SqlHandler): this {
    this.sqlHandlers.unshift({ pattern, fn });
    return this;
  }

  /**
   * Make `<scope>.<model>.<method>` (or `<model>.<method>`) throw what `fn`
   * returns, e.g. a P2002 the world's unique keys do not model.
   */
  failOn(key: string, fn: (args: unknown) => unknown): this {
    this.failures.set(key, fn);
    return this;
  }

  // ── transactions ──

  begin(): void {
    const snap = new Map<string, Row[]>();
    for (const [k, rows] of this.tables) snap.set(k, rows.map((r) => clone(r)));
    this.snapshots.push(snap);
  }

  commit(): void {
    this.snapshots.pop();
  }

  rollback(): void {
    const snap = this.snapshots.pop();
    if (snap) this.tables = snap;
  }

  /**
   * A change another request committed while this one waited (a race): it is
   * applied to the live tables and to every open transaction's snapshot, so a
   * rollback of this request keeps it. `fn` gets a lookup `(model, id) => row`.
   */
  committedMeanwhile(fn: (get: (model: string, id: string) => Row | undefined) => void): void {
    fn((model, id) => this.get(model, id));
    for (const snap of this.snapshots) {
      const name = this.model.bind(this);
      fn((model, id) => snap.get(name(model).name)?.find((r) => r.id === id));
    }
  }

  // ── where / projection ──

  private related(model: ModelDef, row: Row, rel: RelationField): Row[] {
    const target = this.model(rel.target);
    if (rel.fields.length > 0) {
      return this.rows(target.name).filter((t) =>
        rel.fields.every((f, i) => row[f] !== null && row[f] !== undefined && equal(t[rel.references[i]], row[f])),
      );
    }
    const back = counterpart(model, rel);
    return this.rows(target.name).filter((t) =>
      back.fields.every((f, i) => t[f] !== null && t[f] !== undefined && equal(t[f], row[back.references[i]])),
    );
  }

  matches(model: ModelDef, row: Row, where: unknown): boolean {
    if (!where || typeof where !== "object") return true;
    for (const [key, cond] of Object.entries(where as Row)) {
      if (cond === undefined) continue;
      if (key === "AND") {
        const list = Array.isArray(cond) ? cond : [cond];
        if (!list.every((w) => this.matches(model, row, w))) return false;
        continue;
      }
      if (key === "OR") {
        if (!(cond as unknown[]).some((w) => this.matches(model, row, w))) return false;
        continue;
      }
      if (key === "NOT") {
        const list = Array.isArray(cond) ? cond : [cond];
        if (list.some((w) => this.matches(model, row, w))) return false;
        continue;
      }
      if (model.scalars.has(key)) {
        if (!matchScalar(row[key], cond)) return false;
        continue;
      }
      const rel = model.relations.get(key);
      if (rel) {
        const target = this.model(rel.target);
        const rows = this.related(model, row, rel);
        const c = cond as Row | null;
        if (rel.list) {
          if (c?.some !== undefined && !rows.some((r) => this.matches(target, r, c.some))) return false;
          if (c?.none !== undefined && rows.some((r) => this.matches(target, r, c.none))) return false;
          if (c?.every !== undefined && !rows.every((r) => this.matches(target, r, c.every))) return false;
        } else if (c === null) {
          if (rows.length > 0) return false;
        } else if ("is" in c || "isNot" in c) {
          if ("is" in c) {
            if (c.is === null ? rows.length > 0 : !rows.some((r) => this.matches(target, r, c.is))) return false;
          }
          if ("isNot" in c) {
            if (c.isNot === null ? rows.length === 0 : rows.some((r) => this.matches(target, r, c.isNot))) return false;
          }
        } else if (!rows.some((r) => this.matches(target, r, c))) {
          return false;
        }
        continue;
      }
      // A compound unique key: `tournamentId_roundNumber: { … }`.
      if (cond && typeof cond === "object" && key.includes("_")) {
        if (!this.matches(model, row, cond)) return false;
        continue;
      }
      throw new Error(`world: ${model.name} has no field ${key}`);
    }
    return true;
  }

  private order(model: ModelDef, rows: Row[], orderBy: unknown): Row[] {
    if (!orderBy) return rows;
    const specs = (Array.isArray(orderBy) ? orderBy : [orderBy]) as Row[];
    return [...rows].sort((a, b) => {
      for (const spec of specs) {
        for (const [field, dirRaw] of Object.entries(spec)) {
          if (dirRaw === undefined) continue;
          let av: unknown;
          let bv: unknown;
          let dir: unknown = dirRaw;
          const rel = model.relations.get(field);
          if (rel && dirRaw && typeof dirRaw === "object" && !("sort" in (dirRaw as Row))) {
            // orderBy a to-one relation's field: { player: { startingRank: "asc" } }
            const [[sub, subDir]] = Object.entries(dirRaw as Row);
            av = this.related(model, a, rel)[0]?.[sub];
            bv = this.related(model, b, rel)[0]?.[sub];
            dir = subDir;
          } else {
            av = a[field];
            bv = b[field];
          }
          let nulls: string | undefined;
          if (dir && typeof dir === "object") {
            nulls = (dir as Row).nulls as string | undefined;
            dir = (dir as Row).sort;
          }
          const aNull = av === null || av === undefined;
          const bNull = bv === null || bv === undefined;
          let c: number;
          if (aNull || bNull) {
            if (aNull && bNull) c = 0;
            else {
              // Postgres: NULLS LAST for ASC, NULLS FIRST for DESC unless given.
              const nullsLast = nulls ? nulls === "last" : dir !== "desc";
              c = aNull ? (nullsLast ? 1 : -1) : nullsLast ? -1 : 1;
              if (c !== 0) return c;
              continue;
            }
          } else {
            c = cmp(av, bv);
          }
          if (c !== 0) return dir === "desc" ? -c : c;
        }
      }
      return 0;
    });
  }

  private project(model: ModelDef, row: Row, args: Row | undefined): Row {
    const select = args?.select as Row | undefined;
    const include = args?.include as Row | undefined;
    const out: Row = {};
    if (!select) {
      // Prisma's omit: the client's global omit (`SYNC_COLUMNS_OMIT`, as in
      // src/lib/db.ts) unless the query sets `omit: { col: false }`, and the
      // query's own `omit: { col: true }`.
      const omit = (args?.omit ?? {}) as Row;
      const globalOmit = (SYNC_COLUMNS_OMIT as Record<string, Record<string, boolean>>)[
        model.name.charAt(0).toLowerCase() + model.name.slice(1)
      ] ?? {};
      for (const name of model.scalars.keys()) {
        if (omit[name] === true || (globalOmit[name] && omit[name] !== false)) continue;
        out[name] = clone(row[name]);
      }
    }
    const spec = select ?? include ?? {};
    for (const [key, val] of Object.entries(spec)) {
      if (val === undefined || val === false) continue;
      if (model.scalars.has(key)) {
        out[key] = clone(row[key]);
        continue;
      }
      if (key === "_count") {
        const sel = (val === true ? null : (val as Row).select) as Row | null;
        const counts: Row = {};
        for (const rel of model.relations.values()) {
          if (!rel.list) continue;
          const want = sel ? sel[rel.name] : true;
          if (!want) continue;
          const target = this.model(rel.target);
          const where = typeof want === "object" ? (want as Row).where : undefined;
          counts[rel.name] = this.related(model, row, rel).filter((r) => this.matches(target, r, where)).length;
        }
        out._count = counts;
        continue;
      }
      const rel = model.relations.get(key);
      if (!rel) throw new Error(`world: ${model.name} has no field ${key} to select`);
      const target = this.model(rel.target);
      const nested = val === true ? undefined : (val as Row);
      let rows = this.related(model, row, rel).filter((r) => this.matches(target, r, nested?.where));
      if (rel.list) {
        rows = this.order(target, rows, nested?.orderBy);
        if (typeof nested?.skip === "number") rows = rows.slice(nested.skip);
        if (typeof nested?.take === "number") rows = rows.slice(0, nested.take);
        out[key] = rows.map((r) => this.project(target, r, nested));
      } else {
        out[key] = rows[0] ? this.project(target, rows[0], nested) : null;
      }
    }
    return out;
  }

  private findAll(model: ModelDef, args: Row | undefined): Row[] {
    let rows = this.rows(model.name).filter((r) => this.matches(model, r, args?.where));
    rows = this.order(model, rows, args?.orderBy);
    if (args?.distinct) {
      const keys = (Array.isArray(args.distinct) ? args.distinct : [args.distinct]) as string[];
      const seen = new Set<string>();
      rows = rows.filter((r) => {
        const k = JSON.stringify(keys.map((key) => r[key]));
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    if (typeof args?.skip === "number") rows = rows.slice(args.skip);
    if (typeof args?.take === "number") rows = args.take >= 0 ? rows.slice(0, args.take) : rows.slice(args.take);
    return rows;
  }

  // ── writes ──

  private applyData(model: ModelDef, row: Row, data: Row, after: (() => void)[]): void {
    for (const [key, val] of Object.entries(data)) {
      if (val === undefined) continue;
      if (model.scalars.has(key)) {
        const field = model.scalars.get(key)!;
        if (val && typeof val === "object" && !(val instanceof Date) && !Array.isArray(val) && field.type !== "Json") {
          const op = val as Row;
          const cur = (row[key] as number) ?? 0;
          if ("set" in op) row[key] = clone(op.set);
          else if ("increment" in op) row[key] = cur + (op.increment as number);
          else if ("decrement" in op) row[key] = cur - (op.decrement as number);
          else if ("multiply" in op) row[key] = cur * (op.multiply as number);
          else if ("divide" in op) row[key] = cur / (op.divide as number);
          else if ("push" in op) row[key] = [...((row[key] as unknown[]) ?? []), ...[op.push].flat()];
          else throw new Error(`world: unsupported operator on ${model.name}.${key}: ${JSON.stringify(op)}`);
        } else if (isPrismaNull(val)) {
          // Prisma.DbNull / JsonNull written to a Json column: stored as NULL.
          row[key] = null;
        } else {
          row[key] = clone(val);
        }
        continue;
      }
      const rel = model.relations.get(key);
      if (!rel) throw new Error(`world: ${model.name} has no field ${key} to write`);
      const op = val as Row;
      const target = this.model(rel.target);
      if (!rel.list && rel.fields.length > 0) {
        if (op.connect) {
          const t = this.findAll(target, { where: op.connect })[0];
          if (!t) throw new PrismaLikeError("P2025", `No ${target.name} to connect`);
          rel.fields.forEach((f, i) => (row[f] = t[rel.references[i]]));
        }
        if (op.disconnect) rel.fields.forEach((f) => (row[f] = null));
        if (op.create) {
          const created = this.insert(target, op.create as Row);
          rel.fields.forEach((f, i) => (row[f] = created[rel.references[i]]));
        }
        continue;
      }
      // The parent row must exist before its children point at it.
      after.push(() => {
        const back = counterpart(model, rel);
        const link = (child: Row) => {
          const out = { ...child };
          back.fields.forEach((f, i) => (out[f] = row[back.references[i]]));
          return out;
        };
        if (op.deleteMany !== undefined) {
          const where = { AND: [op.deleteMany ?? {}, Object.fromEntries(back.fields.map((f, i) => [f, row[back.references[i]]]))] };
          this.removeWhere(target, where);
        }
        if (op.create) for (const c of [op.create].flat() as Row[]) this.insert(target, link(c));
        if (op.createMany) for (const c of ((op.createMany as Row).data as Row[])) this.insert(target, link(c));
        if (op.connect) {
          for (const w of [op.connect].flat() as Row[]) {
            const t = this.findAll(target, { where: w })[0];
            if (!t) throw new PrismaLikeError("P2025", `No ${target.name} to connect`);
            back.fields.forEach((f, i) => (t[f] = row[back.references[i]]));
          }
        }
        if (op.set !== undefined || op.update || op.upsert || op.updateMany || op.delete || op.disconnect) {
          throw new Error(`world: unsupported nested write on ${model.name}.${key}`);
        }
      });
    }
  }

  private insert(model: ModelDef, data: Row): Row {
    const after: (() => void)[] = [];
    const scalarData: Row = {};
    const relData: Row = {};
    for (const [k, v] of Object.entries(data)) (model.scalars.has(k) ? scalarData : relData)[k] = v;
    const row = this.complete(model, scalarData);
    this.applyData(model, row, relData, after);
    this.assertUnique(model, row);
    this.rows(model.name).push(row);
    for (const fn of after) fn();
    return row;
  }

  private updateRow(model: ModelDef, row: Row, data: Row): void {
    const after: (() => void)[] = [];
    const next = { ...row };
    this.applyData(model, next, data, after);
    for (const f of model.scalars.values()) if (f.updatedAt && !(f.name in data)) next[f.name] = this.now();
    this.assertUnique(model, next, row);
    Object.assign(row, next);
    for (const fn of after) fn();
  }

  /** Delete rows and apply `onDelete` of every relation pointing at them. */
  private removeWhere(model: ModelDef, where: unknown): number {
    const doomed = this.rows(model.name).filter((r) => this.matches(model, r, where));
    for (const row of doomed) this.removeRow(model, row);
    return doomed.length;
  }

  private removeRow(model: ModelDef, row: Row): void {
    const table = this.rows(model.name);
    const idx = table.indexOf(row);
    if (idx < 0) return;
    table.splice(idx, 1);
    for (const other of dataModel().models.values()) {
      for (const rel of other.relations.values()) {
        if (rel.target !== model.name || rel.fields.length === 0) continue;
        const children = this.rows(other.name).filter((c) =>
          rel.fields.every((f, i) => c[f] !== null && c[f] !== undefined && equal(c[f], row[rel.references[i]])),
        );
        for (const child of children) {
          if (rel.onDelete === "Cascade") this.removeRow(other, child);
          else if (rel.onDelete === "SetNull") rel.fields.forEach((f) => (child[f] = null));
          else if (rel.onDelete === "Restrict" || rel.onDelete === "NoAction" || !rel.optional) {
            throw new PrismaLikeError("P2003", `Foreign key constraint violated: ${other.name}.${rel.fields.join(",")}`);
          } else rel.fields.forEach((f) => (child[f] = null));
        }
      }
    }
  }

  // ── the Prisma client surface ──

  /** Answer `<scope>.<model>.<method>(args)` (the recorder's fallback). */
  handle(scope: string, delegate: string, method: string, args: unknown[]): unknown {
    const failure = this.failures.get(`${scope}.${delegate}.${method}`) ?? this.failures.get(`${delegate}.${method}`);
    if (failure) throw failure(args[0]);
    const model = this.model(delegate);
    const a = (args[0] ?? {}) as Row;
    switch (method) {
      case "findUnique":
      case "findFirst": {
        const row = this.findAll(model, { ...a, take: undefined })[0];
        return row ? this.project(model, row, a) : null;
      }
      case "findUniqueOrThrow":
      case "findFirstOrThrow": {
        const row = this.findAll(model, { ...a, take: undefined })[0];
        if (!row) throw new PrismaLikeError("P2025", `No ${model.name} found`);
        return this.project(model, row, a);
      }
      case "findMany":
        return this.findAll(model, a).map((r) => this.project(model, r, a));
      case "count": {
        const n = this.findAll(model, a).length;
        if (a.select && typeof a.select === "object") {
          return Object.fromEntries(Object.keys(a.select as Row).map((k) => [k, n]));
        }
        return n;
      }
      case "aggregate":
        return this.aggregate(model, this.findAll(model, a), a);
      case "groupBy": {
        const by = [a.by].flat() as string[];
        const groups = new Map<string, Row[]>();
        for (const r of this.findAll(model, { where: a.where })) {
          const k = JSON.stringify(by.map((f) => r[f]));
          groups.set(k, [...(groups.get(k) ?? []), r]);
        }
        const out = [...groups.values()].map((rows) => ({
          ...Object.fromEntries(by.map((f) => [f, clone(rows[0][f])])),
          ...this.aggregate(model, rows, a),
        }));
        return this.order(model, out, a.orderBy);
      }
      case "create": {
        const row = this.insert(model, (a.data ?? {}) as Row);
        return this.project(model, row, a);
      }
      case "createMany":
      case "createManyAndReturn": {
        const created: Row[] = [];
        for (const d of [a.data].flat() as Row[]) {
          try {
            created.push(this.insert(model, d));
          } catch (err) {
            if (!(a.skipDuplicates && (err as PrismaLikeError).code === "P2002")) throw err;
          }
        }
        return method === "createMany" ? { count: created.length } : created.map((r) => this.project(model, r, a));
      }
      case "update": {
        const row = this.findAll(model, { where: a.where })[0];
        if (!row) throw new PrismaLikeError("P2025", `No ${model.name} found to update`);
        this.updateRow(model, row, (a.data ?? {}) as Row);
        return this.project(model, row, a);
      }
      case "updateMany":
      case "updateManyAndReturn": {
        const rows = this.findAll(model, { where: a.where });
        for (const row of rows) this.updateRow(model, row, (a.data ?? {}) as Row);
        return method === "updateMany" ? { count: rows.length } : rows.map((r) => this.project(model, r, a));
      }
      case "upsert": {
        const row = this.findAll(model, { where: a.where })[0];
        if (row) {
          this.updateRow(model, row, (a.update ?? {}) as Row);
          return this.project(model, row, a);
        }
        return this.project(model, this.insert(model, (a.create ?? {}) as Row), a);
      }
      case "delete": {
        const row = this.findAll(model, { where: a.where })[0];
        if (!row) throw new PrismaLikeError("P2025", `No ${model.name} found to delete`);
        const projected = this.project(model, row, a);
        this.removeRow(model, row);
        return projected;
      }
      case "deleteMany":
        return { count: this.removeWhere(model, a.where) };
      default:
        throw new Error(`world: unsupported method ${delegate}.${method}`);
    }
  }

  private aggregate(model: ModelDef, rows: Row[], a: Row): Row {
    const out: Row = {};
    const fieldsOf = (spec: unknown) => Object.keys((spec ?? {}) as Row).filter((k) => (spec as Row)[k]);
    if (a._count !== undefined) {
      out._count =
        a._count === true
          ? rows.length
          : Object.fromEntries(
              fieldsOf(a._count).map((f) => [f, f === "_all" ? rows.length : rows.filter((r) => r[f] != null).length]),
            );
    }
    const nums = (f: string) => rows.map((r) => r[f]).filter((v) => v !== null && v !== undefined);
    if (a._max) out._max = Object.fromEntries(fieldsOf(a._max).map((f) => [f, nums(f).sort(cmp).at(-1) ?? null]));
    if (a._min) out._min = Object.fromEntries(fieldsOf(a._min).map((f) => [f, nums(f).sort(cmp)[0] ?? null]));
    if (a._sum) {
      out._sum = Object.fromEntries(
        fieldsOf(a._sum).map((f) => [f, nums(f).length ? (nums(f) as number[]).reduce((x, y) => x + y, 0) : null]),
      );
    }
    if (a._avg) {
      out._avg = Object.fromEntries(
        fieldsOf(a._avg).map((f) => {
          const n = nums(f) as number[];
          return [f, n.length ? n.reduce((x, y) => x + y, 0) / n.length : null];
        }),
      );
    }
    return out;
  }

  /** `true` for a model read method (not logged as a write). */
  static isRead(method: string): boolean {
    return READ_METHODS.has(method);
  }

  // ── raw SQL ──

  /**
   * The `SELECT "a", "b" FROM "Table" WHERE "x" = ? AND "y" = ANY(?) AND
   * "status" <> 'PENDING' [ORDER BY "c", "d"] [LIMIT n] [FOR …]` statements of
   * the lock helpers. Anything else needs `onSql`.
   */
  sql(text: string, values: unknown[]): unknown {
    for (const h of this.sqlHandlers) {
      if (!h.pattern.test(text)) continue;
      const answer = h.fn(values, this);
      if (answer !== undefined) return answer;
    }
    // src/lib/stages/stage-status.ts: the committed system and rule of a stage.
    if (/^SELECT "pairingSystem", COALESCE\(jsonb_typeof\("transitionRule"\)/.test(text)) {
      const stage = this.get("stage", values[0] as string);
      return stage
        ? [{ pairingSystem: stage.pairingSystem, hasRule: stage.transitionRule !== null && stage.transitionRule !== undefined }]
        : [];
    }
    const m = text.match(
      /^SELECT (.+?) FROM "(\w+)"(?: WHERE (.+?))?(?: ORDER BY (.+?))?(?: LIMIT (\d+))?(?: FOR (?:NO KEY )?(?:UPDATE|SHARE|KEY SHARE))?$/,
    );
    if (!m) throw new Error(`world: no answer for SQL: ${text}`);
    const [, cols, table, whereText, orderText, limit] = m;
    const model = this.model(table);
    let vi = 0;
    let rows = this.rows(model.name);
    if (whereText) {
      for (const clause of whereText.split(" AND ")) {
        const eq = clause.match(/^"(\w+)" = \?$/);
        const any = clause.match(/^"(\w+)" = ANY\(\?\)$/);
        const neq = clause.match(/^"(\w+)" <> '(\w+)'$/);
        if (eq) {
          const v = values[vi++];
          rows = rows.filter((r) => equal(r[eq[1]], v));
        } else if (any) {
          const v = values[vi++] as unknown[];
          rows = rows.filter((r) => v.some((x) => equal(r[any[1]], x)));
        } else if (neq) {
          rows = rows.filter((r) => r[neq[1]] !== neq[2]);
        } else {
          throw new Error(`world: unsupported SQL clause ${clause} in ${text}`);
        }
      }
    }
    if (orderText) {
      rows = this.order(
        model,
        rows,
        orderText.split(",").map((s) => ({ [s.trim().replace(/"/g, "").split(" ")[0]]: /desc/i.test(s) ? "desc" : "asc" })),
      );
    }
    if (limit) rows = rows.slice(0, Number(limit));
    const names = cols.split(",").map((c) => c.trim().replace(/"/g, ""));
    return rows.map((r) => Object.fromEntries(names.map((n) => [n, clone(r[n])])));
  }
}

export const world = new World();
