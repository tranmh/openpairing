/// <reference types="vitest/globals" />
import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useTranslations } from "next-intl";
import { bundleTranslator } from "@/test/bundle-translator";
import en from "../../../messages/en.json";
import de from "../../../messages/de.json";
import {
  KnockoutConfigFields,
  RoundRobinConfigFields,
  SwissConfigFields,
} from "../tournament/stage-config-fields";
import { RegistrationTable } from "../tournament/registration-table";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

/**
 * F-B3 (altbach-day follow-up): every select trigger has an accessible name.
 *
 * A Base UI select trigger is a `<button role="combobox">`. The forms put a
 * plain `<label className="bg-label">` above it, which names nothing, so axe
 * reported the trigger as an unnamed button (settings, wizard, stage builder,
 * collaborators). A trigger now carries `aria-label` (the visible label's text),
 * `aria-labelledby`, an `id` a `<Label htmlFor>` points at, or a `title`.
 *
 * The browser half — axe over the pages — is
 * e2e/tests/ui/arbiter-flexibility/control-names.spec.ts.
 */

const SRC = join(__dirname, "../..");
const ROOTS = [join(SRC, "components"), join(SRC, "app")];

/**
 * Triggers named by their visible value only. axe accepts them (the walk of
 * e2e/tests/ui/altbach-day audits the pairing views), and naming them changes
 * the pairing views' DOM pins: kept as they are. Listed by their exact
 * attributes with their number, anywhere under components/pairing/ — the
 * pairing views are split into more files (docs/plans/entropy-refactoring-
 * round-2.md, Issue 4) and the triggers move with their markup; any other
 * unnamed trigger, or one more of these, fails.
 */
const VALUE_NAMED_DIR = "components/pairing/";
const VALUE_NAMED: Record<string, number> = {
  // The result select: individual pairings table, knockout round list.
  ' className="h-8 w-28 mx-auto"': 2,
  // A team board's result (home perspective).
  ' className="h-7 w-28 mx-auto text-xs"': 1,
  // A team board's player, home and away column (board order).
  ' className="h-7 w-full text-xs text-left"': 2,
};

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== "__tests__") out.push(...tsxFiles(path));
    } else if (name.endsWith(".tsx")) {
      out.push(path);
    }
  }
  return out;
}

describe("F-B3: select triggers have an accessible name", () => {
  it("every <SelectTrigger> in src/components and src/app is named", () => {
    const unnamed: string[] = [];
    const valueNamed: Record<string, number> = {};
    for (const file of ROOTS.flatMap(tsxFiles)) {
      const rel = relative(SRC, file);
      const src = readFileSync(file, "utf-8");
      for (const m of src.matchAll(/<SelectTrigger\b([\s\S]*?)>/g)) {
        if (/aria-label|aria-labelledby|\bid=|\btitle=|\{\.\.\./.test(m[1])) continue;
        if (rel.split("\\").join("/").startsWith(VALUE_NAMED_DIR) && m[1] in VALUE_NAMED) {
          valueNamed[m[1]] = (valueNamed[m[1]] ?? 0) + 1;
          continue;
        }
        const line = src.slice(0, m.index).split("\n").length;
        unnamed.push(`${rel}:${line}`);
      }
    }
    expect(unnamed).toEqual([]);
    expect(valueNamed).toEqual(VALUE_NAMED);
  });

  it("the shared per-system config blocks name every select (wizard format step, stage builder)", () => {
    const html = [
      renderToStaticMarkup(
        <RoundRobinConfigFields values={{}} onChange={() => {}} show={{ mode: true, sortOrder: true, cycles: true }} />,
      ),
      renderToStaticMarkup(
        <KnockoutConfigFields
          values={{ bracketFormat: "DOUBLE_ELIMINATION" }}
          onChange={() => {}}
          teamVariant={false}
          show={{ seedingMethod: true }}
        />,
      ),
      renderToStaticMarkup(<SwissConfigFields values={{}} onChange={() => {}} />),
    ].join("");
    const triggers = html.match(/<button\b[^>]*role="combobox"[^>]*>/g) ?? [];
    // rrMode, sortOrder, cycles · bracket, seeding, grand final · engine, algorithm, acceleration, colour
    expect(triggers).toHaveLength(10);
    for (const trigger of triggers) {
      expect(trigger, trigger.slice(0, 160)).toMatch(/aria-label(?:ledby)?="[^"]+"/);
    }
  });
});

/**
 * F-C1 (altbach-day follow-up): a name axe accepts can still be technical. The
 * registration table named its row checkboxes `select-<registration id>`: a
 * screen reader read out a database id. A name is technical when it carries a
 * database id, is an untranslated message key (`namespace.key`) or is a bare
 * lower-case slug (`select-3`).
 */
function isTechnicalName(name: string): boolean {
  const n = name.trim();
  if (/[a-z0-9]{20,}/i.test(n) && /\d/.test(n)) return true; // a cuid / uuid
  if (/^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+$/.test(n)) return true; // an i18n key
  return /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)+$/.test(n); // a slug
}

