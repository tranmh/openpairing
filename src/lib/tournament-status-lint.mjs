/**
 * ESLint rule `tournament-status/completed-at-with-status` (final review of
 * docs/plans/entropy-refactoring-round-2.md, finding 3): a write of
 * `Tournament.status` writes the completion clock (`Tournament.completedAt`,
 * the clock of the tournament-completed mail) in the same data — a literal
 * `completedAt` property or a spread `completedAtFor(…)` call
 * (src/lib/tournament-status.ts). The rule of the clock: stamped on reaching
 * COMPLETED by a finish, cleared by every write that results in another
 * status, never stamped (and cleared) by an import or a restore.
 *
 * Checked: `<x>.tournament.update(…)` / `<x>.tournament.updateMany(…)` whose
 * `data` is an object literal (also under `as` / `satisfies`, in both
 * branches of a conditional, inside a spread conditional or `&&`, or a
 * `const` initialized with one). An object holding a `status` key passes
 * when it or an enclosing object of the same data holds `completedAt` or a
 * spread `completedAtFor(…)`.
 *
 * Not seen: data built elsewhere and passed by reference (a property, a
 * function result, a spread of another object). Such a writer builds its
 * literal with `completedAt` itself (e.g. the accepted overrides,
 * src/lib/pairing/round-generation/overrides.ts; the restore,
 * src/lib/backup-restore.ts). `create` is not checked: a new row has no clock.
 *
 * Wired in eslint.config.mjs for `src/**` (tests excepted). A writer that
 * must not write the clock disables the rule on its line with a reason.
 * Behaviour: src/lib/__tests__/tournament-status-lint.test.ts.
 *
 * Plain JavaScript because eslint.config.mjs loads it without a TypeScript step.
 */

const WRITE_METHODS = new Set(["update", "updateMany"]);
const CLOCK_HELPERS = new Set(["completedAtFor"]);

/** The expression under TS wrappers (`as`, `satisfies`, `!`). */
function unwrap(node) {
  let n = node;
  while (
    n &&
    (n.type === "TSAsExpression" || n.type === "TSSatisfiesExpression" || n.type === "TSNonNullExpression")
  ) {
    n = n.expression;
  }
  return n;
}

function keyName(property) {
  if (property.type !== "Property" || property.computed) return null;
  if (property.key.type === "Identifier") return property.key.name;
  if (property.key.type === "Literal" && typeof property.key.value === "string") return property.key.value;
  return null;
}

/** Whether an object literal itself carries the clock. */
function hasClock(object) {
  return object.properties.some((p) => {
    if (keyName(p) === "completedAt") return true;
    if (p.type !== "SpreadElement") return false;
    const arg = unwrap(p.argument);
    return arg?.type === "CallExpression" && arg.callee.type === "Identifier" && CLOCK_HELPERS.has(arg.callee.name);
  });
}

/** The variable `name` resolves to from `node`'s scope, or null. */
function findVariable(sourceCode, node, name) {
  for (let scope = sourceCode.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get(name);
    if (variable) return variable;
  }
  return null;
}

/** A `const x = { … }` initializer, or null. */
function constInit(sourceCode, ident) {
  const def = findVariable(sourceCode, ident, ident.name)?.defs?.[0];
  if (!def || def.type !== "Variable" || def.parent?.kind !== "const") return null;
  return def.node.init ?? null;
}

/**
 * Report every object literal of `node` (a data value) holding `status`
 * without the clock in it or in an enclosing object (`clocked`).
 */
function check(context, node, clocked) {
  const n = unwrap(node);
  if (!n) return;
  if (n.type === "ConditionalExpression") {
    check(context, n.consequent, clocked);
    check(context, n.alternate, clocked);
    return;
  }
  if (n.type === "LogicalExpression") {
    check(context, n.right, clocked);
    return;
  }
  if (n.type === "Identifier") {
    const init = constInit(context.sourceCode, n);
    if (init) check(context, init, clocked);
    return;
  }
  if (n.type !== "ObjectExpression") return;
  const here = clocked || hasClock(n);
  if (!here && n.properties.some((p) => keyName(p) === "status")) {
    context.report({ node: n, messageId: "missingCompletedAt" });
  }
  for (const p of n.properties) {
    if (p.type === "SpreadElement") check(context, p.argument, here);
  }
}

/** Whether a call is `<x>.tournament.update(…)` / `updateMany(…)`. */
function isTournamentWrite(callee) {
  const c = callee.type === "ChainExpression" ? callee.expression : callee;
  if (c.type !== "MemberExpression" || c.computed || c.property.type !== "Identifier") return false;
  if (!WRITE_METHODS.has(c.property.name)) return false;
  const model = c.object.type === "ChainExpression" ? c.object.expression : c.object;
  return (
    model.type === "MemberExpression" &&
    !model.computed &&
    model.property.type === "Identifier" &&
    model.property.name === "tournament"
  );
}

/** @type {import("eslint").Rule.RuleModule} */
export const completedAtWithStatus = {
  meta: {
    type: "problem",
    messages: {
      missingCompletedAt:
        "A write of Tournament.status writes completedAt in the same data: `completedAt: null` (any status but a finish) or `...completedAtFor(status)` from @/lib/tournament-status.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isTournamentWrite(node.callee)) return;
        const arg = unwrap(node.arguments[0]);
        if (arg?.type !== "ObjectExpression") return;
        const data = arg.properties.find((p) => keyName(p) === "data");
        if (data) {
          check(context, data.value, false);
          return;
        }
        // `{ where, data }` shorthand is a Property with key "data" (found
        // above); a spread argument is not seen.
      },
    };
  },
};

/** @type {import("eslint").ESLint.Plugin} */
export const tournamentStatusPlugin = {
  rules: { "completed-at-with-status": completedAtWithStatus },
};
