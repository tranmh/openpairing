/**
 * The acknowledgement contract (docs/plans/arbiter-flexibility.md, "Shared
 * mechanism"): a block is accepted by `acknowledge: [code]` in the body OR by
 * `?ack=CODE` in the query. Every route that parses acknowledgements must read
 * both — final review: the pairings / team-pairings PATCH, the player routes,
 * registrations and the move read the body only, so `?ack=` was silently
 * ignored there (as it was in regenerate, finding 8).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";

function routeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "__tests__") out.push(...routeFiles(full));
    } else if (entry.name.endsWith(".ts")) {
      // Every module under src/app/api: a route's handlers may live in files
      // beside route.ts (docs/plans/entropy-refactoring-round-2.md, Issue 3).
      out.push(full);
    }
  }
  return out;
}

describe("?ack= is read wherever acknowledgements are parsed", () => {
  it("ackSearchParams reads the query of a request, null without a parsable URL", () => {
    const params = ackSearchParams(new Request("http://localhost/api/x?ack=PLAYER_WITHDRAWN"));
    expect(parseAcknowledgements({ searchParams: params, body: {} })).toEqual(new Set(["PLAYER_WITHDRAWN"]));
    expect(ackSearchParams({ url: undefined } as unknown as Request)).toBeNull();
    expect(ackSearchParams({ url: "not a url" } as unknown as Request)).toBeNull();
  });

  it("every route call of parseAcknowledgements passes the query", () => {
    const root = path.join(process.cwd(), "src/app/api");
    const offenders: string[] = [];
    for (const file of routeFiles(root)) {
      const source = fs.readFileSync(file, "utf8");
      const calls = source.match(/parseAcknowledgements\(\{[^}]*\}/g) ?? [];
      for (const call of calls) {
        if (!/searchParams/.test(call)) offenders.push(`${path.relative(root, file)}: ${call}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
