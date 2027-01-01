/**
 * The FIDE ID of a self-registration against the imported rating lists
 * (docs/plans/self-registration-v2.md): the FIDE lists first, then the DSB
 * list, which carries FIDE IDs too. Without a FIDE list on the server, or when
 * the lookup fails, the registration is kept as UNCHECKED and the arbiter told.
 */
import { db } from "@/lib/db";
import { FIDE_LIST_TYPES } from "@/lib/rating-lists/constants";
import { missingFields, type RegistrationField, type RequirementInput } from "./requirements";
import { compareNames } from "./person-name";

export type FideCheck = "OK" | "NAME_DIFFERS" | "UNCHECKED";
export type FideAnswer = FideCheck | "UNKNOWN" | "OTHER_PERSON";

export async function checkFideId(fideId: string, name: string): Promise<FideAnswer> {
  try {
    const id = fideId.trim();
    const [entries, lists] = await Promise.all([
      db.ratingListEntry.findMany({ where: { fideId: id }, select: { name: true }, take: 20 }),
      db.ratingList.count({ where: { type: { in: [...FIDE_LIST_TYPES] }, playerCount: { gt: 0 } } }),
    ]);
    if (entries.length === 0) return lists > 0 ? "UNKNOWN" : "UNCHECKED";
    const matches = entries.map((e) => compareNames(name, e.name));
    return matches.includes("same") ? "OK" : matches.includes("similar") ? "NAME_DIFFERS" : "OTHER_PERSON";
  } catch (err) {
    console.error("[registration] FIDE ID lookup failed", err);
    return "UNCHECKED";
  }
}

export type RequirementRefusal =
  | { key: "registrationFieldMissing"; field: RegistrationField; name: string }
  | { key: "fideIdUnknown" | "fideIdOtherPerson"; id: string; name: string };

/** Every player's required fields; the FIDE ID is looked up only where the tournament demands it. */
export async function checkRequirements(
  players: readonly RequirementInput[],
  required: readonly RegistrationField[],
): Promise<{ ok: true; fide: (FideCheck | null)[] } | { ok: false; refusal: RequirementRefusal }> {
  for (const p of players) {
    const [field] = missingFields(p, required);
    if (field) return { ok: false, refusal: { key: "registrationFieldMissing", field, name: p.name } };
  }
  const fide: (FideCheck | null)[] = [];
  for (const p of players) {
    const answer = required.includes("FIDE_ID") ? await checkFideId(p.fideId!, p.name) : null;
    if (answer === "UNKNOWN") return { ok: false, refusal: { key: "fideIdUnknown", id: p.fideId!.trim(), name: p.name } };
    if (answer === "OTHER_PERSON") return { ok: false, refusal: { key: "fideIdOtherPerson", id: p.fideId!.trim(), name: p.name } };
    fide.push(answer);
  }
  return { ok: true, fide };
}
