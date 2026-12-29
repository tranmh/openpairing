/**
 * The victim of backups-kill.test.ts: runs one launcher-level backup step
 * and, at the named point, prints `AT <point>` and waits for the SIGKILL.
 *
 *   tsx backups-kill-child.ts backup  <root> <after-n-files>
 *   tsx backups-kill-child.ts restore <root> <step>
 */
import { runPendingRestore } from "../../backups/restore";
import { createBackup } from "../../backups/store";

/** Says where it stands and blocks the thread for good (stdout to a pipe is synchronous on Linux). */
function hold(point: string): never {
  process.stdout.write(`AT ${point}\n`);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
  throw new Error("unreachable");
}

async function main() {
  const [mode, root, at] = process.argv.slice(2);
  if (mode === "backup") {
    let files = 0;
    await createBackup(root, {
      kind: "start",
      appVersion: "kill-test",
      onProgress: () => {
        files += 1;
        if (files === Number(at)) hold(`file ${files}`);
      },
    });
    process.stdout.write("DONE\n");
  } else if (mode === "restore") {
    await runPendingRestore(root, { appVersion: "kill-test", step: (name) => {
        if (name === at) hold(name);
      },
    });
    process.stdout.write("DONE\n");
  }
}
void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