describe("F-C1: checkbox names are readable", () => {
  it("isTechnicalName tells a technical name from a readable one", () => {
    for (const name of ["select-cmb1x2y3z4a5b6c7d8e9f0g1", "select-3", "player.selectRow", "row_7"]) {
      expect(isTechnicalName(name), name).toBe(true);
    }
    for (const name of ["Select Paula Pupil", "Select all", "Check-in", "Stage 2", "E-mail", "Alle auswählen"]) {
      expect(isTechnicalName(name), name).toBe(false);
    }
  });

  it("no aria-label in src/components and src/app interpolates an id or is a lower-case slug", () => {
    const technical: string[] = [];
    for (const file of ROOTS.flatMap(tsxFiles)) {
      const rel = relative(SRC, file);
      const src = readFileSync(file, "utf-8");
      for (const m of src.matchAll(/aria-label=(\{`[^`]*`\}|"[^"]*")/g)) {
        const value = m[1];
        const interpolatesId = /\$\{[^}]*(?:\.id|Id)\}/.test(value);
        const literal = value.startsWith('"') ? value.slice(1, -1) : null;
        if (interpolatesId || (literal !== null && isTechnicalName(literal))) {
          technical.push(`${rel}:${src.slice(0, m.index).split("\n").length} ${value}`);
        }
      }
    }
    expect(technical).toEqual([]);
  });

  const registrations = [
    {
      id: "cmb1x2y3z4a5b6c7d8e9f0g1",
      email: "paula@example.org",
      status: "PENDING",
      playerData: { name: "Paula Pupil", klassenstufe: "5a" },
      rejectionNote: null,
      createdAt: "2026-12-04T10:00:00.000Z",
      player: null,
    },
    {
      id: "cmb1x2y3z4a5b6c7d8e9f0g2",
      email: "otto@example.org",
      status: "APPROVED",
      playerData: { name: "Otto Older" },
      rejectionNote: null,
      createdAt: "2026-12-04T10:00:00.000Z",
      player: { id: "p1", name: "Otto Older", startingRank: 1 },
    },
  ];

  function checkboxNames(locale: "en" | "de"): string[] {
    // The global next-intl mock echoes keys; read the real bundle instead.
    const echo = vi.mocked(useTranslations).getMockImplementation();
    vi.mocked(useTranslations).mockImplementation(
      ((namespace?: string) => bundleTranslator(locale === "en" ? en : de, namespace)) as never,
    );
    let html: string;
    try {
      html = renderToStaticMarkup(
        <RegistrationTable registrations={registrations} tournamentId="t1" isSchoolTournament />,
      );
    } finally {
      if (echo) vi.mocked(useTranslations).mockImplementation(echo);
    }
    return [...html.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g)].map(
      (m) => /aria-label="([^"]*)"/.exec(m[0])?.[1] ?? "",
    );
  }

  it("the registration table names the header and every pending row by what they select", () => {
    expect(checkboxNames("en")).toEqual(["Select all pending registrations", "Select Paula Pupil"]);
    expect(checkboxNames("de")).toEqual(["Alle offenen Anmeldungen auswählen", "Paula Pupil auswählen"]);
  });
});
