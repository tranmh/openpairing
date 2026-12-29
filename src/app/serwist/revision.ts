import { spawnSync } from "node:child_process";

export function getRevision(): string {
  const result = spawnSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf-8",
  });
  return result.stdout?.trim() || crypto.randomUUID();
}
