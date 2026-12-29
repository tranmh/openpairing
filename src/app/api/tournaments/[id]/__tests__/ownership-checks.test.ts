import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { handlerSource } from "@/test/route-source";

/**
 * GET handlers split into two tiers since the arbiter read-only feature:
 *  - read-enabled routes guard GET with requireTournamentReadAccess, so a
 *    foreign ARBITER may view them;
 *  - secret-bearing routes (backup export contains tokens) keep the strict
 *    requireTournamentAccess gate even on GET.
 */
const readEnabled = [
  { name: "checklist", path: join(__dirname, "..", "checklist", "route.ts") },
  { name: "forbidden-pairs", path: join(__dirname, "..", "forbidden-pairs", "route.ts") },
  { name: "export/trf", path: join(__dirname, "..", "export", "trf", "route.ts") },
  { name: "export/dwz", path: join(__dirname, "..", "export", "dwz", "route.ts") },
  { name: "export/swt", path: join(__dirname, "..", "export", "swt", "route.ts") },
  { name: "export/excel", path: join(__dirname, "..", "export", "excel", "route.ts") },
];

const strictGet = [
  { name: "export/backup", path: join(__dirname, "..", "export", "backup", "route.ts") },
];

function getHandlerSource(path: string, name: string): string {
  // Slices up to the next exported handler so assertions only see GET.
  const getSource = handlerSource(readFileSync(path, "utf-8"), "GET");
  expect(getSource, `GET handler not found in ${name}`).not.toBeNull();
  return getSource!;
}

describe("GET endpoint ownership checks", () => {
  for (const { name, path } of readEnabled) {
    it(`${name} uses requireTournamentReadAccess in GET handler`, () => {
      const getSource = getHandlerSource(path, name);
      expect(getSource).toContain("requireTournamentReadAccess(");
    });
  }

  for (const { name, path } of strictGet) {
    it(`${name} keeps the strict requireTournamentAccess gate on GET (contains secrets)`, () => {
      const getSource = getHandlerSource(path, name);
      expect(getSource).toContain("requireTournamentAccess(");
      expect(getSource).not.toContain("requireTournamentReadAccess(");
    });
  }
});
