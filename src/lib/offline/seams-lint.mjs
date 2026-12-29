/**
 * ESLint rule `offline/seams` (docs/plans/offline-single-binary.md, isolation
 * rule 2): outside the offline folders, only the files listed in
 * `src/lib/offline/seams.json` may import the offline profile's code —
 * `@/lib/offline/…`, `@/components/offline/…` or a module of an `offline/`
 * folder under `src/app/`, also through a relative
 * path, a dynamic `import()`, a re-export or `require()`. A listed file that
 * no longer imports any of it is reported too, so the list never goes stale.
 *
 * The offline folders (rule 1): `src/lib/offline/`, `src/components/offline/`
 * and every `offline/` folder under `src/app/` (pages, routes). Tests are
 * outside the rule (eslint.config.mjs).
 *
 * Options: `[{ seams: { "<repo-relative file>": "<reason>" } }]`.
 * Plain JavaScript because eslint.config.mjs loads it without a TypeScript step.
 * Behaviour: src/lib/offline/__tests__/seams.test.ts.
 */
import path from "node:path";

const OFFLINE_TARGETS = ["src/lib/offline", "src/components/offline"];
/** Offline folders under src/app whose path has no "offline" segment (Phase 3b: `/offline` is the service worker's fallback page). */
const OFFLINE_APP_DIRS = ["src/app/(dashboard)/sync"];

/** Repository-relative POSIX path of the linted file. */
function relativeFile(context) {
  const cwd = context.cwd ?? process.cwd();
  return path.relative(cwd, context.filename).split(path.sep).join("/");
}

/** Whether a repository-relative file lives in an offline folder. */
export function isInOfflineFolder(file) {
  if ([...OFFLINE_TARGETS, ...OFFLINE_APP_DIRS].some((dir) => file === dir || file.startsWith(`${dir}/`))) return true;
  return file.startsWith("src/app/") && file.split("/").includes("offline");
}

/** The repository-relative target of an import source, or null for a package. */
function targetOf(source, file) {
  if (source.startsWith("@/")) return `src/${source.slice(2)}`;
  if (source.startsWith("./") || source.startsWith("../")) {
    return path.posix.normalize(path.posix.join(path.posix.dirname(file), source));
  }
  return null;
}

function isOfflineTarget(target) {
  if (target === null) return false;
  if (OFFLINE_TARGETS.some((dir) => target === dir || target.startsWith(`${dir}/`))) return true;
  // The offline folders under src/app (their modules, e.g. api/offline/_refusal.ts).
  return target.startsWith("src/app/") && target.split("/").includes("offline");
}

const rule = {
  meta: {
    type: "problem",
    docs: { description: "Only the seams listed in src/lib/offline/seams.json import the offline profile's code." },
    schema: [
      {
        type: "object",
        properties: { seams: { type: "object", additionalProperties: { type: "string" } } },
        additionalProperties: false,
      },
    ],
    messages: {
      unlisted:
        "{{file}} imports the offline profile ({{source}}) but is not a listed seam. Offline code lives in the offline folders; a new seam is one call, added with its reason to src/lib/offline/seams.json and to isolation rule 2 of docs/plans/offline-single-binary.md.",
      stale:
        "{{file}} is listed in src/lib/offline/seams.json but no longer imports the offline profile: remove it from the list (and from isolation rule 2 of the plan).",
    },
  },
  create(context) {
    const file = relativeFile(context);
    if (isInOfflineFolder(file)) return {};
    const seams = context.options[0]?.seams ?? {};
    const listed = Object.prototype.hasOwnProperty.call(seams, file);
    let imports = 0;

    function check(node, sourceNode) {
      if (!sourceNode || sourceNode.type !== "Literal" || typeof sourceNode.value !== "string") return;
      if (!isOfflineTarget(targetOf(sourceNode.value, file))) return;
      imports++;
      if (!listed) context.report({ node, messageId: "unlisted", data: { file, source: sourceNode.value } });
    }

    return {
      ImportDeclaration: (node) => check(node, node.source),
      ExportNamedDeclaration: (node) => check(node, node.source),
      ExportAllDeclaration: (node) => check(node, node.source),
      ImportExpression: (node) => check(node, node.source),
      CallExpression: (node) => {
        if (node.callee.type === "Identifier" && node.callee.name === "require") check(node, node.arguments[0]);
      },
      "Program:exit": (node) => {
        if (listed && imports === 0) context.report({ node, messageId: "stale", data: { file } });
      },
    };
  },
};

export const offlineSeamsPlugin = { rules: { seams: rule } };
