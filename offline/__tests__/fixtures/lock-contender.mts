/**
 * One contender of the lock race in lock.test.ts, doing what the launcher
 * does: opens its liveness endpoint, waits for the start signal (a file),
 * tries to take the lock once, reports, holds a won lock for a while,
 * releases it.
 *   node --import tsx lock-contender.mts <lock file> <go file> <result file> <hold ms>
 */
import { appendFileSync, existsSync } from "node:fs";
import path from "node:path";
import { endpointCandidates, listenEndpoint } from "../../launcher/endpoint";
import { acquireLock, newInstanceId } from "../../launcher/lock";

const [lockFile, goFile, resultFile, holdMs] = process.argv.slice(2);
const nonce = newInstanceId();
const endpoint = await listenEndpoint(
  endpointCandidates({ platform: process.platform, dataDir: path.dirname(lockFile), id: nonce, role: "launcher", env: process.env }),
  nonce,
);
appendFileSync(resultFile, `READY ${process.pid}\n`);
while (!existsSync(goFile)) {
  // spin: all contenders start within a millisecond of each other
}
const result = await acquireLock(lockFile, { version: "test", nonce, endpoint: endpoint.address });
appendFileSync(resultFile, `${result.ok ? "WIN" : "LOSE"} ${process.pid}\n`);
if (result.ok) {
  await new Promise((r) => setTimeout(r, Number(holdMs)));
  result.lock.release();
}
endpoint.close();
