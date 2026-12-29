/**
 * Round trip over every committed `.SWT` fixture (real pseudonymized
 * SwissChess files and the crafted ones):
 * `parseSwt → swt(Team)InputFromImport → buildSwt(Team)Export → parseSwt`
 * gives back the same import input. The second pass must also be a fixed
 * point byte for byte (export of the re-import = the export).
 *
 * The one expected change: a match SwissChess stored without colours (the
 * real team sample, round 3) is written with the colours the import derived,
 * so the re-import no longer warns about it (`BOARD_WITHOUT_COLOURS`).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseSwt, type SwtParseResult } from "@/lib/parsers/swt";
import { buildSwtExport, buildSwtTeamExport } from "../swt-export";
import { swtInputFromImport, swtTeamInputFromImport } from "./helpers/swt-from-import";

const FIXTURES = join(__dirname, "../../parsers/swt/__tests__/fixtures");
const files = ["real/swisschess", "crafted"].flatMap((dir) =>
  readdirSync(join(FIXTURES, dir))
    .filter((f) => f.endsWith(".swt"))
    .sort()
    .map((f) => join(dir, f)),
);

function exportOf(parsed: Extract<SwtParseResult, { ok: true }>): Uint8Array {
  if (parsed.kind === "team") {
    const x = swtTeamInputFromImport(parsed.input);
    return buildSwtTeamExport(x.tournament, x.players, x.teams, x.rounds).bytes;
  }
  const x = swtInputFromImport(parsed.input);
  return buildSwtExport(x.tournament, x.players, x.rounds).bytes;
}

type Input = Extract<SwtParseResult, { ok: true }>["input"];

/** The input without the colourless-board inference notice (see above). */
function comparable(input: Input): Input {
  const warnings = input.warnings
    .map((w) => {
      if (w.code !== "INFERRED_TEAM_ENCODING") return w;
      const cases = (w.context?.cases ?? []) as { kind: string }[];
      return cases.every((c) => c.kind === "BOARD_WITHOUT_COLOURS") ? null : w;
    })
    .filter((w) => w !== null);
  return { ...input, warnings } as Input;
}

function parsedOk(bytes: Uint8Array): Extract<SwtParseResult, { ok: true }> {
  const parsed = parseSwt(bytes);
  if (!parsed.ok) throw new Error(`parse failed: ${parsed.error.code} ${parsed.error.message}`);
  return parsed;
}

describe("SWT export round trip", () => {
  it("covers the real and the crafted fixtures, the team file included", () => {
    expect(files.length).toBeGreaterThanOrEqual(12);
    expect(files).toContain("real/swisschess/wvmm-u10.swt");
  });

  for (const file of files) {
    it(`${file}: parse → export → parse gives the same import`, () => {
      const first = parsedOk(new Uint8Array(readFileSync(join(FIXTURES, file))));
      const exported = exportOf(first);
      const second = parsedOk(exported);
      expect(second.kind).toBe(first.kind);
      expect(second.input).toEqual(comparable(first.input));
      // A fixed point: exporting the re-import gives the same bytes.
      expect(Buffer.from(exportOf(second)).equals(Buffer.from(exported))).toBe(true);
    });
  }
});
