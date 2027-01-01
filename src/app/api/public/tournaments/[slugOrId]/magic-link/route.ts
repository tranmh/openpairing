import { addressMayTry } from "@/lib/address-limit";
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { createMagicLinkToken } from "@/lib/magic-link";
import { sendEmail } from "@/lib/email";
import { magicLinkEmail } from "@/lib/email-templates";
import { magicLinkRequestSchema } from "@/lib/validations/registration";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { route, validate } from "@/lib/api/route";

type Params = { slugOrId: string };

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/magic-link",
  { ns: "common", validation: { ns: "apiError", key: "invalidEmailAddress", details: false } },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json(
        { error: t("tournamentNotFound") },
        { status: 404 }
      );
    }

    // Malformed JSON is client-sendable — coalesce to null so the schema
    // parse answers 400 invalidEmailAddress instead of a 500 (BUG-019).
    if (!(await addressMayTry(request, "magic-link"))) {
      return NextResponse.json({ error: t("tooManyRequests") }, { status: 429 });
    }
    const body = await request.json().catch(() => null);
    const { email } = validate(magicLinkRequestSchema, body, {
      ns: "apiError",
      key: "invalidEmailAddress",
      details: false,
    });
    const normalizedEmail = email.toLowerCase().trim();

    const result = await createMagicLinkToken(normalizedEmail, tournament.id);
    if (!("token" in result)) {
      return NextResponse.json({ error: result.error }, { status: 429 });
    }

    const baseUrl = getServerBaseUrl();
    const slug = tournament.publicSlug || tournament.id;
    const portalUrl = `${baseUrl}/api/public/tournaments/${slug}/portal/verify?token=${result.token}`;

    await sendEmail({
      to: normalizedEmail,
      subject: `${(await getTranslations("email"))("magicLinkSubject")} - ${tournament.name}`,
      html: await magicLinkEmail(tournament.name, portalUrl),
    });

    return NextResponse.json({ success: true });
  },
);
