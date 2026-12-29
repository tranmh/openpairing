export type TitleParts = {
  page?: string;
  qualifiers?: string[];
  contexts?: string[];
};

/**
 * The brand-suffix title template applied to every page's resolved title,
 * plus the bare-brand default used when a route declares no title of its own.
 *
 * These live here (rather than inlined in the root layout) because an
 * intermediate layout that returns a plain *string* `title` resets the
 * inherited template to `null` for its child segments — see Next.js
 * `resolveTitle` + `resolve-metadata` (the `titleTemplates` carry-forward
 * only happens for segments above the leaf layout/page pair). Any such layout
 * whose children set their own titles must re-declare this template via
 * `{ template, default }` so the suffix keeps propagating. Sharing the
 * constants keeps the root layout and those re-declarations in lockstep.
 */
export const BRAND_TITLE_TEMPLATE = "%s — OpenPairing";
export const BRAND_TITLE_DEFAULT = "OpenPairing";

const QUALIFIER_SEP = " · ";
const CONTEXT_SEP = " — ";

function clean(values: readonly (string | undefined | null)[]): string[] {
  return values
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((v) => v.length > 0);
}

export function buildPageTitle(parts: TitleParts): string {
  const pageBlock = clean([parts.page, ...(parts.qualifiers ?? [])]).join(
    QUALIFIER_SEP,
  );
  const contexts = clean(parts.contexts ?? []);

  return clean([pageBlock, ...contexts]).join(CONTEXT_SEP);
}
