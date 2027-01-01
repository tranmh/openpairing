import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { roleLabelKey } from "../role-config";
import { locales } from "@/i18n/config";

describe("roleLabelKey", () => {
  it("names administrators; everybody else is a user", () => {
    expect(roleLabelKey("SUPER_ADMIN")).toBe("roleSuperAdmin");
    expect(roleLabelKey("ADMIN")).toBe("roleAdmin");
    for (const role of ["ARBITER", "PLAYER", "VIEWER", ""]) expect(roleLabelKey(role), role).toBe("roleUser");
  });

  it.each([...locales])("%s.json has every label", (locale) => {
    const file = join(__dirname, "..", "..", "..", "..", "messages", `${locale}.json`);
    const nav = JSON.parse(readFileSync(file, "utf-8")).nav;
    for (const role of ["SUPER_ADMIN", "ADMIN", "ARBITER"]) expect(nav[roleLabelKey(role)]).toBeTruthy();
  });
});
