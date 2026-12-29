/**
 * ESLint rule `stage-scope/no-hand-written-slot-entrant`
 * (docs/plans/entropy-refactoring-round-2.md, Issue 5): slot → entrant id is
 * read through `slotEntrantId` / `slotEntrantIds` / `slotEntrantRef`
 * (./slot-entrant.ts) only, so the hand-written copies — which already
 * disagreed on a slot with both ids or with neither — cannot return.
 *
 * An "id read" is `x.playerId` / `x.teamId` (also `x["playerId"]`, optional
 * chains, `!` and `as`), or an identifier destructured from the `playerId` /
 * `teamId` key of one object pattern (`const { playerId, teamId } = x`, also
 * renamed or in a parameter). Two reads pair up when they name different ids
 * of the same object (`x` the same expression text, or the same pattern).
 *
 * Reported:
 *  - kind-directed: `cond ? <playerId read> : <teamId read>` (either order),
 *    and the computed form `x[cond ? "teamId" : "playerId"]`;
 *  - coalescing: `<playerId read> ?? <teamId read>` or with `||` (either
 *    order; a trailing `?? ""` sits outside and does not matter);
 *  - the writers' reference: `cond ? { teamId: <teamId read> } : { playerId:
 *    <playerId read> }` (either order, shorthand included) → `slotEntrantRef`.
 *
 * Not reported: two different objects (`a.teamId ?? b.playerId`), a property
 * built from one id (`{ teamId: x.playerId }`), objects built from a bare
 * entrant id (`kind === "team" ? { teamId: id } : { playerId: id }`).
 *
 * Wired in eslint.config.mjs for `src/**` (the definition in slot-entrant.ts and
 * tests excepted). A site that must read the ids differently takes
 * `// eslint-disable-next-line stage-scope/no-hand-written-slot-entrant -- <reason>`.
 * Behaviour: src/lib/stages/__tests__/slot-entrant-lint.test.ts.
 *
 * Plain JavaScript because eslint.config.mjs loads it without a TypeScript step.
 */

const IDS = new Set(["playerId", "teamId"]);

/** The expression under TS / optional-chain wrappers. */
function unwrap(node) {
  let n = node;
  while (n && (n.type === "TSNonNullExpression" || n.type === "ChainExpression" || n.type === "TSAsExpression")) {
    n = n.expression;
  }
  return n;
}

/** The static property name of a member expression (`x.a`, `x["a"]`), or null. */
function memberName(n) {
  if (!n.computed) return n.property.type === "Identifier" ? n.property.name : null;
  return n.property.type === "Literal" && typeof n.property.value === "string" ? n.property.value : null;
}

/** The variable `name` resolves to from `node`'s scope, or null. */
function findVariable(sourceCode, node, name) {
  for (let scope = sourceCode.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get(name);
    if (variable) return variable;
  }
  return null;
}

/**
 * The key and the object pattern an identifier was destructured from
 * (`{ playerId }`, `{ playerId: p }`, `{ playerId = null }`), or null.
 */
function destructured(sourceCode, ident) {
  const variable = findVariable(sourceCode, ident, ident.name);
  const def = variable?.defs?.[0];
  if (!def) return null;
  let n = def.name;
  if (n.parent?.type === "AssignmentPattern" && n.parent.left === n) n = n.parent;
  const property = n.parent;
  if (!property || property.type !== "Property" || property.value !== n || property.computed) return null;
  if (property.key.type !== "Identifier" || !IDS.has(property.key.name)) return null;
  if (property.parent?.type !== "ObjectPattern") return null;
  return { id: property.key.name, pattern: property.parent };
}

/** `{ id, owner }` when `node` reads `playerId` / `teamId`, else null. */
function idRead(sourceCode, node) {
  const n = unwrap(node);
  if (!n) return null;
  if (n.type === "MemberExpression") {
    const id = memberName(n);
    return id && IDS.has(id) ? { id, owner: sourceCode.getText(n.object) } : null;
  }
  if (n.type === "Identifier") {
    const d = destructured(sourceCode, n);
    return d ? { id: d.id, owner: d.pattern } : null;
  }
  return null;
}

/** True when the two expressions read `playerId` and `teamId` of the same object. */
function idPair(sourceCode, a, b) {
  const left = idRead(sourceCode, a);
  const right = idRead(sourceCode, b);
  return !!left && !!right && left.id !== right.id && left.owner === right.owner;
}

/** The read inside `{ <id>: <read> }` when its key and its read name the same id. */
function refObject(sourceCode, node) {
  const n = unwrap(node);
  if (!n || n.type !== "ObjectExpression" || n.properties.length !== 1) return null;
  const property = n.properties[0];
  if (property.type !== "Property" || property.computed || property.key.type !== "Identifier") return null;
  const read = idRead(sourceCode, property.value);
  return read && read.id === property.key.name ? read : null;
}

function isIdLiteral(node) {
  return node?.type === "Literal" && typeof node.value === "string" && IDS.has(node.value);
}

/** @type {import("eslint").Rule.RuleModule} */
export const noHandWrittenSlotEntrant = {
  meta: {
    type: "suggestion",
    messages: {
      kindDirected:
        "Read a slot's entrant id with slotEntrantId(slot, kind) from @/lib/stages/slot-entrant.",
      coalescing:
        "Read a slot's entrant id with slotEntrantId(slot) from @/lib/stages/slot-entrant.",
      ref: "Write a slot's entrant columns with slotEntrantRef(slot) from @/lib/stages/slot-entrant.",
    },
    schema: [],
  },
  create(context) {
    const sourceCode = context.sourceCode;
    return {
      ConditionalExpression(node) {
        if (idPair(sourceCode, node.consequent, node.alternate)) {
          context.report({ node, messageId: "kindDirected" });
          return;
        }
        const left = refObject(sourceCode, node.consequent);
        const right = refObject(sourceCode, node.alternate);
        if (left && right && left.id !== right.id && left.owner === right.owner) {
          context.report({ node, messageId: "ref" });
          return;
        }
        const parent = node.parent;
        if (
          parent?.type === "MemberExpression" &&
          parent.computed &&
          parent.property === node &&
          isIdLiteral(node.consequent) &&
          isIdLiteral(node.alternate) &&
          node.consequent.value !== node.alternate.value
        ) {
          context.report({ node: parent, messageId: "kindDirected" });
        }
      },
      LogicalExpression(node) {
        if ((node.operator === "??" || node.operator === "||") && idPair(sourceCode, node.left, node.right)) {
          context.report({ node, messageId: "coalescing" });
        }
      },
    };
  },
};

/** @type {import("eslint").ESLint.Plugin} */
export const slotEntrantPlugin = {
  rules: { "no-hand-written-slot-entrant": noHandWrittenSlotEntrant },
};
