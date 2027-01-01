import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getTournamentTabs, type TournamentTabsOptions } from "../tournament-tabs";
import en from "../../../../messages/en.json";
import de from "../../../../messages/de.json";

const enTabs = (en as unknown as Record<string, Record<string, string>>).tournamentNav;
const deTabs = (de as unknown as Record<string, Record<string, string>>).tournamentNav;

function buildOptions(overrides: Partial<TournamentTabsOptions> = {}): TournamentTabsOptions {
  return {
    tournamentType: "SWISS",
    registrationOpen: false,
    checkInEnabled: false,
    ...overrides,
  };
}

/** All four tournament types */
const allTypes = ["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM"] as const;

describe("getTournamentTabs", () => {
  describe("i18n key coverage", () => {
    it("all labelKeys exist in en.json tournamentNav namespace", () => {
      const tabs = getTournamentTabs({
        tournamentType: "SWISS_TEAM",
        registrationOpen: true,
        checkInEnabled: true,
        onlinePlay: true,
      });
      for (const tab of tabs) {
        expect(enTabs, `missing EN key: ${tab.labelKey}`).toHaveProperty(tab.labelKey);
      }
    });

    it("all labelKeys exist in de.json tournamentNav namespace", () => {
      const tabs = getTournamentTabs({
        tournamentType: "SWISS_TEAM",
        registrationOpen: true,
        checkInEnabled: true,
        onlinePlay: true,
      });
      for (const tab of tabs) {
        expect(deTabs, `missing DE key: ${tab.labelKey}`).toHaveProperty(tab.labelKey);
      }
    });
  });

  describe("path validity", () => {
    it("all paths are valid relative paths", () => {
      const tabs = getTournamentTabs({
        tournamentType: "SWISS_TEAM",
        registrationOpen: true,
        checkInEnabled: true,
      });
      for (const tab of tabs) {
        expect(tab.path).toMatch(/^(\/[a-z-]+)?$/);
      }
    });

    it("no duplicate paths within a tab set", () => {
      for (const type of allTypes) {
        const tabs = getTournamentTabs({
          tournamentType: type,
          registrationOpen: true,
          checkInEnabled: true,
        });
        const paths = tabs.map((t) => t.path);
        expect(new Set(paths).size, `duplicate paths for ${type}`).toBe(paths.length);
      }
    });

    it("no duplicate labelKeys within a tab set", () => {
      for (const type of allTypes) {
        const tabs = getTournamentTabs({
          tournamentType: type,
          registrationOpen: true,
          checkInEnabled: true,
        });
        const keys = tabs.map((t) => t.labelKey);
        expect(new Set(keys).size, `duplicate keys for ${type}`).toBe(keys.length);
      }
    });
  });

  describe("core tabs present for all tournament types", () => {
    for (const type of allTypes) {
      it(`${type}: always includes overview, players, pairings, standings, reports, backups, settings`, () => {
        const tabs = getTournamentTabs(buildOptions({ tournamentType: type }));
        const keys = tabs.map((t) => t.labelKey);
        expect(keys).toContain("overview");
        expect(keys).toContain("players");
        expect(keys).toContain("pairings");
        expect(keys).toContain("standings");
        expect(keys).toContain("reports");
        expect(keys).toContain("backups");
        // settings is included by default (canAccessConfig defaults to true)
        expect(keys).toContain("settings");
      });
    }
  });

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("%s: no standings", (tournamentType) => {
    const keys = getTournamentTabs(buildOptions({ tournamentType })).map((t) => t.labelKey);
    expect(keys).toContain("pairings");
    expect(keys).not.toContain("standings");
  });

  describe("tab ordering", () => {
    it("overview tab is always first", () => {
      for (const type of allTypes) {
        const tabs = getTournamentTabs(buildOptions({ tournamentType: type }));
        expect(tabs[0].labelKey).toBe("overview");
        expect(tabs[0].path).toBe("");
      }
    });

    it("settings tab is always last", () => {
      for (const type of allTypes) {
        const tabs = getTournamentTabs({
          tournamentType: type,
          registrationOpen: true,
          checkInEnabled: true,
        });
        expect(tabs[tabs.length - 1].labelKey).toBe("settings");
      }
    });

    it("players comes before pairings", () => {
      const tabs = getTournamentTabs(buildOptions());
      const playersIdx = tabs.findIndex((t) => t.labelKey === "players");
      const pairingsIdx = tabs.findIndex((t) => t.labelKey === "pairings");
      expect(playersIdx).toBeLessThan(pairingsIdx);
    });

    it("pairings comes before standings", () => {
      const tabs = getTournamentTabs(buildOptions());
      const pairingsIdx = tabs.findIndex((t) => t.labelKey === "pairings");
      const standingsIdx = tabs.findIndex((t) => t.labelKey === "standings");
      expect(pairingsIdx).toBeLessThan(standingsIdx);
    });

    it("backups tab comes before settings", () => {
      const tabs = getTournamentTabs(buildOptions());
      const backupsIdx = tabs.findIndex((t) => t.labelKey === "backups");
      const settingsIdx = tabs.findIndex((t) => t.labelKey === "settings");
      expect(backupsIdx).toBeGreaterThan(-1);
      expect(backupsIdx).toBeLessThan(settingsIdx);
    });

    it("teams tab comes after players for team tournaments", () => {
      const tabs = getTournamentTabs(buildOptions({ tournamentType: "SWISS_TEAM" }));
      const playersIdx = tabs.findIndex((t) => t.labelKey === "players");
      const teamsIdx = tabs.findIndex((t) => t.labelKey === "teams");
      expect(teamsIdx).toBeGreaterThan(playersIdx);
    });
  });

  describe("teams tab", () => {
    it("included for SWISS_TEAM", () => {
      const tabs = getTournamentTabs(buildOptions({ tournamentType: "SWISS_TEAM" }));
      expect(tabs.map((t) => t.labelKey)).toContain("teams");
    });

    it("included for RR_TEAM", () => {
      const tabs = getTournamentTabs(buildOptions({ tournamentType: "RR_TEAM" }));
      expect(tabs.map((t) => t.labelKey)).toContain("teams");
    });

    it("excluded for SWISS", () => {
      const tabs = getTournamentTabs(buildOptions({ tournamentType: "SWISS" }));
      expect(tabs.map((t) => t.labelKey)).not.toContain("teams");
    });

    it("excluded for ROUND_ROBIN", () => {
      const tabs = getTournamentTabs(buildOptions({ tournamentType: "ROUND_ROBIN" }));
      expect(tabs.map((t) => t.labelKey)).not.toContain("teams");
    });
  });

  describe("registration tab", () => {
    it("included when registrationOpen is true", () => {
      const tabs = getTournamentTabs(buildOptions({ registrationOpen: true }));
      expect(tabs.map((t) => t.labelKey)).toContain("registrations");
    });

    it("excluded when registrationOpen is false", () => {
      const tabs = getTournamentTabs(buildOptions({ registrationOpen: false }));
      expect(tabs.map((t) => t.labelKey)).not.toContain("registrations");
    });
  });

  describe("check-in tab", () => {
    it("included when checkInEnabled is true", () => {
      const tabs = getTournamentTabs(buildOptions({ checkInEnabled: true }));
      expect(tabs.map((t) => t.labelKey)).toContain("checkIn");
    });

    it("excluded when checkInEnabled is false", () => {
      const tabs = getTournamentTabs(buildOptions({ checkInEnabled: false }));
      expect(tabs.map((t) => t.labelKey)).not.toContain("checkIn");
    });
  });

  describe("canAccessConfig option", () => {
    it("settings tab included when canAccessConfig is true (default)", () => {
      const tabs = getTournamentTabs(buildOptions());
      expect(tabs.map((t) => t.labelKey)).toContain("settings");
    });

    it("settings tab included when canAccessConfig is explicitly true", () => {
      const tabs = getTournamentTabs(buildOptions({ canAccessConfig: true }));
      expect(tabs.map((t) => t.labelKey)).toContain("settings");
    });

    it("settings tab excluded when canAccessConfig is false", () => {
      const tabs = getTournamentTabs(buildOptions({ canAccessConfig: false }));
      expect(tabs.map((t) => t.labelKey)).not.toContain("settings");
    });

    it("backups tab excluded when canAccessConfig is false", () => {
      const tabs = getTournamentTabs(buildOptions({ canAccessConfig: false }));
      expect(tabs.map((t) => t.labelKey)).not.toContain("backups");
    });

    it("backups tab included when canAccessConfig is true", () => {
      const tabs = getTournamentTabs(buildOptions({ canAccessConfig: true }));
      expect(tabs.map((t) => t.labelKey)).toContain("backups");
    });

    it("other tabs unaffected when canAccessConfig is false", () => {
      const tabs = getTournamentTabs(buildOptions({ canAccessConfig: false }));
      const keys = tabs.map((t) => t.labelKey);
      expect(keys).toContain("overview");
      expect(keys).toContain("players");
      expect(keys).toContain("pairings");
      expect(keys).toContain("standings");
      expect(keys).toContain("reports");
    });

    it("settings tab excluded for all tournament types when canAccessConfig is false", () => {
      for (const type of allTypes) {
        const tabs = getTournamentTabs({
          tournamentType: type,
          registrationOpen: true,
          checkInEnabled: true,
          canAccessConfig: false,
        });
        expect(tabs.map((t) => t.labelKey)).not.toContain("settings");
      }
    });
  });

  describe("readOnly option (foreign arbiter viewing another arbiter's tournament)", () => {
    const readOnlyOptions = {
      registrationOpen: true,
      checkInEnabled: true,
      canAccessConfig: false,
      readOnly: true,
    };

    it("hides operational and config tabs: registrations, checkIn, activity, backups", () => {
      const tabs = getTournamentTabs(buildOptions(readOnlyOptions));
      const keys = tabs.map((t) => t.labelKey);
      expect(keys).not.toContain("registrations");
      expect(keys).not.toContain("checkIn");
      expect(keys).not.toContain("activity");
      expect(keys).not.toContain("backups");
    });

    it("hides broadcast — its page redirects read-only viewers and its APIs are strict (review F4)", () => {
      for (const type of allTypes) {
        const tabs = getTournamentTabs(buildOptions({ ...readOnlyOptions, tournamentType: type }));
        expect(tabs.map((t) => t.labelKey)).not.toContain("broadcast");
      }
      // The page gate this mirrors: broadcast/page.tsx bounces readOnly.
      const page = readFileSync(
        join(__dirname, "../../../app/(dashboard)/tournaments/[id]/broadcast/page.tsx"),
        "utf-8",
      );
      expect(page).toMatch(/if \(!access \|\| access\.readOnly\) redirect\(`\/tournaments\/\$\{id\}`\)/);
    });

    it("keeps broadcast for every collaborator tier (OWNER/FULL/OPERATIONS)", () => {
      for (const canAccessConfig of [true, false]) {
        const tabs = getTournamentTabs(buildOptions({ canAccessConfig, readOnly: false }));
        expect(tabs.map((t) => t.labelKey)).toContain("broadcast");
      }
    });

    it("keeps settings as a view-only tab even without config access", () => {
      const tabs = getTournamentTabs(buildOptions(readOnlyOptions));
      expect(tabs.map((t) => t.labelKey)).toContain("settings");
    });

    it("keeps the read surface for every tournament type", () => {
      for (const type of allTypes) {
        const tabs = getTournamentTabs(buildOptions({ ...readOnlyOptions, tournamentType: type }));
        const keys = tabs.map((t) => t.labelKey);
        expect(keys).toContain("overview");
        expect(keys).toContain("players");
        expect(keys).toContain("pairings");
        expect(keys).toContain("standings");
        expect(keys).toContain("reports");
        if (type === "SWISS_TEAM" || type === "RR_TEAM") {
          expect(keys).toContain("teams");
        }
      }
    });

    it("readOnly false leaves the existing gating untouched", () => {
      const tabs = getTournamentTabs(
        buildOptions({ registrationOpen: true, checkInEnabled: true, canAccessConfig: false, readOnly: false }),
      );
      const keys = tabs.map((t) => t.labelKey);
      expect(keys).toContain("registrations");
      expect(keys).toContain("checkIn");
      expect(keys).toContain("activity");
      expect(keys).not.toContain("settings");
    });
  });

  describe("tab count varies by config", () => {
    it("SWISS with nothing optional has 14 tabs", () => {
      const tabs = getTournamentTabs(buildOptions());
      // overview, players, pairings, hall, standings, reports, broadcast, activity, stages, media, backups, settings
      expect(tabs).toHaveLength(14);
    });

    it("SWISS with canAccessConfig false has 10 tabs", () => {
      const tabs = getTournamentTabs(buildOptions({ canAccessConfig: false }));
      // overview, players, pairings, hall, standings, reports, broadcast, activity
      expect(tabs).toHaveLength(10);
    });

    it("SWISS_TEAM with all options has 17 tabs", () => {
      const tabs = getTournamentTabs({
        tournamentType: "SWISS_TEAM",
        registrationOpen: true,
        checkInEnabled: true,
      });
      // overview, players, teams, pairings, hall, standings, reports, broadcast, registrations, checkIn, activity, media, backups, settings
      expect(tabs).toHaveLength(17);
    });

    it("SWISS_TEAM with all options but no config access has 13 tabs", () => {
      const tabs = getTournamentTabs({
        tournamentType: "SWISS_TEAM",
        registrationOpen: true,
        checkInEnabled: true,
        canAccessConfig: false,
      });
      // overview, players, teams, pairings, hall, standings, reports, broadcast, registrations, checkIn, activity
      expect(tabs).toHaveLength(13);
    });
  });

  describe("online tab", () => {
    it("is hidden while online play is off", () => {
      for (const type of allTypes) {
        expect(getTournamentTabs(buildOptions({ tournamentType: type })).map((t) => t.labelKey)).not.toContain("online");
      }
    });

    it("is shown with online play on, at /online, beside broadcast", () => {
      for (const type of allTypes) {
        const tabs = getTournamentTabs(buildOptions({ tournamentType: type, onlinePlay: true }));
        const online = tabs.find((t) => t.labelKey === "online");
        expect(online?.path).toBe("/online");
        const labels = tabs.map((t) => t.labelKey);
        expect(labels.indexOf("online")).toBe(labels.indexOf("broadcast") - 1);
      }
    });

    it("stays for a read-only viewer (they may watch the boards) and for every collaborator tier", () => {
      const readOnly = getTournamentTabs(buildOptions({ onlinePlay: true, canAccessConfig: false, readOnly: true }));
      expect(readOnly.map((t) => t.labelKey)).toContain("online");
      const ops = getTournamentTabs(buildOptions({ onlinePlay: true, canAccessConfig: false }));
      expect(ops.map((t) => t.labelKey)).toContain("online");
    });

    it("has its label and help text in de and en", () => {
      for (const tabs of [enTabs, deTabs]) {
        expect(tabs.online).toBeTypeOf("string");
        expect((tabs.help as unknown as Record<string, string>).online).toBeTypeOf("string");
      }
    });
  });

  describe("activity tab", () => {
    it("is included for all collaborators (even OPERATIONS-only)", () => {
      // Activity is visible to anyone who can reach the dashboard layout —
      // OPERATIONS collaborators must be able to audit what their owner/full
      // peers changed.
      const tabsWithConfig = getTournamentTabs(buildOptions());
      const tabsNoConfig = getTournamentTabs(buildOptions({ canAccessConfig: false }));
      expect(tabsWithConfig.map((t) => t.labelKey)).toContain("activity");
      expect(tabsNoConfig.map((t) => t.labelKey)).toContain("activity");
    });

    it("appears before backups/settings (which are config-gated)", () => {
      const tabs = getTournamentTabs(buildOptions());
      const labels = tabs.map((t) => t.labelKey);
      expect(labels.indexOf("activity")).toBeLessThan(labels.indexOf("backups"));
      expect(labels.indexOf("activity")).toBeLessThan(labels.indexOf("settings"));
    });

    it("uses /activity as the path", () => {
      const tabs = getTournamentTabs(buildOptions());
      const activity = tabs.find((t) => t.labelKey === "activity");
      expect(activity?.path).toBe("/activity");
    });
  });
});
