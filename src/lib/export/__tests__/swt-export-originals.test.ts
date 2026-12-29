/**
 * Opt-in check of the importer and exporter against the original SwissChess
 * files (real names of children — read-only, never printed). Every `.SWT`
 * below `docs/tournaments` (recursively) and in the directories of
 * `SWT_ORIGINALS_DIRS` (separated by the path delimiter) is checked; skipped
 * when none is present. Logs offsets and counts only.
 *
 * Every file must either import, or be refused with the reviewed code of
 * `KNOWN_REFUSALS` (never misread). An imported file goes
 * `parseSwt → swt(Team)InputFromImport → buildSwt(Team)Export`:
 *   - the re-import gives the same input, and exporting it again the same bytes;
 *   - when the export has the original's size, the game data of the cards
 *     (colour, opponent, result, board / table, no-game flag, line-up place)
 *     is byte-identical, apart from the reviewed `GAME_DATA_DEVIATIONS`;
 *   - the files of the byte study (`LAYOUT.md`, `REVIEWED_CORPUS`) differ
 *     only in the reviewed bytes of `SWT_ORIGINALS_ALLOWLIST`. The other
 *     files come from another arbiter's SwissChess setup (other print
 *     settings, tiebreaks, older versions), whose header settings and caches
 *     the exporter does not reproduce.
 *
 * `SWT_DIFF_OUT=<file>` appends a per-file summary (JSON lines:
 * region@offset → count).
 */
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, delimiter, join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { decodeSwt, parseSwt, type SwtParseResult } from "@/lib/parsers/swt";
import { buildSwtExport, buildSwtTeamExport } from "../swt-export";
import { swtInputFromImport, swtTeamInputFromImport } from "./helpers/swt-from-import";
import { allowed, diffSwt, summarize, type SwtAllowance, type SwtDiffByte } from "./swt-diff";

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.swt$/i.test(name)) out.push(path);
  }
}
const roots = ["docs/tournaments", ...(process.env.SWT_ORIGINALS_DIRS ?? "").split(delimiter).filter(Boolean)];
const files = new Map<string, string>();
for (const root of roots) {
  if (!existsSync(root)) continue;
  const found: string[] = [];
  walk(root, found);
  for (const path of found) {
    const key = relative(root, path);
    if (!files.has(key)) files.set(key, path);
  }
}

/** The files of the byte study behind `SWT_ORIGINALS_ALLOWLIST` (one arbiter, one SwissChess version). */
const REVIEWED_CORPUS = /^(20260614_.*|WAM-Altbach-.*|WVMM U10 {2}2026)\.SWT$/;

/** Files the importer refuses, by file name: the code and why (each checked by hexdump). */
const KNOWN_REFUSALS: Record<string, { code: string; reason: string }> = {
  "3. MJOT 2023.SWT": {
    code: "UNSUPPORTED_TEAM_ENCODING",
    reason: "an older team layout: no boards per team in the header and no line-up place on any card",
  },
  "WVMM U14 2025.SWT": {
    code: "RESULT_MISMATCH",
    reason: "result codes 14 / 11 / 6 on three boards of round 4, not mirrored by the opponents' codes; meaning unknown",
  },
  "WVMM U16 2025.SWT": {
    code: "RESULT_MISMATCH",
    reason: "result codes 13 / 7 on two boards of round 1, not mirrored by the opponents' codes; meaning unknown",
  },
};

/** The game-data bytes of a card (offset in the 19-byte card). */
const GAME_BYTES = { playerCards: [8, 9, 10, 11, 13, 14, 15, 18], teamCards: [8, 9, 10, 11, 13, 14] } as const;

/** Reviewed game-data differences, by file name: region, card offsets, why. */
const GAME_DATA_DEVIATIONS: Record<string, { region: "playerCards" | "teamCards"; offsets: number[]; reason: string }[]> = (() => {
  const byeBoard = { region: "playerCards" as const, offsets: [13], reason: "board numbers: SwissChess seats a bye on any board, the import puts byes after the games" };
  return {
    "5. MJOT 2024 Tridem.SWT": [byeBoard],
    "MJOT 4 Duck Chess.SWT": [byeBoard],
    "MJOT 5 Tandem.SWT": [byeBoard],
    "Vaihinger Jugend Open 2025 U18.SWT": [byeBoard],
    "Vereinsjugend-Turnier 2025-26.SWT": [byeBoard],
    "Vereinsjugend-Turnier 2025-26 DWZ Auswertung.SWT": [byeBoard],
    "Jugend-Open 2025 B-Turnier.SWT": [
      { region: "playerCards", offsets: [8], reason: "a round-robin forfeit stored with the colours 1 / 3; the export writes the forfeit colours 2 / 4" },
    ],
    "5. MJOT 2023 Blitzschach.SWT": [
      {
        region: "playerCards",
        offsets: [9, 10],
        reason: "SwissChess sorted the starting list again after round 4 and kept the old opponent numbers of rounds 1-4; the import reads those games by board (renumberOpponentsByBoard) and the export writes the records' places",
      },
    ],
    "MJOT 6 2026 Protestschach.SWT": [
      { region: "playerCards", offsets: [8, 15], reason: "a game both players lost (1 / 1, no flag) is imported as a double forfeit and exported as one" },
    ],
    "WVMM U12 2025.SWT": [
      { region: "playerCards", offsets: [18], reason: "the order of two reserves who did not play: the app keeps no reserve order" },
    ],
    "WVMM U10  2026.SWT": [
      { region: "playerCards", offsets: [8, 9, 10, 11], reason: "the match stored without colours (and a reserve's left-over result): the import gives every board a colour" },
    ],
    "WVMM U16 2026 (1) (1).SWT": [
      { region: "playerCards", offsets: [13], reason: "the team player card's table in round 1: the export writes 0 (as the reviewed corpus holds)" },
      { region: "playerCards", offsets: [8, 15], reason: "a forfeited board flagged 0x22 on the colours 1 / 3: the export writes the forfeit colours 2 / 4 and the no-game flag 2" },
    ],
  };
})();

