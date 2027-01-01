// The local test version: the app in development mode on its own embedded
// database, without Docker and without any outside service.
//
//   npm run dev:local                      http://localhost:3000
//   npm run dev:local -- --port 3100       another port (the database takes port + 52000)
//   npm run dev:local -- --data <folder>   another database folder
//
// Never production data: DATABASE_URL is always set here to the embedded
// database, whatever the shell or a .env file says. Mails are not sent: they
// appear in this window, with their links. The data stays in `.local-dev/`
// (delete the folder to start again). Stop with Ctrl+C.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const option = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const port = Number(option("port") ?? 3000);
if (!Number.isInteger(port) || port < 1024 || port > 13000) {
  console.error("--port: a number from 1024 to 13000");
  process.exit(1);
}
const dbPort = port + 52000;
const dataDir = path.resolve(option("data") ?? path.join(project, ".local-dev", "db"));
const baseUrl = `http://localhost:${port}`;

// Two processes on one database folder would damage it: one lock port per folder.
const lockPort = 20000 + [...dataDir.toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 10000, 7);
await new Promise((resolve) => {
  const lock = net.createServer();
  lock.once("error", () => {
    console.error(`The local test version already runs on ${dataDir}.`);
    process.exit(1);
  });
  lock.listen(lockPort, "127.0.0.1", resolve);
});

mkdirSync(dataDir, { recursive: true });
const db = await PGlite.create(dataDir, { extensions: { pg_trgm } });

// One database session serves every connection. A statement travels as several
// messages (parse, bind, execute, sync), and the socket server only keeps a
// transaction together, not a statement: two requests at the same moment
// would mix theirs and fail. So a statement counts as unfinished work of its
// connection until its last message.
let statementOpen = false;
const oneStatementAtATime = new Proxy(db, {
  get(target, key) {
    if (key === "isInTransaction") return () => statementOpen || target.isInTransaction();
    if (key === "execProtocolRawStream")
      return (message, options) => {
        statementOpen = "PBDECH".includes(String.fromCharCode(message[0]));
        return target.execProtocolRawStream(message, options);
      };
    if (key === "exec")
      return (...args) => {
        statementOpen = false;
        return target.exec(...args);
      };
    const value = Reflect.get(target, key, target);
    return typeof value === "function" ? value.bind(target) : value;
  },
});
const server = new PGLiteSocketServer({ db: oneStatementAtATime, port: dbPort, host: "127.0.0.1", maxConnections: 50 });
await server.start();

const env = { ...process.env };
// Left over from a window of the offline version.
for (const key of Object.keys(env)) if (/^OPENPAIRING_|^NEXT_DIST_DIR$/.test(key)) delete env[key];
Object.assign(env, {
  NODE_ENV: "development",
  DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${dbPort}/postgres?sslmode=disable`,
  AUTH_SECRET: "local-test-version-only",
  AUTH_TRUST_HOST: "true",
  NEXTAUTH_URL: baseUrl,
  APP_URL: baseUrl,
  // Nothing leaves this machine: a set value, even an empty one, wins over .env.
  SMTP_HOST: "",
  EMAIL_DEV_LOG_LINKS: "1",
  ADMIN_NOTIFICATION_ENABLED: "false",
  STORAGE_DRIVER: "filesystem",
  STORAGE_DIR: path.join(path.dirname(dataDir), "storage"),
  VAPID_PUBLIC_KEY: "",
  VAPID_PRIVATE_KEY: "",
  VAPID_SUBJECT: "",
  DWZ_SYNC_ENABLED: "false",
  FIDE_SYNC_ENABLED: "false",
  INGEST_SYNC_ENABLED: "false",
  ROUND_SIMULATION: "on",
  NEXT_TELEMETRY_DISABLED: "1",
});

// The pairing program of `npm run install-bbp`: on Windows with its file extension.
const bbp = path.join(project, "bin", "bbpPairings-v6.0.0", "bbpPairings.exe");
if (!env.BBP_PAIRINGS_PATH && process.platform === "win32" && existsSync(bbp)) env.BBP_PAIRINGS_PATH = bbp;

const run = (args) =>
  new Promise((resolve) => spawn(process.execPath, args, { cwd: project, env, stdio: "inherit" }).on("exit", resolve));

let stopping = false;
let app;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  if (app && app.exitCode === null) app.kill();
  await server.stop().catch(() => {});
  await db.close().catch(() => {});
  process.exit(code);
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
// Written to disk every minute, in case the window is simply closed.
setInterval(() => {
  if (!stopping) db.exec("CHECKPOINT").catch(() => {});
}, 60_000).unref();

if ((await run(["node_modules/prisma/build/index.js", "migrate", "deploy"])) !== 0) {
  console.error("The migration of the local database failed.");
  await stop(1);
}
if (!process.argv.includes("--no-seed") && (await run(["--import", "tsx", "scripts/seed-test-accounts.ts"])) !== 0) {
  console.error("Creating the test accounts failed.");
  await stop(1);
}

console.log(`\nLocal test version: ${baseUrl}\nDatabase: ${dataDir}\n`);
app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(port), "-H", "127.0.0.1"], { cwd: project, env, stdio: "inherit" });
app.on("exit", (code) => stop(code ?? 0));
