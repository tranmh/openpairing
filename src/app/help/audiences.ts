import type { HelpContent, HelpSection } from "./content";

/** The four help pages; `path` below /help. */
export const HELP_AUDIENCES = ["player", "arbiter", "admin", "developer"] as const;
export type HelpAudience = (typeof HELP_AUDIENCES)[number];

export const HELP_PATHS: Record<HelpAudience, string> = {
  player: "/help",
  arbiter: "/help/arbiter",
  admin: "/help/admin",
  developer: "/help/dev",
};

export function helpGroup(content: HelpContent, audience: HelpAudience): { title: string; sections: HelpSection[] } {
  switch (audience) {
    case "player":
      return { title: content.playerSectionTitle, sections: content.playerSection };
    case "arbiter":
      return { title: content.arbiterSectionTitle, sections: content.arbiterSection };
    case "admin":
      return { title: content.adminSectionTitle, sections: content.adminSection };
    case "developer":
      return { title: content.developerSectionTitle, sections: content.developerSection };
  }
}

/**
 * Section id → the page it stands on, for every section outside `/help`. The
 * help used to be one page, so links such as `/help#mcp` are out in the world.
 */
export function movedHelpAnchors(content: HelpContent): Record<string, string> {
  const moved: Record<string, string> = {};
  for (const audience of HELP_AUDIENCES) {
    if (audience === "player") continue;
    for (const section of helpGroup(content, audience).sections) moved[section.id] = HELP_PATHS[audience];
  }
  return moved;
}
