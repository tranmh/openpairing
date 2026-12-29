import { describe, expect, it } from "vitest";
import { RECORD_ID_RE, isRecordId } from "@/lib/record-id";
import { newRowId } from "@/lib/row-id";
import { ID_LIKE_SLUG_RE, slugProblems, SLUG_MESSAGES } from "@/lib/validations/slug";

/** Finding 70: the slug rule and the offline sync's id rule share ONE regex. */
describe("record id shape", () => {
  it("is the very regex the slug rule refuses", () => {
    expect(ID_LIKE_SLUG_RE).toBe(RECORD_ID_RE);
  });

  it("matches every id newRowId makes", () => {
    for (let i = 0; i < 1000; i++) expect(isRecordId(newRowId())).toBe(true);
  });

  it("a record id is never a valid new slug, and a well-formed hyphen-less slug of another shape is never a record id", () => {
    const id = newRowId();
    expect(slugProblems(id)).toContain(SLUG_MESSAGES.idLike);
    for (const slug of ["spring-open-2026", "shadowslugxxxxxxxxxxxxx", "c12345678901234567890123", "d123456789012345678901234"]) {
      expect(isRecordId(slug), slug).toBe(false);
    }
  });

  it("refuses uppercase, short, long and path-like values", () => {
    for (const v of [id(25).toUpperCase(), "cabc", `${newRowId()}x`, "c../../../../etc/passwdxx", "c/public/tournaments/xxxx", null, 7]) {
      expect(isRecordId(v), String(v)).toBe(false);
    }
  });
});

function id(n: number): string {
  return "c".padEnd(n, "a");
}
