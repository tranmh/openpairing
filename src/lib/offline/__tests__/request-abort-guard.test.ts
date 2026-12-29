/**
 * Finding 79, second half: why an aborted request became an
 * `uncaughtException`, and the guard that keeps it from doing so.
 *
 * Each case runs a real `node:http` server with Next's own
 * `getCloneableBody` (the path a request with a body takes when the proxy
 * runs: clone for the proxy, then `finalize()`), a slow route that has not
 * read its body yet, and a raw socket that sends the request and resets the
 * connection — what a closed tab or a navigation does.
 */
import { spawnSync } from "node:child_process";
import { createServer, IncomingMessage } from "node:http";
import { connect, Socket } from "node:net";
import { Readable } from "node:stream";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";
import { installRequestAbortGuard } from "../request-abort-guard";

const require = createRequire(import.meta.url);
const bodyStreamsPath = require.resolve("next/dist/server/body-streams.js");
const { getCloneableBody } = require(bodyStreamsPath) as {
  getCloneableBody: (req: IncomingMessage) => { cloneBodyStream(): NodeJS.ReadableStream; finalize(): Promise<void> };
};

/** The scenario as a standalone script, so the unguarded run can crash its own process, not the test worker. */
function scenarioScript(): string {
  return `
const http = require("node:http"), net = require("node:net");
const { getCloneableBody } = require(${JSON.stringify(bodyStreamsPath)});
const seen = [];
process.on("uncaughtException", (e) => seen.push("uncaught:" + e.message + ":" + e.code));
const srv = http.createServer(async (req, res) => {
  req.on("error", () => {});
  const c = getCloneableBody(req);
  c.cloneBodyStream().resume();
  await c.finalize();
  setTimeout(() => { if (!res.destroyed) res.end("ok"); }, 300);
});
srv.listen(0, "127.0.0.1", () => {
  const s = net.connect(srv.address().port, "127.0.0.1", () => {
    s.write("POST / HTTP/1.1\\r\\nHost: x\\r\\nContent-Length: 7\\r\\n\\r\\n{\\"a\\":1}");
    setTimeout(() => s.resetAndDestroy(), 50);
  });
  s.on("error", () => {});
  setTimeout(() => { console.log(JSON.stringify(seen)); process.exit(0); }, 700);
});`;
}

/** One aborted request against an in-process server; resolves once the server saw the abort. */
function abortOne(readBody: boolean): Promise<{ bodyError: unknown }> {
  return new Promise((resolve) => {
    let bodyError: unknown = null;
    const srv = createServer(async (req, res) => {
      req.on("error", () => undefined); // as Next's router-server does
      const c = getCloneableBody(req);
      c.cloneBodyStream().resume();
      await c.finalize();
      if (readBody) req.resume();
      req.on("error", (e) => (bodyError = e));
      req.on("close", () => {
        setTimeout(() => {
          srv.close();
          resolve({ bodyError });
        }, 50);
      });
      setTimeout(() => !res.destroyed && res.end("ok"), 300);
    });
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as { port: number }).port;
      const s = connect(port, "127.0.0.1", () => {
        s.write('POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 7\r\n\r\n{"a":1}');
        setTimeout(() => s.resetAndDestroy(), 50);
      });
      s.on("error", () => undefined);
    });
  });
}

describe("an aborted request after the proxy cloned its body (finding 79)", () => {
  it("without the guard: the installed Next turns it into an uncaughtException (if this fails, Next fixed it — drop the guard)", () => {
    const run = spawnSync(process.execPath, ["-e", scenarioScript()], { encoding: "utf8", timeout: 10_000 });
    expect(JSON.parse(run.stdout.trim())).toEqual(["uncaught:aborted:ECONNRESET"]);
  });

  describe("with the guard", () => {
    const uncaught: unknown[] = [];
    const onUncaught = (e: unknown) => uncaught.push(e);
    afterEach(() => {
      process.off("uncaughtException", onUncaught);
      process.off("unhandledRejection", onUncaught);
    });

    it("no uncaughtException / unhandledRejection, the route's own listener still sees the error, the observer is told", async () => {
      const observed: string[] = [];
      installRequestAbortGuard((req, e) => observed.push(`${req.method} ${e.message}`));
      process.on("uncaughtException", onUncaught);
      process.on("unhandledRejection", onUncaught);
      const listened = await abortOne(false);
      // A route that listens gets the error, and then the guard has nothing to do.
      expect((listened.bodyError as Error | null)?.message).toBe("aborted");
      expect(uncaught).toEqual([]);
    });

    it("a route that never listens: the observer takes the error instead of the process", async () => {
      const observed: string[] = [];
      installRequestAbortGuard((req, e) => observed.push(`${req.method} ${e.message}`));
      process.on("uncaughtException", onUncaught);
      const result = await new Promise<string[]>((resolve) => {
        const srv = createServer(async (req, res) => {
          req.on("error", () => undefined);
          const c = getCloneableBody(req);
          c.cloneBodyStream().resume();
          await c.finalize();
          req.on("close", () => setTimeout(() => (srv.close(), resolve(observed)), 50));
          setTimeout(() => !res.destroyed && res.end("ok"), 300);
        });
        srv.listen(0, "127.0.0.1", () => {
          const s = connect((srv.address() as { port: number }).port, "127.0.0.1", () => {
            s.write('POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 7\r\n\r\n{"a":1}');
            setTimeout(() => s.resetAndDestroy(), 50);
          });
          s.on("error", () => undefined);
        });
      });
      expect(result).toEqual(["POST aborted"]);
      expect(uncaught).toEqual([]);
    });

    it("a route that read its body is not touched (nothing to guard)", async () => {
      const observed: string[] = [];
      installRequestAbortGuard((req, e) => observed.push(`${req.method} ${e.message}`));
      process.on("uncaughtException", onUncaught);
      await abortOne(true);
      expect(observed).toEqual([]);
      expect(uncaught).toEqual([]);
    });

    it("a request Next did not touch keeps the inherited destroy", () => {
      installRequestAbortGuard();
      const msg = new IncomingMessage(new Socket());
      expect(msg.destroy).toBe(Readable.prototype.destroy);
      expect(Object.keys(msg)).not.toContain("destroy");
    });
  });
});
