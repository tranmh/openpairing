import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { STATE_REFUSAL, type RegistrationState } from "./state";
import type { RequirementRefusal } from "./fide-check";
import type { RegistrationField } from "./requirements";

/** `publicRegistration.fields.*`: what a requirement is called. */
export const fieldKey = (field: RegistrationField) => `fields.${field}` as const;

/** The answer to a registration refused by the tournament's state. */
export async function stateRefusal(state: Exclude<RegistrationState, "open">) {
  const t = await getTranslations("apiError");
  const { key, status } = STATE_REFUSAL[state];
  return NextResponse.json({ error: t(key), code: state.toUpperCase() }, { status });
}

/** The answer to a player who does not meet the tournament's requirements. */
export async function requirementRefusal(refusal: RequirementRefusal) {
  const t = await getTranslations("apiError");
  if (refusal.key !== "registrationFieldMissing") {
    return NextResponse.json({ error: t(refusal.key, { id: refusal.id, name: refusal.name }), code: refusal.key }, { status: 400 });
  }
  const tp = await getTranslations("publicRegistration");
  return NextResponse.json({ error: t(refusal.key, { field: tp(fieldKey(refusal.field)), name: refusal.name }), code: refusal.key, field: refusal.field }, { status: 400 });
}

/** Text longer than any real entry: refused before anything is stored. */
export const hasOverlongText = (player: object) => Object.values(player).some((v) => typeof v === "string" && v.length > 200);
