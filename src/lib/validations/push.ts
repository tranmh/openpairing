/**
 * Bodies of the anonymous follow routes (docs/plans/web-push-notifications.md §4):
 * `PUT /api/public/tournaments/[slugOrId]/push/follows` and
 * `POST …/push/follows/query`.
 */
import { z } from "zod";
import { defaultLocale, locales, type Locale } from "@/i18n/config";
import {
  isAllowedPushEndpoint,
  isValidAuthSecret,
  isValidP256dh,
  MAX_PUSH_ENDPOINT_LENGTH,
} from "@/lib/push/endpoint";

/** Hard cap on the array before `validatePushFollowTargets` (max 20) explains the limit. */
export const MAX_PUSH_TARGETS_IN_BODY = 100;
const MAX_ID_LENGTH = 64;

/** A browser locale (`en-US`, `de`) as one of ours; unknown or absent → the default locale. */
export function normalizePushLocale(input: string | null | undefined): Locale {
  if (!input) return defaultLocale;
  const base = input.toLowerCase().split("-")[0];
  return (locales as readonly string[]).includes(base) ? (base as Locale) : defaultLocale;
}

const endpointSchema = z
  .string()
  .min(1)
  .max(MAX_PUSH_ENDPOINT_LENGTH)
  .refine((value) => isAllowedPushEndpoint(value), { message: "Unsupported push endpoint" });

/** `PushSubscription.toJSON()` of the browser (extra members such as `expirationTime` are dropped). */
export const pushSubscriptionSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({
    p256dh: z.string().max(128).refine(isValidP256dh, { message: "p256dh must be a base64url P-256 public key" }),
    auth: z.string().max(64).refine(isValidAuthSecret, { message: "auth must be a base64url 16-byte secret" }),
  }),
});

const idSchema = z.string().min(1).max(MAX_ID_LENGTH);

export const pushFollowTargetSchema = z.union([
  z.object({ playerId: idSchema }).strict(),
  z.object({ teamId: idSchema }).strict(),
  z.object({ tournament: z.literal(true) }).strict(),
]);

export const pushFollowsPutSchema = z.object({
  subscription: pushSubscriptionSchema,
  locale: z.string().max(35).nullish().transform(normalizePushLocale),
  /** Empty: unfollow this tournament on this device. */
  targets: z.array(pushFollowTargetSchema).max(MAX_PUSH_TARGETS_IN_BODY),
});
export type PushFollowsPutInput = z.infer<typeof pushFollowsPutSchema>;

/** Any string up to the endpoint cap: an unknown or refused endpoint simply follows nothing. */
export const pushFollowsQuerySchema = z.object({
  endpoint: z.string().min(1).max(MAX_PUSH_ENDPOINT_LENGTH),
});
export type PushFollowsQueryInput = z.infer<typeof pushFollowsQuerySchema>;