/**
 * The reviewed differences. Everything here is either a byte of unproven
 * meaning the exporter keeps from its template (`LAYOUT.md`, class c), state
 * of the SwissChess session (window, timestamps, rank snapshots) or data the
 * app does not store.
 */
const SWT_ORIGINALS_ALLOWLIST: readonly SwtAllowance[] = [
  // ---- header
  { region: "header", from: 11, to: 11, reason: "flag byte of unproven meaning (3 / 4 in the two school files)" },
  { region: "header", from: 376, to: 436, reason: "print header line 2 (text the app does not store)" },
  { region: "header", from: 507, to: 567, reason: "print header line 3 (text the app does not store)" },
  { region: "header", from: 573, to: 573, reason: "flag byte of unproven meaning (14 in three files)" },
  { region: "header", from: 608, to: 610, reason: "@608 and the u16 @609 (copied into every record @266): unproven" },
  { region: "header", from: 622, to: 631, reason: "@622, u16 @626 and the date @628-631 (file creation?): unproven" },
  { region: "header", from: 700, to: 789, reason: "window geometry of the SwissChess session" },
  { region: "header", from: 790, to: 830, reason: "short title: the app keeps one name, written into both title slots" },
  { region: "header", from: 1328, to: 1328, reason: "flag byte (1 / 2 Swiss, 17 round robin and team): only the value of the kind is written" },
  { region: "header", from: 5536, to: 11235, reason: "text of the 100 entries of 57 bytes (round-robin group names): not stored" },
  { region: "header", from: 11451, to: 11451, reason: "setting byte of unproven meaning (2 in the two school files)" },
  { region: "header", from: 11786, to: 12047, reason: "person / licence name block: emptied (names)" },
  { region: "header", from: 12218, to: 12267, reason: "TDateTime timestamps of the SwissChess session" },
  { region: "header", from: 12502, to: 12502, reason: "byte of unproven meaning (one file)" },
  // ---- cards
  {
    region: "playerCards",
    from: 0,
    to: 1,
    kind: "individual",
    reason: "rank after the round: a snapshot SwissChess takes when it ranks (0 or an older state in early rounds of 7 files); the export writes the rank after every completed round",
  },
  {
    region: "playerCards",
    from: 8,
    to: 11,
    kind: "team",
    reason: "one match stored without colours (and a reserve's left-over result): the import gives every board a colour",
  },
  // ---- player records
  { region: "playerRecords", from: 90, to: 94, kind: "team", reason: "member-number copy: not kept in step by SwissChess in the team file" },
  { region: "playerRecords", from: 96, to: 104, reason: "DWZ-list fields (index, K-factor-like values): not stored by the import" },
  { region: "playerRecords", from: 109, to: 111, reason: "region code of the DWZ list: not stored" },
  { region: "playerRecords", from: 139, to: 152, reason: "DWZ-list fields (numbers, K-factor-like values, status letter): not stored" },
  { region: "playerRecords", from: 173, to: 174, kind: "team", reason: "rounds without a card: differs for the match stored without colours" },
  { region: "playerRecords", from: 205, to: 206, kind: "team", reason: "roster place again: differs for one member added late" },
  { region: "playerRecords", from: 219, to: 220, kind: "team", reason: "a creation counter (gaps from deleted players); the export writes the entry number, as all 28 individual files hold" },
  { region: "playerRecords", from: 221, to: 224, kind: "team", reason: "board ranking: its Buchholz adjustment for unplayed rounds is not known" },
  { region: "playerRecords", from: 225, to: 232, kind: "team", reason: "card counts of the players of the match stored without colours" },
  { region: "playerRecords", from: 266, to: 267, reason: "copy of header u16 @609 (unproven, from the template)" },
  { region: "playerRecords", from: 270, to: 270, kind: "team", reason: "byte of unproven meaning (one record)" },
  { region: "playerRecords", from: 296, to: 303, kind: "team", reason: "board-ranking Buchholz (adjustment for unplayed rounds not known) and the sum built on it" },
  { region: "playerRecords", from: 308, to: 309, kind: "team", reason: "points lost: differs for the match stored without colours" },
  { region: "playerRecords", from: 350, to: 361, reason: "category: not stored by the import" },
  { region: "playerRecords", from: 564, to: 564, reason: "byte of unproven meaning (two records)" },
  // ---- team records
  { region: "teamRecords", from: 70, to: 84, kind: "team", reason: "average-rating text fields of the team record: not written" },
];

