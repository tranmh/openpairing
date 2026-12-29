import { defaultLocale } from "@/i18n/config";
import { normalizeEmail } from "@/lib/email/address";

export { normalizeEmail };

export interface RecipientGroup<P> {
  /** The normalized address. */
  email: string;
  /** The locale of the one mail to this address. */
  locale: string;
  /** Every player of the address, in input order. */
  players: P[];
}

/**
 * The mail jobs' recipients (tournament reminders, tournament-completed
 * mail): one group per normalized email, so a parent who registered two
 * children with different casing or locales gets one mail listing both. The
 * mail's locale is the most frequent `preferredLocale` of the group; a tie
 * takes `fallbackLocale` (the default locale), so the choice never depends on
 * row order.
 */
export function groupByNormalizedEmail<P extends { email: string | null; preferredLocale: string }>(
  players: P[],
  fallbackLocale: string = defaultLocale,
): RecipientGroup<P>[] {
  const byEmail = new Map<string, P[]>();
  for (const p of players) {
    if (!p.email || !p.email.trim()) continue;
    const email = normalizeEmail(p.email);
    const list = byEmail.get(email) ?? [];
    list.push(p);
    byEmail.set(email, list);
  }
  return [...byEmail].map(([email, group]) => ({ email, locale: dominantLocale(group, fallbackLocale), players: group }));
}

function dominantLocale(players: { preferredLocale: string }[], fallbackLocale: string): string {
  const counts = new Map<string, number>();
  for (const p of players) counts.set(p.preferredLocale, (counts.get(p.preferredLocale) ?? 0) + 1);
  const max = Math.max(...counts.values());
  const top = [...counts].filter(([, n]) => n === max).map(([locale]) => locale);
  return top.length === 1 ? top[0] : fallbackLocale;
}
