/**
 * The seams of the offline profile in the hosted code base
 * (docs/plans/offline-single-binary.md, isolation rule 2): the files outside
 * the offline folders that import `@/lib/offline/…` / `@/components/offline/…`.
 *
 * Enforced by the ESLint rule `offline/seams` (src/lib/offline/seams-lint.mjs,
 * wired in eslint.config.mjs from seams.json): an unlisted importer fails
 * lint, so does a listed file that stopped importing. Checked here through
 * the ESLint API on snippets linted under each file name — no file's source
 * is read — plus the pinned list itself.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";
import manifest from "../seams.json";
import { isInOfflineFolder } from "../seams-lint.mjs";

const ROOT = process.cwd();
const IMPORT = 'import { isOfflineProfile } from "@/lib/offline/profile";\nexport const x = isOfflineProfile();\n';

let eslint: ESLint;
beforeAll(() => {
  eslint = new ESLint({ cwd: ROOT });
});

async function seamMessages(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
  return result.messages.filter((m) => m.ruleId === "offline/seams").map((m) => m.message);
}

describe("offline seams", () => {
  it("pins the list of seams (a new one is added here, in seams.json and in the plan's isolation rule 2)", () => {
    expect(Object.keys(manifest.seams).sort()).toEqual(
      [
        "src/app/(dashboard)/league/layout.tsx",
        "src/app/(dashboard)/admin/system/page.tsx",
        "src/app/(dashboard)/tournaments/page.tsx",
        "src/app/(dashboard)/tournaments/[id]/layout.tsx",
        "src/app/(dashboard)/tournaments/[id]/pairings/page.tsx",
        "src/app/api/admin/users/[id]/reset-password/route.ts",
        "src/app/api/auth/email-link/verify/route.ts",
        "src/app/api/public/profile/claim/route.ts",
        "src/app/download/file/[name]/route.ts",
        "src/app/download/page.tsx",
        "src/app/layout.tsx",
        "src/app/public/clubs/page.tsx",
        "src/components/league/public/online-only.tsx",
        "src/components/nav/navbar.tsx",
        "src/instrumentation.ts",
        "src/lib/access-slips/link-base.ts",
        "src/lib/auth-helpers.ts",
        "src/lib/auth.ts",
        "src/lib/bootstrap-admin.ts",
        "src/lib/cookie-policy.ts",
        "src/lib/db.ts",
        "src/lib/email.ts",
        "src/lib/env-validation.ts",
        "src/lib/push/config.ts",
        "src/lib/push/next-round.ts",
        "src/lib/rating-lists/bulk-insert.ts",
        "src/lib/storage/index.ts",
        "src/lib/url/server-base-url.ts",
        "src/proxy.ts",
      ].sort(),
    );
  });

  it("names existing files outside the offline folders, each with a reason", () => {
    for (const [file, why] of Object.entries(manifest.seams)) {
      expect(existsSync(path.join(ROOT, file)), file).toBe(true);
      expect(isInOfflineFolder(file), file).toBe(false);
      expect(why.length, file).toBeGreaterThan(30);
    }
  });

  it.each([
    ["a static import", IMPORT],
    ["a component import", 'import { OfflineBadge } from "@/components/offline/offline-badge";\nexport const B = OfflineBadge;\n'],
    ["a dynamic import", 'export const load = () => import("@/lib/offline/startup");\n'],
    ["a re-export", 'export { isOfflineProfile } from "@/lib/offline/profile";\n'],
    ["a star re-export", 'export * from "@/lib/offline/features";\n'],
    ["a relative import", 'import { isOfflineProfile } from "./offline/profile";\nexport const x = isOfflineProfile();\n'],
    ["an offline app module", 'import { offlineFeatureRefusal } from "@/app/api/offline/_refusal";\nexport const r = offlineFeatureRefusal;\n'],
  ])("refuses %s in a file that is not a listed seam", async (_kind, code) => {
    const messages = await seamMessages("src/lib/some-new-module.ts", code);
    expect(messages).toEqual([expect.stringContaining("is not a listed seam")]);
  }, 60_000);

  it("allows the import in a listed seam", async () => {
    expect(await seamMessages("src/lib/env-validation.ts", IMPORT)).toEqual([]);
  }, 60_000);

  it("reports a listed seam that no longer imports the offline code", async () => {
    expect(await seamMessages("src/lib/env-validation.ts", "export const x = 1;\n")).toEqual([
      expect.stringContaining("no longer imports the offline profile"),
    ]);
  }, 60_000);

  it.each([
    "src/lib/offline/some-module.ts",
    "src/components/offline/some-panel.tsx",
    "src/app/api/offline/status/route.ts",
    "src/app/api/tournaments/[id]/offline/push/route.ts",
    "src/app/(dashboard)/offline/page.tsx",
    "src/lib/__tests__/anything.test.ts",
  ])("leaves %s alone (offline folder or test)", async (file) => {
    expect(await seamMessages(file, IMPORT)).toEqual([]);
  }, 60_000);

  it("ignores unrelated imports", async () => {
    expect(await seamMessages("src/lib/some-new-module.ts", 'import { db } from "@/lib/db";\nexport const x = db;\n')).toEqual([]);
  }, 60_000);
});
