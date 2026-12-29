/**
 * A fresh sign-in link while the server runs (finding 25): the hand-over
 * files of a request (handoff.ts) and the server's handler
 * (sign-in-requests.ts).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  clearHandoff,
  isSignInLinkRequestMessage,
  isSignInRequestId,
  requestedSignInLinkFile,
  signInRequestsDir,
  takeRequestedSignInLink,
  writeRequestedSignInLink,
  writeSignInLink,
  writeStartError,
} from "../handoff";
import { installSignInLinkRequests } from "../sign-in-requests";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "op-signin-req-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const ID = "0123456789abcdef0123456789abcdef";

describe("request ids and messages", () => {
  it("only random hex ids (safe in a file name)", () => {
    expect(isSignInRequestId(ID)).toBe(true);
    for (const bad of ["../../etc/passwd", "ABCDEF0123456789", "short", "", 42, null]) expect(isSignInRequestId(bad)).toBe(false);
    expect(() => requestedSignInLinkFile(dir, "../x")).toThrow();
  });
  it("the launcher's IPC message", () => {
    expect(isSignInLinkRequestMessage({ type: "sign-in-link", id: ID })).toBe(true);
    expect(isSignInLinkRequestMessage({ type: "sign-in-link", id: "../x" })).toBe(false);
    expect(isSignInLinkRequestMessage({ type: "stop" })).toBe(false);
  });
});

describe("the answer file", () => {
  it("a link: written owner-only, taken once, then gone", () => {
    expect(takeRequestedSignInLink(dir, ID)).toBeUndefined();
    writeRequestedSignInLink(dir, ID, "http://127.0.0.1:3000/api/auth/email-link/verify?token=t");
    if (process.platform !== "win32") expect(statSync(requestedSignInLinkFile(dir, ID)).mode & 0o777).toBe(0o600);
    expect(takeRequestedSignInLink(dir, ID)).toBe("http://127.0.0.1:3000/api/auth/email-link/verify?token=t");
    expect(takeRequestedSignInLink(dir, ID)).toBeUndefined();
  });
  it("none could be made: null, not 'still waiting'", () => {
    writeRequestedSignInLink(dir, ID, null);
    expect(takeRequestedSignInLink(dir, ID)).toBeNull();
  });
  it("clearHandoff leaves no link, request or start error behind", () => {
    writeSignInLink(dir, "http://x/1");
    writeRequestedSignInLink(dir, ID, "http://x/2");
    writeStartError(dir, { code: "START_FAILED", message: "m" });
    mkdirSync(signInRequestsDir(dir));
    writeFileSync(path.join(signInRequestsDir(dir), `${ID}.req`), "");
    writeFileSync(path.join(dir, "keep.txt"), "");
    clearHandoff(dir);
    expect(readdirSync(dir)).toEqual(["keep.txt"]);
  });
});

describe("installSignInLinkRequests", () => {
  function setup(mint: () => Promise<string | null>) {
    let handler: (m: unknown) => void = () => {};
    const written: [string, string | null][] = [];
    const logs: string[] = [];
    const drain = installSignInLinkRequests({ on: (h) => (handler = h), mint, write: (id, url) => void written.push([id, url]), log: (l) => void logs.push(l) });
    return { send: (m: unknown) => handler(m), drain, written, logs };
  }

  it("mints a link per request and writes it under the request's id, one after another", async () => {
    let n = 0;
    let running = 0;
    let overlap = false;
    const s = setup(async () => {
      running += 1;
      if (running > 1) overlap = true;
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
      return `http://127.0.0.1:3000/l/${++n}`;
    });
    const other = "fedcba9876543210fedcba9876543210";
    s.send({ type: "sign-in-link", id: ID });
    s.send({ type: "sign-in-link", id: other });
    s.send({ type: "stop" });
    s.send({ type: "sign-in-link", id: "../../x" });
    await s.drain();
    expect(s.written).toEqual([
      [ID, "http://127.0.0.1:3000/l/1"],
      [other, "http://127.0.0.1:3000/l/2"],
    ]);
    expect(overlap).toBe(false);
  });

  it("a failed mint still answers (empty), so the asker does not wait", async () => {
    const s = setup(async () => {
      throw new Error("db closed");
    });
    s.send({ type: "sign-in-link", id: ID });
    await s.drain();
    expect(s.written).toEqual([[ID, null]]);
    expect(s.logs.join("\n")).toContain("db closed");
  });
});

it("nothing else in the data directory is touched by a request round-trip", () => {
  writeRequestedSignInLink(dir, ID, "http://x");
  takeRequestedSignInLink(dir, ID);
  expect(existsSync(requestedSignInLinkFile(dir, ID))).toBe(false);
  expect(readdirSync(dir)).toEqual([]);
});
