/**
 * The launcher's command line (docs/plans/offline-single-binary.md, Phase 2).
 * Pure: argv in, a decision out. Errors are data (`UsageError`), put into
 * words in the console language by `messages.ts`.
 */
import type { Lang, UsageError } from "./messages";

export interface RunOptions {
  command: "run";
  dataDir?: string;
  port?: number;
  openBrowser: boolean;
  /** `--stop`: stop the instance running on the data directory instead of starting one. */
  stop: boolean;
  /** `--lang de|en`: the console language (else the system's). */
  lang?: Lang;
  /** `--no-hello`: no daily contact with openpairing.org (Phase 3c); absent = the app's own switch decides. */
  noHello?: true;
  /** `--lan` / `--no-lan`: listen for other devices on this network for this start (Phase 4); absent = the stored switch decides. */
  lan?: boolean;
}

export type ParsedArgs =
  | RunOptions
  | { command: "help"; lang?: Lang }
  | { command: "version" }
  | { command: "error"; error: UsageError; lang?: Lang };

function parsePort(raw: string | undefined): number | UsageError {
  if (raw === undefined || raw === "") return { key: "portNeedsNumber" };
  if (!/^\d+$/.test(raw)) return { key: "portNotNumber", raw };
  const port = Number(raw);
  if (port < 1024 || port > 65535) return { key: "portOutOfRange", port };
  return port;
}

/** `--lang`'s value wherever it stands (so `--help` and the errors are already in it). */
function langOf(argv: readonly string[]): Lang | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i] === "--lang" ? argv[i + 1] : argv[i].startsWith("--lang=") ? argv[i].slice("--lang=".length) : undefined;
    if (value === "de" || value === "en") return value;
  }
  return undefined;
}

/** Parses the arguments after the executable (`process.argv` without the runtime's own entries). */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const lang = langOf(argv);
  const run: RunOptions = { command: "run", openBrowser: true, stop: false, ...(lang ? { lang } : {}) };
  const error = (e: UsageError): ParsedArgs => ({ command: "error", error: e, ...(lang ? { lang } : {}) });
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const [flag, inline] = arg.startsWith("--") && arg.includes("=") ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)] : [arg, undefined];
    const value = () => (inline !== undefined ? inline : argv[++i]);
    switch (flag) {
      case "--help":
      case "-h":
      case "/?":
        return { command: "help", ...(lang ? { lang } : {}) };
      case "--version":
      case "-v":
        return { command: "version" };
      case "--stop":
        run.stop = true;
        break;
      case "--no-browser":
        run.openBrowser = false;
        break;
      case "--no-hello":
        run.noHello = true;
        break;
      case "--lan":
        run.lan = true;
        break;
      case "--no-lan":
        run.lan = false;
        break;
      case "--lang": {
        const v = value();
        if (v !== "de" && v !== "en") return error({ key: "langNeedsValue", ...(v === undefined || v === "" ? {} : { raw: v }) });
        break;
      }
      case "--data-dir": {
        const dir = value();
        if (!dir) return error({ key: "dataDirNeedsDir" });
        run.dataDir = dir;
        break;
      }
      case "--port": {
        const port = parsePort(value());
        if (typeof port !== "number") return error(port);
        run.port = port;
        break;
      }
      default:
        return error({ key: "unknownArgument", arg });
    }
  }
  return run;
}
