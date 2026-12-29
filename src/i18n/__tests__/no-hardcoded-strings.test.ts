import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";

/**
 * Common English UI words that should not appear as hardcoded JSX text
 * in components that have been migrated to i18n.
 * These are words that are almost certainly UI labels, not variable names or CSS.
 */
const SUSPICIOUS_PATTERNS = [
  // Common button/action words
  />\s*Save Changes\s*</,
  />\s*Cancel\s*</,
  />\s*Delete\s*</,
  />\s*Loading\.\.\.\s*</,
  />\s*Saving\.\.\.\s*</,
  // Common headings
  />\s*Tournament\s*</,
  />\s*Tournaments\s*</,
  />\s*Players\s*</,
  />\s*Standings\s*</,
  />\s*Settings\s*</,
  // Common labels
  />\s*Email\s*</,
  />\s*Password\s*</,
  />\s*Sign in\s*</,
  />\s*Register\s*</,
];

/**
 * Check for common English toast messages that should be translated.
 * toast.error("English message") or toast.success("English message")
 */
const TOAST_PATTERNS = [
  /toast\.\w+\(\s*"Failed to/,
  /toast\.\w+\(\s*"Internal server/,
  /toast\.\w+\(\s*"Successfully/,
  /toast\.\w+\(\s*"Invalid/,
];

function findFiles(dir: string, pattern: RegExp): string[] {
  const results: string[] = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (
          entry.name === "node_modules" ||
          entry.name === ".next" ||
          entry.name === "__tests__" ||
          entry.name === "ui" // shadcn components don't need translation
        )
          continue;
        results.push(...findFiles(fullPath, pattern));
      } else if (pattern.test(entry.name)) {
        results.push(fullPath);
      }
    }
  } catch {
    // ignore
  }
  return results;
}

describe("no hardcoded English strings in migrated components", () => {
  const srcDir = path.resolve(__dirname, "../../");
  const componentDirs = [
    path.join(srcDir, "components/tournament"),
    path.join(srcDir, "components/pairing"),
    path.join(srcDir, "components/public"),
    path.join(srcDir, "components/reports"),
    path.join(srcDir, "components/rating-list"),
  ];

  const componentFiles: string[] = [];
  for (const dir of componentDirs) {
    componentFiles.push(...findFiles(dir, /\.tsx$/));
  }

  it("has migrated component files to check", () => {
    expect(componentFiles.length).toBeGreaterThan(20);
  });

  it("no hardcoded English button/heading text in migrated components", () => {
    const violations: string[] = [];

    for (const file of componentFiles) {
      const content = fs.readFileSync(file, "utf-8");
      // Only check files that have been migrated (contain useTranslations)
      if (!content.includes("useTranslations")) continue;

      const relPath = path.relative(srcDir, file);

      for (const pattern of SUSPICIOUS_PATTERNS) {
        if (pattern.test(content)) {
          const match = content.match(pattern);
          violations.push(`${relPath}: found "${match?.[0]?.trim()}"`);
        }
      }
    }

    if (violations.length > 0) {
      throw new Error(
        `Hardcoded English strings found in migrated components:\n  ${violations.join("\n  ")}`
      );
    }
  });

  it("no hardcoded English toast messages in migrated components", () => {
    const violations: string[] = [];

    for (const file of componentFiles) {
      const content = fs.readFileSync(file, "utf-8");
      if (!content.includes("useTranslations")) continue;

      const relPath = path.relative(srcDir, file);

      for (const pattern of TOAST_PATTERNS) {
        if (pattern.test(content)) {
          const match = content.match(pattern);
          violations.push(`${relPath}: found "${match?.[0]?.trim()}"`);
        }
      }
    }

    if (violations.length > 0) {
      throw new Error(
        `Hardcoded English toast messages in migrated components:\n  ${violations.join("\n  ")}`
      );
    }
  });
});

describe("no hardcoded English strings in migrated pages", () => {
  const appDir = path.resolve(__dirname, "../../app");
  const pageFiles = findFiles(appDir, /page\.tsx$/);

  it("has migrated page files to check", () => {
    expect(pageFiles.length).toBeGreaterThan(10);
  });

  it("no hardcoded English headings in migrated pages", () => {
    const violations: string[] = [];
    const headingPattern = /<h[1-6][^>]*>\s*([A-Z][a-z][\w\s&]+)\s*<\/h[1-6]>/g;

    for (const file of pageFiles) {
      const content = fs.readFileSync(file, "utf-8");
      // Only check files that have been migrated
      if (
        !content.includes("getTranslations") &&
        !content.includes("useTranslations")
      )
        continue;

      const relPath = path.relative(appDir, file);
      let match;
      while ((match = headingPattern.exec(content)) !== null) {
        const text = match[1].trim();
        // Skip dynamic content (contains { which means JSX expression)
        if (text.includes("{")) continue;
        violations.push(`${relPath}: <h> contains "${text}"`);
      }
    }

    if (violations.length > 0) {
      throw new Error(
        `Hardcoded English headings in migrated pages:\n  ${violations.join("\n  ")}`
      );
    }
  });
});
