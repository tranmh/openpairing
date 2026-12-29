/**
 * The route files of `src/app` as URL templates (finding 88): every
 * `page.tsx` / `route.ts(x)`, names only (no source read). No `@/` import, so
 * the binary's e2e spec can use it too.
 */
import fs from "node:fs";
import path from "node:path";

export const APP_DIR = path.resolve(__dirname, "../../../../app");

export function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name.startsWith("_") || e.name.startsWith("@") ? [] : walk(full);
    return /^(page\.tsx|route\.tsx?)$/.test(e.name) ? [full] : [];
  });
}

/** `(dashboard)` dropped, `[id]` → `{id}`, `[...x]` / `[[...x]]` → `{...x}`. */
export function templateOf(file: string, appDir = APP_DIR): string {
  const segs = path
    .relative(appDir, path.dirname(file))
    .split(path.sep)
    .filter((s) => s && !/^\(.*\)$/.test(s))
    .map((s) => s.replace(/^\[\[?(\.\.\.)?([^\]]+)\]?\]$/, (_m, dots: string | undefined, name: string) => `{${dots ?? ""}${name}}`));
  return `/${segs.join("/")}`;
}

export interface AppFile {
  path: string;
  kind: "api" | "page" | "other";
}

/** Every route file as `{ path, kind }` (`api` = a `route.ts` under `/api`). */
export function appFiles(appDir = APP_DIR): AppFile[] {
  return walk(appDir).map((file) => {
    const p = templateOf(file, appDir);
    return { path: p, kind: file.endsWith("page.tsx") ? "page" : file.endsWith("route.ts") && p.startsWith("/api/") ? "api" : "other" };
  });
}
