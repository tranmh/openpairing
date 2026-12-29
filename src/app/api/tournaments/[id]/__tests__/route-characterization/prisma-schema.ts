/**
 * The Prisma data model as the in-memory world needs it (models, scalar
 * fields with their defaults, relations with their key fields, unique keys),
 * parsed from `prisma/schema.prisma`. The generated client's runtime data
 * model has no relation key fields, so the schema file is the source.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface ScalarField {
  name: string;
  type: string;
  list: boolean;
  optional: boolean;
  isId: boolean;
  isUnique: boolean;
  isEnum: boolean;
  /** Raw `@default(...)` argument, or null. */
  defaultRaw: string | null;
  updatedAt: boolean;
}

export interface RelationField {
  name: string;
  /** Target model name (PascalCase). */
  target: string;
  list: boolean;
  optional: boolean;
  relationName: string;
  /** Key fields on THIS model (the side that holds the foreign key), else []. */
  fields: string[];
  /** Referenced fields on the target model, else []. */
  references: string[];
  onDelete: string | null;
}

export interface ModelDef {
  name: string;
  scalars: Map<string, ScalarField>;
  relations: Map<string, RelationField>;
  /** Every unique key: `@id`, `@unique`, `@@id`, `@@unique` (field lists). */
  uniques: string[][];
  idFields: string[];
}

export interface DataModel {
  models: Map<string, ModelDef>;
  enums: Set<string>;
  /** Client delegate name (`round`) → model name (`Round`). */
  byDelegate: Map<string, string>;
}

const SCALAR_TYPES = new Set(["String", "Int", "BigInt", "Float", "Decimal", "Boolean", "DateTime", "Json", "Bytes"]);

function listArg(attr: string, key: string): string[] {
  const m = attr.match(new RegExp(`${key}:\\s*\\[([^\\]]*)\\]`));
  return m ? m[1].split(",").map((s) => s.trim()).filter(Boolean) : [];
}

/** The balanced `(...)` argument of `@name(` in `line`, or null. */
function attributeArg(line: string, name: string): string | null {
  const start = line.indexOf(`@${name}(`);
  if (start < 0) return null;
  let depth = 0;
  for (let i = start + name.length + 1; i < line.length; i++) {
    if (line[i] === "(") depth++;
    else if (line[i] === ")" && --depth === 0) return line.slice(start + name.length + 2, i);
  }
  return null;
}

function parse(text: string): DataModel {
  const enums = new Set<string>();
  for (const m of text.matchAll(/^enum\s+(\w+)\s*\{/gm)) enums.add(m[1]);
  const models = new Map<string, ModelDef>();
  for (const m of text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const def: ModelDef = { name: m[1], scalars: new Map(), relations: new Map(), uniques: [], idFields: [] };
    for (const rawLine of m[2].split("\n")) {
      const line = rawLine.replace(/\/\/.*$/, "").trim();
      if (!line) continue;
      if (line.startsWith("@@")) {
        const plain = line.match(/^@@(id|unique)\(\s*(?:fields:\s*)?\[([^\]]*)\]/);
        if (plain) {
          const keys = plain[2].split(",").map((s) => s.trim().replace(/\(.*\)$/, "")).filter(Boolean);
          def.uniques.push(keys);
          if (plain[1] === "id") def.idFields = keys;
        }
        continue;
      }
      const fm = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/);
      if (!fm) continue;
      const [, name, type, list, optional, rest] = fm;
      if (SCALAR_TYPES.has(type) || enums.has(type) || !text.match(new RegExp(`^model\\s+${type}\\s*\\{`, "m"))) {
        const isId = /@id\b/.test(rest);
        const isUnique = /@unique\b/.test(rest);
        def.scalars.set(name, {
          name,
          type,
          list: Boolean(list),
          optional: Boolean(optional),
          isId,
          isUnique,
          isEnum: enums.has(type),
          defaultRaw: attributeArg(rest, "default"),
          updatedAt: /@updatedAt\b/.test(rest),
        });
        if (isId) def.idFields = [name];
        if (isId || isUnique) def.uniques.push([name]);
      } else {
        const relAttr = attributeArg(rest, "relation") ?? "";
        const named = relAttr.match(/^\s*(?:name:\s*)?"([^"]+)"/);
        def.relations.set(name, {
          name,
          target: type,
          list: Boolean(list),
          optional: Boolean(optional),
          relationName: named ? named[1] : "",
          fields: listArg(relAttr, "fields"),
          references: listArg(relAttr, "references"),
          onDelete: relAttr.match(/onDelete:\s*(\w+)/)?.[1] ?? null,
        });
      }
    }
    models.set(def.name, def);
  }
  // Implicit relation names: Prisma pairs the two sides by sorted model names.
  for (const def of models.values()) {
    for (const rel of def.relations.values()) {
      if (!rel.relationName) rel.relationName = [def.name, rel.target].sort().join("To");
    }
  }
  const byDelegate = new Map<string, string>();
  for (const name of models.keys()) byDelegate.set(name[0].toLowerCase() + name.slice(1), name);
  return { models, enums, byDelegate };
}

let cached: DataModel | null = null;

export function dataModel(): DataModel {
  cached ??= parse(readFileSync(join(process.cwd(), "prisma", "schema.prisma"), "utf8"));
  return cached;
}

/** The other side of a relation field (same relation name, the other field). */
export function counterpart(model: ModelDef, rel: RelationField): RelationField {
  const target = dataModel().models.get(rel.target);
  if (!target) throw new Error(`unknown relation target ${rel.target}`);
  const candidates = [...target.relations.values()].filter(
    (r) => r.relationName === rel.relationName && r.target === model.name && !(target === model && r.name === rel.name),
  );
  if (candidates.length !== 1) {
    throw new Error(`relation ${model.name}.${rel.name}: ${candidates.length} counterparts`);
  }
  return candidates[0];
}
