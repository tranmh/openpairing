import { NextResponse } from "next/server";
import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { verifyUnsubscribeToken, setOptedOut } from "@/lib/email/preferences";
import { readJson, route, validate } from "@/lib/api/route";

const bodySchema = z.object({
  token: z.string().min(1),
  optedOut: z.record(z.string(), z.boolean()),
});

// Every failure other than a bad token answers 400 apiError.invalidRequest
// without details — malformed JSON, a schema failure and an unexpected error
// alike (the pre-helper catch-all; it never produced a 5xx).
const invalidRequest = async () => {
  const t = await getTranslations("apiError");
  return NextResponse.json({ error: t("invalidRequest") }, { status: 400 });
};

export const PUT = route(
  "PUT /api/public/email-preferences",
  { ns: "apiError", onError: invalidRequest },
  async (request) => {
    const t = await getTranslations("apiError");
    const body = await readJson(request, { ns: "apiError", key: "invalidRequest" });
    const { token, optedOut } = validate(bodySchema, body, {
      ns: "apiError",
      key: "invalidRequest",
      details: false,
    });
    const payload = verifyUnsubscribeToken(token);
    if (!payload) {
      return NextResponse.json({ error: t("invalidToken") }, { status: 401 });
    }
    for (const [kind, value] of Object.entries(optedOut)) {
      const valid = ["REMINDER", "PAIRING_PUBLISHED", "TOURNAMENT_COMPLETED", "PROFILE_CLAIM", "ALL"].includes(kind);
      if (!valid) continue;
      // Each user owns only their own email's preferences — token verifies email match
      await setOptedOut(payload.email, kind as Parameters<typeof setOptedOut>[1], value);
    }
    return NextResponse.json({ ok: true });
  },
);
