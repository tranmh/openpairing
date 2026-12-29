import { db } from "@/lib/db";
import { legacyArbiterKey } from "@/lib/arbiter/normalize";

/**
 * The shape returned to the page for both branches: a canonical (claimed)
 * profile or a stub (unclaimed alias). Discriminated by `kind`.
 */
export type ResolvedArbiter =
  | {
      kind: "canonical";
      user: {
        id: string;
        name: string;
        publicSlug: string | null;
        arbiterTitle: string | null;
        arbiterFederation: string | null;
        bio: string | null;
        avatarUrl: string | null;
        bannerUrl: string | null;
        accentColor: string | null;
        socialLinks: unknown;
      };
    }
  | {
      kind: "stub";
      alias: {
        id: string;
        normalizedName: string;
        rawNames: string[];
      };
    };

/**
 * Resolve `[slugOrId]` to a public-arbiter target.
 *
 * Order:
 *   1. User by publicSlug, profile enabled
 *   2. User by id, profile enabled
 *   3. ArbiterAlias by normalizedName, unclaimed (a percent-encoded key —
 *      Cyrillic, CJK, … — decoded first)
 *   4. An old link: the unclaimed alias holding a raw name whose pre-D5.8
 *      key is `slugOrId` ("/public/arbiters/hans-wei" → the "hans-weiss"
 *      stub), looked up under the current keys it can have become (an
 *      indexed lookup, no scan). Old keys were [a-z0-9-] only. The page
 *      redirects to the current key; the JSON / feed routes answer for it.
 *
 * Returns null when nothing matches (callers convert to notFound()).
 */
export async function resolveArbiter(
  slugOrId: string
): Promise<ResolvedArbiter | null> {
  if (!slugOrId) return null;

  const userBySlug = await db.user.findFirst({
    where: { publicSlug: slugOrId, profileEnabled: true },
    select: arbiterUserSelect,
  });
  if (userBySlug) return { kind: "canonical", user: userBySlug };

  const userById = await db.user.findFirst({
    where: { id: slugOrId, profileEnabled: true },
    select: arbiterUserSelect,
  });
  if (userById) return { kind: "canonical", user: userById };

  const key = decodeKey(slugOrId);
  const alias = await db.arbiterAlias.findFirst({
    where: { normalizedName: key, userId: null },
    select: { id: true, normalizedName: true, rawNames: true },
  });
  if (alias) return { kind: "stub", alias };

  const moved = await findByLegacyKey(key);
  if (moved) return { kind: "stub", alias: moved };

  return null;
}

function decodeKey(slugOrId: string): string {
  if (!slugOrId.includes("%")) return slugOrId;
  try {
    return decodeURIComponent(slugOrId);
  } catch {
    return slugOrId;
  }
}

const LEGACY_KEY_SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Longer keys are no old link worth the candidate list. */
const LEGACY_KEY_MAX_LENGTH = 80;
/** The most current keys one old key is looked up under (one indexed IN). */
export const LEGACY_CANDIDATE_LIMIT = 512;

/**
 * The current (D5.8) keys an old key can have become, for the German
 * letters the old rule lost: ä/ö/ü were cut to a/o/u (now ae/oe/ue), ß was
 * cut out — a dash inside the key or nothing at its end (now "ss"). Each
 * a/o/u may be followed by an "e"; each dash may stay, become "ss" or
 * "ss-"; the end may gain "ss". Bounded: at most `LEGACY_CANDIDATE_LIMIT`
 * keys (the umlaut variants first; beyond the bound the dash / end
 * variants, then the later umlaut positions, are not tried). Other lost
 * letters (ø, ł, æ, đ, þ, …) are not reconstructed: their old links 404.
 * The key itself is not in the list (the direct lookup covers a row still
 * on its old key).
 */
export function legacyKeyCandidates(oldKey: string): string[] {
  if (!LEGACY_KEY_SHAPE.test(oldKey) || oldKey.length > LEGACY_KEY_MAX_LENGTH) return [];
  const umlautSlots = [...oldKey].flatMap((ch, i) => ("aou".includes(ch) ? [i] : []));
  const dashSlots = [...oldKey].flatMap((ch, i) => (ch === "-" ? [i] : []));
  // Options per position: index → replacement texts.
  const options = new Map<number, string[]>();
  let count = 1;
  for (const i of umlautSlots) {
    if (count * 2 > LEGACY_CANDIDATE_LIMIT) break;
    options.set(i, [oldKey[i], `${oldKey[i]}e`]);
    count *= 2;
  }
  const withDashes = count * 3 ** dashSlots.length * 2 <= LEGACY_CANDIDATE_LIMIT;
  if (withDashes) {
    for (const i of dashSlots) options.set(i, ["-", "ss", "ss-"]);
  }
  let keys = [""];
  for (let i = 0; i < oldKey.length; i++) {
    const opts = options.get(i) ?? [oldKey[i]];
    keys = keys.flatMap((k) => opts.map((o) => k + o));
  }
  if (withDashes) keys = keys.flatMap((k) => [k, `${k}ss`]);
  return [...new Set(keys)].filter((k) => k !== oldKey);
}

/**
 * The unclaimed alias an old (pre-D5.8) key pointed to, now under its
 * current key: one indexed lookup of the candidate keys
 * (`legacyKeyCandidates`), kept only if one of the row's raw names really
 * had this old key; the first by key when the old key's raw names were
 * split. Never a scan of the alias table (this runs for anonymous misses).
 * A stub the migration merged into a claimed row is not found (404): the
 * stub no longer exists, and the claimed profile is reached by its own URL.
 */
async function findByLegacyKey(key: string) {
  const candidates = legacyKeyCandidates(key);
  if (candidates.length === 0) return null;
  const aliases = await db.arbiterAlias.findMany({
    where: { normalizedName: { in: candidates }, userId: null },
    select: { id: true, normalizedName: true, rawNames: true },
    orderBy: { normalizedName: "asc" },
  });
  return (
    aliases.find((a) => a.rawNames.some((raw) => legacyArbiterKey(raw) === key)) ?? null
  );
}

const arbiterUserSelect = {
  id: true,
  name: true,
  publicSlug: true,
  arbiterTitle: true,
  arbiterFederation: true,
  bio: true,
  avatarUrl: true,
  bannerUrl: true,
  accentColor: true,
  socialLinks: true,
} as const;
