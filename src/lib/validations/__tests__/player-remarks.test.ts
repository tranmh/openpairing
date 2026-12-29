import { describe, expect, test } from "vitest";
import {
  bulkPlayersSchema,
  PLAYER_REMARK_MAX_LENGTH,
  playerCreateSchema,
  playerFormSchema,
  remarkData,
} from "@/lib/validations/player";

const base = { name: "Anna", ratingNational: 0, ratingInternational: 0 };

describe("player remarks (publicRemark / staffRemark)", () => {
  test("both are optional and trimmed", () => {
    expect(playerFormSchema.parse(base).publicRemark).toBeUndefined();
    const parsed = playerFormSchema.parse({ ...base, publicRemark: "  late  ", staffRemark: " pays on site " });
    expect(parsed.publicRemark).toBe("late");
    expect(parsed.staffRemark).toBe("pays on site");
  });

  test(`at most ${PLAYER_REMARK_MAX_LENGTH} characters each`, () => {
    const max = "x".repeat(PLAYER_REMARK_MAX_LENGTH);
    expect(playerFormSchema.safeParse({ ...base, publicRemark: max, staffRemark: max }).success).toBe(true);
    for (const field of ["publicRemark", "staffRemark"]) {
      const res = playerFormSchema.safeParse({ ...base, [field]: max + "x" });
      expect(res.success).toBe(false);
      expect(res.error?.issues[0].path).toEqual([field]);
    }
  });

  test("the POST and the bulk bodies take them too", () => {
    expect(playerCreateSchema.parse({ ...base, staffRemark: "a" }).staffRemark).toBe("a");
    expect(bulkPlayersSchema.parse({ players: [{ ...base, publicRemark: "b" }] }).players[0].publicRemark).toBe("b");
  });

  test("remarkData: emptied → NULL, omitted → untouched, text → text", () => {
    expect(remarkData({})).toEqual({});
    expect(remarkData({ publicRemark: "", staffRemark: "" })).toEqual({ publicRemark: null, staffRemark: null });
    expect(remarkData({ publicRemark: "hello" })).toEqual({ publicRemark: "hello" });
  });
});
