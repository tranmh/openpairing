/**
 * Persisted names vs. the MCP message locale (src/lib/stages/name-locale.ts).
 *
 * An MCP client that states no locale gets English error messages, but the
 * stage names and group labels `apply_stage_preset` writes are data shown on
 * public pages and exports: they use the application default locale (German),
 * unless the tool's `locale` argument says otherwise. Full stack: JSON-RPC →
 * /api/mcp → loopback REST hop (x-openpairing-name-locale) → from-preset route.
 */
import { test, expect, deleteUserCascade } from "../../../fixtures/roles";
import { mintApiToken } from "../../../helpers/api-token";
import { uniqueId } from "../../../helpers/unique-id";
import { callTool, callToolJson, toolText } from "../../../helpers/mcp";

interface Stage {
  id: string;
  name: string;
  groups?: Array<{ label: string }>;
}

test.describe("MCP apply_stage_preset — stage-name locale", () => {
  test("no locale → German names; locale en → English; errors stay English", async ({ roleFactory }) => {
    const a = await roleFactory("ARBITER");
    try {
      const { token } = await mintApiToken(a.driver, { scope: "READ_WRITE", allowDestructive: true });
      const opts = { token };
      const t = await callToolJson<{ id: string }>(
        "create_tournament",
        { name: `MCP Locale ${uniqueId()}`, type: "SWISS", rounds: 5 },
        opts,
      );

      // No locale stated by the client: the app default (de), as before.
      await callToolJson("apply_stage_preset", { tournamentId: t.id, preset: "SWISS_TO_KO" }, opts);
      let stages = (await a.driver.rawRequest("GET", `/api/tournaments/${t.id}/stages`)).body as {
        stages: Stage[];
      };
      expect(stages.stages.map((s) => s.name)).toEqual(["Vorrunde", "K.o.-Runde"]);

      // Explicit locale argument: English names and group labels.
      await callToolJson(
        "apply_stage_preset",
        { tournamentId: t.id, preset: "GROUPS_TO_KO", registrationCount: 16, locale: "en" },
        opts,
      );
      stages = (await a.driver.rawRequest("GET", `/api/tournaments/${t.id}/stages`)).body as {
        stages: Stage[];
      };
      expect(stages.stages.map((s) => s.name)).toEqual(["Group stage", "Knockout stage"]);
      const labels = (stages.stages[0].groups ?? []).map((g) => g.label);
      expect(labels.length).toBeGreaterThan(1);
      expect(labels).toEqual(labels.map((_, i) => `Group ${String.fromCharCode(65 + i)}`));

      // An unsupported locale is refused by the tool schema, in English.
      const bad = await callTool(
        "apply_stage_preset",
        { tournamentId: t.id, preset: "SWISS_TO_KO", locale: "xx" },
        opts,
      );
      expect(bad.message?.result?.isError ?? bad.message?.error).toBeTruthy();
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("REST errors of the tool keep the MCP message locale (English)", async ({ roleFactory }) => {
    const a = await roleFactory("ARBITER");
    try {
      const { token } = await mintApiToken(a.driver, { scope: "READ_WRITE", allowDestructive: true });
      const opts = { token };
      const res = await callTool(
        "apply_stage_preset",
        { tournamentId: "does-not-exist", preset: "SWISS_TO_KO", locale: "de" },
        opts,
      );
      expect(res.message?.result?.isError).toBe(true);
      // German would be "nicht gefunden" / "Turnier"; the message stays English.
      expect(toolText(res)).not.toMatch(/nicht|Turnier/);
    } finally {
      await deleteUserCascade(a.email);
    }
  });
});
