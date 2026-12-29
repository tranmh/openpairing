import { describe, expect, test } from "vitest";
import { BLOCKS } from "@/lib/blocks/definitions";
import { isAcknowledged, parseAcknowledgements, pickBlockToAnswer } from "@/lib/blocks/acks";
import { blockBody, type Translate } from "@/lib/blocks/response";
import {
  copyRoundsNeedsTestBlock,
  fillRandomNotTestCopyBlock,
  testCopyNoMailBlock,
  testCopyNotPublicBlock,
  testCopyRatingExportBlock,
} from "..";

const translate: Translate = (ns, key, params) =>
  `${ns}.${key}${params && Object.keys(params).length ? JSON.stringify(params) : ""}`;

const PHASE_6 = [
  "TEST_COPY_NOT_PUBLIC",
  "TEST_COPY_RATING_EXPORT",
  "TEST_COPY_NO_MAIL",
  "COPY_ROUNDS_NEEDS_TEST",
  "FILL_RANDOM_NOT_TEST_COPY",
] as const;

describe("test-copy blocks (Phase 6)", () => {
  test.each(PHASE_6)("%s is class ii, never overridable, and names a way out", (code) => {
    const def = BLOCKS[code];
    expect(def.overridable).toBe(false);
    expect(def.ack).toBeNull();
    expect(def.consequenceKey).toBeNull();
    expect(def.manualConsequenceKey).toBeNull();
    expect(def.workarounds.length).toBeGreaterThan(0);
  });

  test("no acknowledgement spelling lifts the random-results guard", () => {
    const block = fillRandomNotTestCopyBlock("Real Open");
    const everything = parseAcknowledgements({
      searchParams: new URLSearchParams(
        "ack=FILL_RANDOM_NOT_TEST_COPY&ack=FIDE_MODE_LOCKED,PARTICIPANTS_NOT_SORTED&force=1",
      ),
      body: {
        acknowledge: ["FILL_RANDOM_NOT_TEST_COPY", "FORCE_COMPLETE_ROUND", "PREVIOUS_ROUND_INCOMPLETE"],
        breakGlass: true,
      },
    });
    // The code itself is not even an accepted acknowledgement.
    expect(everything.has("FILL_RANDOM_NOT_TEST_COPY")).toBe(false);
    expect(isAcknowledged(block, everything)).toBe(false);
    expect(isAcknowledged({ code: block.code, manual: true }, everything)).toBe(false);
    expect(pickBlockToAnswer([block], everything)).toBe(block);
  });

  test("the random-results refusal names the tournament and offers a test copy", () => {
    const body = blockBody(fillRandomNotTestCopyBlock("Real Open"), translate, "t1");
    expect(body.code).toBe("FILL_RANDOM_NOT_TEST_COPY");
    expect(body.error).toBe("tournamentApi.fillRandomNotTestCopy");
    expect(body.block.reason).toBe('blocks.reason.FILL_RANDOM_NOT_TEST_COPY{"name":"Real Open"}');
    expect(body.block.overridable).toBe(false);
    expect(body.block.workarounds).toEqual([
      {
        id: "createTestCopy",
        kind: "link",
        label: "blocks.workaround.createTestCopy",
        href: "/tournaments/t1?duplicate=test",
      },
    ]);
  });

  test("publishing a test copy points to a normal copy", () => {
    const body = blockBody(testCopyNotPublicBlock(), translate, "copy1");
    expect(body.block.workarounds.map((w) => [w.id, w.href])).toEqual([
      ["copyAsRealTournament", "/tournaments/copy1?duplicate=copy"],
    ]);
  });

  test("rating export and mail point at the original tournament, not the copy", () => {
    for (const make of [testCopyRatingExportBlock, testCopyNoMailBlock]) {
      const body = blockBody(make("orig9"), translate, "copy1");
      expect(body.block.workarounds).toEqual([
        expect.objectContaining({ id: "openOriginal", href: "/tournaments/orig9" }),
      ]);
      // The original is gone (testCopyOf SET NULL): no dangling link.
      expect(blockBody(make(null), translate, "copy1").block.workarounds).toEqual([]);
    }
  });

  test("copying rounds into a normal copy offers the test copy", () => {
    expect(blockBody(copyRoundsNeedsTestBlock(), translate, "t1").block.workarounds[0].id).toBe(
      "createTestCopy",
    );
  });
});
