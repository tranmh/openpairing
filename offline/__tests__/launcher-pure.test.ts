/**
 * The pure parts of the offline binary's launcher: command line, where the
 * files go, the server's environment, the browser command, the texts, the
 * health wait, the port search, the rotated log.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "../launcher/args";
import { browserCommand } from "../launcher/browser";
import { waitForHealth } from "../launcher/health";
import { appDirName, launcherLayout, obsoleteAppEntries, resolveHome } from "../launcher/home";
import { RotatingLog } from "../launcher/log-file";
import { detectLang, EXIT, helpText, langOfLocale, MESSAGES, messages, startErrorText } from "../launcher/messages";
import { findFreePort } from "../launcher/port";
import { buildServerEnv, enginePaths } from "../launcher/server-env";
import { isStopMessage } from "../launcher/server-mode";
import { offlineDataLayout } from "../../src/lib/offline/paths";

describe("parseArgs", () => {
  it("defaults: start, open the browser", () => {
    expect(parseArgs([])).toEqual({ command: "run", openBrowser: true, stop: false });
  });
  it("reads every option, in both spellings", () => {
    expect(parseArgs(["--data-dir", "/d", "--port", "3100", "--no-browser"])).toEqual({
      command: "run",
      dataDir: "/d",
      port: 3100,
      openBrowser: false,
      stop: false,
    });
    expect(parseArgs(["--data-dir=/x y", "--port=4000", "--stop"])).toMatchObject({ dataDir: "/x y", port: 4000, stop: true });
  });
  it("help and version win", () => {
    expect(parseArgs(["--port", "3100", "--help"])).toEqual({ command: "help" });
    expect(parseArgs(["/?"])).toEqual({ command: "help" });
    expect(parseArgs(["--version"])).toEqual({ command: "version" });
  });
  it.each([
    [["--port"], "--port needs a number", "--port braucht eine Zahl"],
    [["--port", "abc"], '--port: "abc" is not a number', "--port: „abc“ ist keine Zahl"],
    [["--port", "80"], "--port: 80 is outside 1024–65535", "--port: 80 liegt außerhalb von 1024–65535"],
    [["--port", "70000"], "--port: 70000 is outside 1024–65535", "--port: 70000 liegt außerhalb von 1024–65535"],
    [["--data-dir"], "--data-dir needs a directory", "--data-dir braucht einen Ordner"],
    [["--lang", "fr"], '--lang: "fr" is neither de nor en', "--lang: „fr“ ist weder de noch en"],
    [["--lang"], "--lang needs de or en", "--lang braucht de oder en"],
    [["--frobnicate"], 'unknown argument "--frobnicate" (see --help)', "unbekanntes Argument „--frobnicate“ (siehe --help)"],
  ])("refuses %j, in words of both languages", (argv, en, de) => {
    const parsed = parseArgs(argv);
    expect(parsed.command).toBe("error");
    if (parsed.command !== "error") return;
    expect(messages("en").usage(parsed.error)).toBe(en);
    expect(messages("de").usage(parsed.error)).toBe(de);
  });
  it("--lang de|en anywhere, also for --help and the errors", () => {
    expect(parseArgs(["--lang", "de"])).toEqual({ command: "run", openBrowser: true, stop: false, lang: "de" });
    expect(parseArgs(["--help", "--lang=en"])).toEqual({ command: "help", lang: "en" });
    expect(parseArgs(["--lang", "de", "--frobnicate"])).toMatchObject({ command: "error", lang: "de" });
  });
});

describe("resolveHome / launcherLayout", () => {
  it("Linux: XDG_DATA_HOME, else ~/.local/share; a relative XDG_DATA_HOME is ignored", () => {
    expect(resolveHome({ env: {}, platform: "linux", homedir: "/home/a" })).toBe("/home/a/.local/share/openpairing");
    expect(resolveHome({ env: { XDG_DATA_HOME: "/x" }, platform: "linux", homedir: "/home/a" })).toBe("/x/openpairing");
    expect(resolveHome({ env: { XDG_DATA_HOME: "rel" }, platform: "linux", homedir: "/home/a" })).toBe("/home/a/.local/share/openpairing");
  });
  it("Windows: %LOCALAPPDATA%\\OpenPairing, else the profile's AppData\\Local", () => {
    expect(resolveHome({ env: { LOCALAPPDATA: "C:\\Users\\Jürgen Müller\\AppData\\Local" }, platform: "win32", homedir: "C:\\Users\\x" })).toBe(
      "C:\\Users\\Jürgen Müller\\AppData\\Local\\OpenPairing",
    );
    expect(resolveHome({ env: {}, platform: "win32", homedir: "C:\\Users\\x" })).toBe("C:\\Users\\x\\AppData\\Local\\OpenPairing");
  });
  it("OPENPAIRING_HOME overrides both", () => {
    expect(resolveHome({ env: { OPENPAIRING_HOME: "/srv/op", XDG_DATA_HOME: "/x" }, platform: "linux", homedir: "/h" })).toBe("/srv/op");
  });
  it("lays out app and data; logs, tmp and the lock live in the data directory — --data-dir moves all four (finding 27)", () => {
    expect(launcherLayout("/h", "1.0.0-abc", "linux")).toEqual({
      home: "/h",
      appDir: "/h/app-1.0.0-abc",
      dataDir: "/h/data",
      logsDir: "/h/data/logs",
      tmpDir: "/h/data/tmp",
      lockFile: "/h/data/openpairing.lock",
    });
    expect(launcherLayout("/h", "1", "linux", "/elsewhere")).toEqual({
      home: "/h",
      appDir: "/h/app-1",
      dataDir: "/elsewhere",
      logsDir: "/elsewhere/logs",
      tmpDir: "/elsewhere/tmp",
      lockFile: "/elsewhere/openpairing.lock",
    });
  });
  it("the launcher's logs and tmp are the server's data layout's (src/lib/offline/paths.ts)", () => {
    const l = launcherLayout("/h", "1", "linux", "/d/op");
    const server = offlineDataLayout({ OPENPAIRING_DATA_DIR: l.dataDir }, "/");
    expect({ logs: server.logs, tmp: server.tmp }).toEqual({ logs: l.logsDir, tmp: l.tmpDir });
  });
  it("obsolete app entries: older versions and leftovers, never the current version or data", () => {
    expect(obsoleteAppEntries(["data", "logs", "app-1", "app-2", "app-2.partial-12-ab", "app-1.stale-cd", "tmp"], "2")).toEqual([
      "app-1",
      "app-1.stale-cd",
      "app-2.partial-12-ab",
    ]);
    expect(appDirName("2")).toBe("app-2");
  });
});

describe("buildServerEnv", () => {
  const hosted = {
    DATABASE_URL: "postgresql://u:p@db/x",
    SMTP_HOST: "smtp.example.org",
    SMTP_PASS: "secret",
    S3_ENDPOINT: "https://s3",
    S3_SECRET_ACCESS_KEY: "k",
    VAPID_PRIVATE_KEY: "v",
    NEXT_PUBLIC_UMAMI_WEBSITE_ID: "u",
    AUTH_SECRET: "from-the-shell",
    NODE_OPTIONS: "--inspect",
    OPENPAIRING_PGLITE_SOCKET_PORT: "55432",
    database_url: "lower-case too",
    PORT: "9999",
  };
  const env = buildServerEnv({
    parent: { ...hosted, PATH: "/usr/bin", LANG: "de_DE.UTF-8", LC_TIME: "de_DE.UTF-8", HOME: "/home/a", TZ: "Europe/Berlin" },
    platform: "linux",
    appDir: "/h/app-1",
    dataDir: "/h/data",
    tmpDir: "/h/tmp",
    port: 3001,
  });

  it("passes nothing hosted through, whatever the shell has set", () => {
    for (const name of Object.keys(hosted)) if (name !== "PORT") expect(env[name], name).toBeUndefined();
  });
  it("keeps the operating system's variables", () => {
    expect(env).toMatchObject({ PATH: "/usr/bin", LANG: "de_DE.UTF-8", LC_TIME: "de_DE.UTF-8", HOME: "/home/a", TZ: "Europe/Berlin" });
  });
  it("sets the offline profile, loopback, the engines, the Java runtime and the temporary directory", () => {
    expect(env).toMatchObject({
      NODE_ENV: "production",
      OPENPAIRING_PROFILE: "offline",
      OPENPAIRING_LAUNCHER: "1",
      OPENPAIRING_DATA_DIR: "/h/data",
      OPENPAIRING_MIGRATIONS_DIR: "/h/app-1/prisma/migrations",
      PORT: "3001",
      HOSTNAME: "127.0.0.1",
      NEXTAUTH_URL: "http://127.0.0.1:3001",
      BBP_PAIRINGS_PATH: "/h/app-1/engines/bbpPairings",
      JAVAFO_PATH: "/h/app-1/engines/javafo.jar",
      JAVA_PATH: "/h/app-1/jre/bin/java",
      NEXT_MANUAL_SIG_HANDLE: "true",
      TMPDIR: "/h/tmp",
    });
  });
  it("Windows: case-insensitive passthrough, .exe engines, TEMP / TMP", () => {
    const win = buildServerEnv({
      parent: { Path: "C:\\Windows", SystemRoot: "C:\\Windows", LOCALAPPDATA: "C:\\L", Database_Url: "x" },
      platform: "win32",
      appDir: "C:\\L\\OpenPairing\\app-1",
      dataDir: "C:\\L\\OpenPairing\\data",
      tmpDir: "C:\\L\\OpenPairing\\tmp",
      port: 3000,
    });
    expect(win).toMatchObject({ Path: "C:\\Windows", SystemRoot: "C:\\Windows", TEMP: "C:\\L\\OpenPairing\\tmp", TMP: "C:\\L\\OpenPairing\\tmp" });
    expect(win.Database_Url).toBeUndefined();
    expect(win.JAVA_PATH).toBe("C:\\L\\OpenPairing\\app-1\\jre\\bin\\java.exe");
    expect(enginePaths("C:\\a", "win32").bbpPairings).toBe("C:\\a\\engines\\bbpPairings.exe");
  });
});

describe("browserCommand", () => {
  const link = "http://127.0.0.1:3000/api/auth/email-link/verify?token=t&next=%2Ftournaments";
  it("Windows: rundll32 with the link as one argument (no shell: the & stays in the URL)", () => {
    expect(browserCommand(link, "win32")).toEqual({ command: "rundll32.exe", args: ["url.dll,FileProtocolHandler", link] });
  });
  it("Linux: xdg-open", () => {
    expect(browserCommand(link, "linux")).toEqual({ command: "xdg-open", args: [link] });
  });
  it("only http(s) addresses", () => {
    expect(browserCommand("file:///etc/passwd", "linux")).toBeNull();
    expect(browserCommand("calc.exe", "win32")).toBeNull();
  });
});

describe("texts", () => {
  it("help lists the options, the exit codes and where the licences and logs are — in both languages", () => {
    const text = helpText("1.2.3-abc", "/h/app-1.2.3-abc/licenses");
    for (const s of ["--data-dir", "--port", "--no-browser", "--lang", "--stop", "--version", "22 data from a newer version", "/h/app-1.2.3-abc/licenses", "AGPL", "Logs: <data dir>/logs", "JaVaFo — rrweb.org/javafo"]) {
      expect(text).toContain(s);
    }
    const de = helpText("1.2.3-abc", "/h/app-1.2.3-abc/licenses", "de");
    for (const s of ["--data-dir", "--lang", "22 Daten einer neueren Version", "/h/app-1.2.3-abc/licenses", "AGPL", "Protokolle: <Datenordner>/logs", "JaVaFo — rrweb.org/javafo", "Aufruf"]) {
      expect(de).toContain(s);
    }
  });
  it("the two catalogues have the same keys, and every text differs between them where it is not a name or a number", () => {
    expect(Object.keys(MESSAGES.de).sort()).toEqual(Object.keys(MESSAGES.en).sort());
    const sameOnPurpose = new Set(["banner"]);
    for (const key of Object.keys(MESSAGES.en) as (keyof typeof MESSAGES.en)[]) {
      const en = MESSAGES.en[key];
      const de = MESSAGES.de[key];
      expect(typeof de, key).toBe(typeof en);
      if (typeof en === "string") {
        if (!sameOnPurpose.has(key)) expect(de, key).not.toBe(en);
      } else {
        expect((de as (...a: unknown[]) => unknown).length, key).toBe((en as (...a: unknown[]) => unknown).length);
      }
    }
    expect(MESSAGES.de.runningAt("http://x")).toBe("Läuft unter http://x");
  });
  it("JaVaFo is spelled JaVaFo in every launcher text", () => {
    for (const lang of ["de", "en"] as const) {
      const all = Object.values(MESSAGES[lang]).map((v) => (typeof v === "string" ? v : String((v as (...a: string[]) => unknown)("x", "y", "z", "w")))).join("\n");
      const help = MESSAGES[lang].help("1", "/l");
      expect(`${all}\n${help}`).not.toMatch(/\b(?!JaVaFo\b|javafo\b|JAVAFO\b)[Jj][Aa][Vv][Aa][Ff][Oo]\b/);
    }
  });
  it("a start error in German", () => {
    const { text, code } = startErrorText({ code: "UNKNOWN_MIGRATION_IN_DATABASE", migrations: ["m1"], message: "" }, "1.0", "/d", "de");
    expect(code).toBe(EXIT.DATA_TOO_NEW);
    expect(text).toContain("neueren OpenPairing-Version als dieser (1.0)");
    expect(text).toContain("m1");
  });
  it("a newer database is refused in words, with its own exit code", () => {
    const { text, code } = startErrorText(
      { code: "UNKNOWN_MIGRATION_IN_DATABASE", migrations: ["29991231000000_x"], message: "" },
      "1.0.0-abc",
      "/h/data",
    );
    expect(code).toBe(EXIT.DATA_TOO_NEW);
    expect(text).toContain("written by a newer version of OpenPairing than this one (1.0.0-abc)");
    expect(text).toContain("29991231000000_x");
  });
  it("failed migrations and other start errors", () => {
    expect(startErrorText({ code: "FAILED_MIGRATION_IN_DATABASE", migrations: ["m"], message: "" }, "1", "/d").code).toBe(EXIT.MIGRATION_FAILED);
    expect(startErrorText({ code: "MIGRATION_FAILED", migrations: ["m"], message: "boom" }, "1", "/d").code).toBe(EXIT.MIGRATION_FAILED);
    expect(startErrorText({ code: "START_FAILED", message: "disk full" }, "1", "/d")).toMatchObject({ code: EXIT.SERVER_FAILED });
  });
});

describe("waitForHealth", () => {
  it("healthy once the check answers", async () => {
    let n = 0;
    expect(await waitForHealth(1, "h", () => false, { intervalMs: 1, check: async () => ++n >= 3 })).toBe("healthy");
  });
  it("stops when told (server exited / start error)", async () => {
    expect(await waitForHealth(1, "h", () => true, { intervalMs: 1, check: async () => false })).toBe("stopped");
  });
  it("times out", async () => {
    expect(await waitForHealth(1, "h", () => false, { timeoutMs: 20, intervalMs: 5, check: async () => false })).toBe("timeout");
  });
});

describe("findFreePort", () => {
  it("skips a taken port; strict mode answers null for it", async () => {
    const server = net.createServer();
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const taken = (server.address() as net.AddressInfo).port;
    try {
      const next = await findFreePort(taken, "127.0.0.1");
      expect(next).not.toBe(taken);
      expect(next).toBeGreaterThan(taken);
      expect(await findFreePort(taken, "127.0.0.1", { strict: true })).toBeNull();
    } finally {
      server.close();
    }
  });
  it("searches at most `span` ports", async () => {
    expect(await findFreePort(5000, "h", { span: 3, isFree: async () => false })).toBeNull();
  });
});

describe("RotatingLog", () => {
  it("rotates by size and keeps `keep` older files", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "op-log-"));
    try {
      const log = new RotatingLog(dir, "server", 100, 2);
      for (let i = 0; i < 10; i += 1) log.write(`${String(i).repeat(60)}\n`);
      log.close();
      expect(readdirSync(dir).sort()).toEqual(["server.1.log", "server.2.log", "server.log"]);
      expect(readFileSync(path.join(dir, "server.log"), "utf8")).toBe(`${"9".repeat(60)}\n`);
      expect(readFileSync(path.join(dir, "server.1.log"), "utf8")).toBe(`${"8".repeat(60)}\n`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("isStopMessage", () => {
  it("only the launcher's stop message", () => {
    expect(isStopMessage({ type: "stop" })).toBe(true);
    expect(isStopMessage({ type: "other" })).toBe(false);
    expect(isStopMessage("stop")).toBe(false);
    expect(isStopMessage(null)).toBe(false);
  });
});

describe("detectLang (finding 29)", () => {
  it("--lang wins; then LC_ALL, LC_MESSAGES, LANG in that order; then ICU's locale; else English", () => {
    expect(detectLang({ explicit: "en", env: { LANG: "de_DE.UTF-8" } })).toBe("en");
    expect(detectLang({ env: { LANG: "de_DE.UTF-8" } })).toBe("de");
    expect(detectLang({ env: { LC_ALL: "C", LANG: "de_DE.UTF-8" } })).toBe("en");
    expect(detectLang({ env: { LC_MESSAGES: "de_AT.UTF-8", LANG: "en_US.UTF-8" } })).toBe("de");
    expect(detectLang({ env: { LC_ALL: "", LC_MESSAGES: "", LANG: "" }, intlLocale: "de-DE" })).toBe("de");
    expect(detectLang({ env: {}, intlLocale: "de-CH" })).toBe("de");
    expect(detectLang({ env: {}, intlLocale: "fr-FR" })).toBe("en");
    expect(detectLang({ env: {} })).toBe("en");
  });
  it("reads the language of a locale name", () => {
    expect(langOfLocale("de")).toBe("de");
    expect(langOfLocale("de_DE@euro")).toBe("de");
    expect(langOfLocale("de-LI")).toBe("de");
    expect(langOfLocale("dev")).toBe("en");
    expect(langOfLocale("POSIX")).toBe("en");
    expect(langOfLocale("  ")).toBeNull();
  });
});
