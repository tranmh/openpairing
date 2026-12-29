/**
 * `--stop` (docs/plans/offline-single-binary.md, Phase 2): a request file in
 * the data directory that the running launcher polls; it then stops its
 * server cleanly, like Ctrl-C. Works the same on Linux and Windows (Windows
 * has no signals a second process could send to a console program).
 */
import path from "node:path";

export const STOP_REQUEST_FILE = "openpairing.stop";

export function stopRequestFile(dataDir: string): string {
  return path.join(dataDir, STOP_REQUEST_FILE);
}
