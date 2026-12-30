import type { HelpContent, HelpSection } from "./content";
import { HELP_AUDIENCES, helpGroup, type HelpAudience } from "./audiences";

export interface HelpSearchGroup {
  audience: HelpAudience;
  title: string;
  /** The matching sections, each with its matching items only. */
  sections: HelpSection[];
}

/** Case and accents do not matter ("Ubersicht" finds "Übersicht"). */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Every entry of the whole help that holds all words of `query`; empty query, no groups. */
export function searchHelp(content: HelpContent, query: string): HelpSearchGroup[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return HELP_AUDIENCES.flatMap((audience) => {
    const { title, sections } = helpGroup(content, audience);
    const hits = sections.flatMap((section) => {
      const items = section.items.filter((item) => {
        const text = fold([section.title, item.title, item.content, ...(item.badges ?? [])].join(" "));
        return words.every((word) => text.includes(word));
      });
      return items.length > 0 ? [{ ...section, items }] : [];
    });
    return hits.length > 0 ? [{ audience, title, sections: hits }] : [];
  });
}
