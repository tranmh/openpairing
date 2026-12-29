import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth-helpers";
import { profileUpdateInput, profileUpdateSchema } from "@/lib/validations/profile";
import { authed, isUniqueViolation, readJson, route, validate } from "@/lib/api/route";

export const GET = route(
  "GET /api/me/profile",
  { ns: "apiError" },
  async () => {
    const { user } = authed(await requireAuth());

    const profile = await db.user.findUnique({
      where: { id: user.id },
      select: {
        id: true,
        name: true,
        email: true,
        publicSlug: true,
        profileEnabled: true,
        arbiterTitle: true,
        arbiterFederation: true,
        bio: true,
        avatarUrl: true,
        bannerUrl: true,
        accentColor: true,
        socialLinks: true,
      },
    });

    return NextResponse.json(profile);
  },
);

export const PATCH = route(
  "PATCH /api/me/profile",
  { ns: "apiError" },
  async (request) => {
    const { user } = authed(await requireAuth());

    const body = await readJson(request);
    // The stored slug: sent back unchanged it keeps saving even when it
    // breaks the slug rule (D5.5).
    const current = await db.user.findUnique({ where: { id: user.id }, select: { publicSlug: true } });
    const data = validate(profileUpdateSchema, profileUpdateInput(body, current?.publicSlug), {
      ns: "apiError",
      key: "validationFailed",
    });

    // Slug uniqueness check (case-sensitive — slugs are stored kebab-case).
    if (data.publicSlug) {
      const taken = await db.user.findFirst({
        where: { publicSlug: data.publicSlug, NOT: { id: user.id } },
        select: { id: true },
      });
      if (taken) {
        return NextResponse.json({ error: "slugTaken" }, { status: 409 });
      }
    }

    // socialLinks is JSON; pass through verbatim (already validated).
    try {
      const updated = await db.user.update({
        where: { id: user.id },
        data: {
          ...(data.profileEnabled !== undefined && {
            profileEnabled: data.profileEnabled,
          }),
          // A blank slug (trimmed by the schema) = no slug, as null.
          ...(data.publicSlug !== undefined && { publicSlug: data.publicSlug || null }),
          ...(data.arbiterTitle !== undefined && {
            arbiterTitle: data.arbiterTitle,
          }),
          ...(data.arbiterFederation !== undefined && {
            arbiterFederation: data.arbiterFederation,
          }),
          ...(data.bio !== undefined && { bio: data.bio }),
          ...(data.avatarUrl !== undefined && { avatarUrl: data.avatarUrl }),
          ...(data.bannerUrl !== undefined && { bannerUrl: data.bannerUrl }),
          ...(data.accentColor !== undefined && { accentColor: data.accentColor }),
          ...(data.socialLinks !== undefined && {
            socialLinks:
              data.socialLinks === null
                ? Prisma.JsonNull
                : (data.socialLinks as Prisma.InputJsonValue),
          }),
        },
        select: {
          id: true,
          name: true,
          email: true,
          publicSlug: true,
          profileEnabled: true,
          arbiterTitle: true,
          arbiterFederation: true,
          bio: true,
          avatarUrl: true,
          bannerUrl: true,
          accentColor: true,
          socialLinks: true,
        },
      });
      return NextResponse.json(updated);
    } catch (e) {
      // Race: another request grabbed the slug between the pre-check and the
      // update. Surface as a normal 409 instead of a 500.
      if (isUniqueViolation(e)) {
        return NextResponse.json({ error: "slugTaken" }, { status: 409 });
      }
      throw e;
    }
  },
);
