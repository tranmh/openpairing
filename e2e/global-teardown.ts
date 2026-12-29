import "dotenv/config";
import { execSync } from "child_process";
import path from "path";

const PROJECT_ROOT = path.resolve(__dirname, "..");

export default async function globalTeardown() {
  // Several Playwright runs may share one database (parallel sessions on a
  // throwaway DB). The truncate below would wipe the others' data mid-run.
  if (process.env.E2E_SKIP_TEARDOWN === "1") {
    console.log("E2E_SKIP_TEARDOWN=1 — leaving e2e test data in place.");
    return;
  }
  console.log("Cleaning up e2e test data...");
  execSync(
    `npx prisma db execute --stdin <<'SQL'
TRUNCATE
  "ResultSubmission",
  "CheckIn",
  "Registration",
  "BoardPairing",
  "TeamPairing",
  "Pairing",
  "RoundSchedule",
  "ExcludedRound",
  "Round",
  "TeamMember",
  "Team",
  "Player",
  "ForbiddenPair",
  "PrizeConfig",
  "CategoryConfig",
  "TiebreakConfig",
  "ReportLayout",
  "Tournament",
  "MagicLinkToken",
  "PasswordResetToken",
  "User"
CASCADE;
SQL`,
    { stdio: "inherit", cwd: PROJECT_ROOT, env: { ...process.env } }
  );
  console.log("E2E cleanup complete.");
}
