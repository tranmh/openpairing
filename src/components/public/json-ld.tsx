import { serializeJsonLd } from "@/lib/public/player-jsonld";

/** schema.org data in the page; `serializeJsonLd` escapes "<", so a name can never close the script tag. */
export function JsonLd({ data }: { data: object | null }) {
  if (!data) return null;
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
