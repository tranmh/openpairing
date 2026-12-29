/**
 * schema.org Person structured data for the public player-profile page, so a
 * player googling their own name gets a rich result (name, club affiliation,
 * ratings) instead of a bare blue link.
 *
 * Kept intentionally schema.org-valid: ratings are NOT `interactionStatistic`
 * (that's for social engagement counts, not a numeric skill rating) — they go
 * in `additionalProperty` as a `PropertyValue` list, the standard way to
 * attach arbitrary named values to a `Thing`.
 */

export interface PlayerJsonLdRating {
  /** Human label, e.g. "DWZ", "FIDE Standard". */
  label: string;
  value: number;
}

export interface PlayerJsonLdInput {
  name: string;
  /** FIDE title (GM, IM, …), rendered as `honorificPrefix`. */
  title?: string | null;
  club?: string | null;
  /** Absolute URL of the public profile page. */
  url: string;
  ratings?: PlayerJsonLdRating[];
}

export interface PersonJsonLd {
  "@context": "https://schema.org";
  "@type": "Person";
  name: string;
  url: string;
  honorificPrefix?: string;
  affiliation?: { "@type": "Organization"; name: string };
  additionalProperty?: Array<{
    "@type": "PropertyValue";
    name: string;
    value: number;
  }>;
}

/**
 * Builds a plain Person object — the integrator embeds it via
 * `<script type="application/ld+json">{serializeJsonLd(buildPlayerJsonLd(...))}</script>`.
 * Optional fields (title, club, ratings) are omitted entirely rather than
 * emitted as null, matching how consumers (Google's Rich Results parser)
 * expect absent-vs-empty schema.org properties.
 */
export function buildPlayerJsonLd(input: PlayerJsonLdInput): PersonJsonLd {
  const jsonLd: PersonJsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: input.name,
    url: input.url,
  };

  if (input.title) {
    jsonLd.honorificPrefix = input.title;
  }

  if (input.club) {
    jsonLd.affiliation = { "@type": "Organization", name: input.club };
  }

  if (input.ratings && input.ratings.length > 0) {
    jsonLd.additionalProperty = input.ratings.map((r) => ({
      "@type": "PropertyValue",
      name: r.label,
      value: r.value,
    }));
  }

  return jsonLd;
}

/**
 * XSS-safe serialization for embedding JSON-LD inside a `<script>` tag.
 * `JSON.stringify` alone lets a `</script>` sequence inside a string value
 * (e.g. a player name or club) close the script tag early and inject markup;
 * escaping `<` as `<` neutralizes that while staying valid JSON (schema.org
 * consumers parse it as plain JSON, not JS, so the escape is transparent to them).
 */
export function serializeJsonLd(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}
