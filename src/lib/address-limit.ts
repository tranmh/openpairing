import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/legacy-archive/rate-limit";

const WINDOW_MS = 15 * 60 * 1000;

/**
 * Attempts per internet address in 15 minutes on the routes that send a mail
 * or take a secret without a login. The limit per e-mail address
 * (`magic-link.ts`, `password-reset.ts`) alone lets one sender mail any number
 * of different people. A playing hall shares one address, so the sign-in link
 * has room for a whole field.
 */
const MAX = { "password-forgot": 20, "password-reset": 20, "magic-link": 150 } as const;

/** Counts the attempt; false: too many from this address. */
export async function addressMayTry(request: Request, scope: keyof typeof MAX): Promise<boolean> {
  return (await consumeRateLimit(`${scope}:${clientIp(request)}`, MAX[scope], WINDOW_MS)).allowed;
}
