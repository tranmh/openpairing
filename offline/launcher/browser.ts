/**
 * Opens the default browser (docs/plans/offline-single-binary.md, Phase 2).
 *
 * - Linux: `xdg-open <url>`.
 * - Windows: `rundll32 url.dll,FileProtocolHandler <url>` — no shell in
 *   between, so the `&` of the sign-in link's query is not a command
 *   separator (as it is for `cmd /c start`), and it works from a console
 *   program.
 *
 * Answers false when no browser could be started; the caller then prints
 * the address.
 *
 * The sign-in link travels on the command line of `xdg-open` / `rundll32`,
 * which other processes of the machine can read while it runs (a fraction
 * of a second; the browser gets it the same way, and the URL ends up in the
 * browser's history anyway). Accepted: the link signs in once and is dead
 * after its first use — which is the browser's, at once — and after 15
 * minutes in any case; the binary runs on one person's laptop, where a
 * process that can read other processes' command lines runs as that person
 * (or as an administrator) and could read the data directory, `admin.yml`
 * with the password included, just as well. Passing it through a file or a
 * pipe would not change who can read it.
 */
import { spawn } from "node:child_process";

export interface BrowserCommand {
  command: string;
  args: string[];
}

export function browserCommand(url: string, platform: NodeJS.Platform): BrowserCommand | null {
  if (!/^https?:\/\//.test(url)) return null;
  if (platform === "win32") return { command: "rundll32.exe", args: ["url.dll,FileProtocolHandler", url] };
  if (platform === "linux" || platform === "freebsd" || platform === "openbsd") return { command: "xdg-open", args: [url] };
  if (platform === "darwin") return { command: "open", args: [url] };
  return null;
}

/** Starts the browser; resolves whether that worked (exit 0, or still running after `waitMs`). */
export function openBrowser(url: string, platform: NodeJS.Platform = process.platform, waitMs = 5000): Promise<boolean> {
  const cmd = browserCommand(url, platform);
  if (!cmd) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    // Not unref'd: it keeps the process alive until the answer is known. A
    // second start (finding 25) has nothing else on its event loop — with an
    // unref'd timer and child, Node left `await openBrowser()` unfinished and
    // exited 0 before the child's exit event (found by finding 30's e2e).
    let timer: NodeJS.Timeout | undefined;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(ok);
    };
    try {
      const child = spawn(cmd.command, cmd.args, { stdio: "ignore", detached: platform !== "win32", windowsHide: true });
      child.once("error", () => done(false));
      child.once("exit", (code) => done(code === 0));
      // the browser may live on (rundll32 / xdg-open of a browser not yet running): never wait for it beyond `waitMs`
      child.unref();
      timer = setTimeout(() => done(true), waitMs);
    } catch {
      done(false);
    }
  });
}