type Parsed = Extract<SwtParseResult, { ok: true }>;

function exportOf(parsed: Parsed): Uint8Array {
  if (parsed.kind === "team") {
    const x = swtTeamInputFromImport(parsed.input);
    return buildSwtTeamExport(x.tournament, x.players, x.teams, x.rounds).bytes;
  }
  const x = swtInputFromImport(parsed.input);
  return buildSwtExport(x.tournament, x.players, x.rounds).bytes;
}

/**
 * The input without the notices an export changes: the inferred team
 * encodings (the export writes them in the encodings the importer infers
 * from), the name fallback (the export writes the fallback name) and the
 * re-sort notice (the export writes the records' places).
 */
function comparable(input: Parsed["input"]): Parsed["input"] {
  const warnings = input.warnings.filter((w) => w.code !== "INFERRED_TEAM_ENCODING" && w.code !== "NAME_FROM_FALLBACK" && w.code !== "OPPONENTS_RENUMBERED");
  return { ...input, warnings } as Parsed["input"];
}

function gameData(d: SwtDiffByte): boolean {
  return (d.region === "playerCards" || d.region === "teamCards") && (GAME_BYTES[d.region] as readonly number[]).includes(d.offset);
}

describe.skipIf(files.size === 0)("SWT import and export vs the original files (opt-in)", () => {
  for (const [key, path] of files) {
    const name = basename(path);
    it(`${key}: imports (or is refused as reviewed), round-trips, keeps the game data`, () => {
      const original = new Uint8Array(readFileSync(path));
      const parsed = parseSwt(original);
      const refusal = KNOWN_REFUSALS[name];
      if (refusal) {
        expect(parsed.ok ? "imported" : parsed.error.code).toBe(refusal.code);
        return;
      }
      if (!parsed.ok) throw new Error(`parse failed: ${parsed.error.code}`);
      const exported = exportOf(parsed);
      // Round trip, compared without printing (a failure must not show names).
      const again = parseSwt(exported);
      expect(again.ok && again.kind === parsed.kind).toBe(true);
      if (!again.ok) return;
      expect(isDeepStrictEqual(comparable(again.input), comparable(parsed.input))).toBe(true);
      expect(Buffer.from(exportOf(again)).equals(Buffer.from(exported))).toBe(true);

      // Shorter originals (nothing paired, team-ranking teams, bye-team players) are exported in the full layout.
      if (exported.length !== original.length) return;
      const file = decodeSwt(original);
      const diffs = diffSwt(original, exported, {
        entries: file.entries.length,
        teams: file.kind === "team" ? file.teams.length : 0,
        rounds: file.rounds,
      });
      if (process.env.SWT_DIFF_OUT) {
        appendFileSync(
          process.env.SWT_DIFF_OUT,
          `${JSON.stringify({ name: key, differing: diffs.length, total: original.length, diffs: summarize(diffs) })}\n`,
        );
      }
      const deviations = GAME_DATA_DEVIATIONS[name] ?? [];
      const game = diffs.filter((d) => gameData(d) && !deviations.some((x) => x.region === d.region && x.offsets.includes(d.offset)));
      expect(summarize(game)).toEqual({});
      if (REVIEWED_CORPUS.test(name)) {
        expect(summarize(diffs.filter((d) => !allowed(d, SWT_ORIGINALS_ALLOWLIST, parsed.kind)))).toEqual({});
        // The cards of the individual files are byte-identical except the rank snapshot (@0-1).
        if (parsed.kind === "individual") {
          expect(diffs.filter((d) => d.region === "playerCards" && d.offset > 1)).toEqual([]);
        } else {
          expect(diffs.filter((d) => d.region === "teamCards")).toEqual([]);
        }
      }
    });
  }

  it("covers the files the reviewed refusals and deviations name", () => {
    const names = new Set([...files.values()].map((p) => basename(p)));
    for (const n of [...Object.keys(KNOWN_REFUSALS), ...Object.keys(GAME_DATA_DEVIATIONS)]) expect(names.has(n)).toBe(true);
  });
});
