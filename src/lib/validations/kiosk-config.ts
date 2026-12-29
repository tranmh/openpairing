import { z } from "zod";

export const KIOSK_VIEW_TOKENS = [
  "standings",
  "pairings",
  "latest",
  "crosstable",
  "team-standings",
  "ko-bracket",
  "games",
  // Team leagues, Phase 6 item 8: a league division's match day (match cards).
  "matchday",
] as const;

export type KioskViewToken = (typeof KIOSK_VIEW_TOKENS)[number];

export const kioskBuiltInViewSchema = z.object({
  kind: z.literal("builtin"),
  token: z.enum(KIOSK_VIEW_TOKENS),
});

export const kioskExternalViewSchema = z.object({
  kind: z.literal("external"),
  url: z
    .string()
    .url()
    .max(2048)
    .refine(
      (u) => {
        try {
          return ["http:", "https:"].includes(new URL(u).protocol);
        } catch {
          return false;
        }
      },
      { message: "kioskExternalUrlSchemeNotAllowed" },
    ),
});

export const kioskViewSchema = z.discriminatedUnion("kind", [
  kioskBuiltInViewSchema,
  kioskExternalViewSchema,
]);

export type KioskBuiltInView = z.infer<typeof kioskBuiltInViewSchema>;
export type KioskExternalView = z.infer<typeof kioskExternalViewSchema>;
export type KioskView = z.infer<typeof kioskViewSchema>;

export const KIOSK_INTERVAL_MIN = 5;
export const KIOSK_INTERVAL_MAX = 600;
export const KIOSK_TITLE_MAX = 80;
export const KIOSK_EXTERNAL_URL_MAX = 2048;

// `locale` is intentionally not on the kiosk config: translations follow the
// NEXT_LOCALE cookie. A per-session override would need a custom
// NextIntlClientProvider wrap at the kiosk layout, which is out of v1 scope.
// If you reintroduce it, also thread it through KioskPage's render.
export const kioskConfigSchema = z.object({
  views: z.array(kioskViewSchema).min(1),
  rotate: z.boolean(),
  interval: z.number().int().min(KIOSK_INTERVAL_MIN).max(KIOSK_INTERVAL_MAX),
  title: z.union([z.string().max(KIOSK_TITLE_MAX), z.null()]),
  submit: z.boolean(),
  showHeader: z.boolean(),
});

export type KioskConfig = z.infer<typeof kioskConfigSchema>;

export const KIOSK_SUBMIT_EMAIL_SENTINEL = "kiosk@anonymous.local";
