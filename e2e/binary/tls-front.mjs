#!/usr/bin/env node
// A TLS front for the hosted test server (finding 76, Windows binary sync e2e).
// The guest reaches the host only at 10.0.2.2 (QEMU user networking), which is
// not loopback, so the binary's sync client insists on https. This makes a
// throwaway CA and a server certificate (SAN IP:10.0.2.2, 127.0.0.1) in <dir>
// with openssl, then proxies https://127.0.0.1:<port> to <target> (plain http
// on the host's loopback). The guest trusts the CA through NODE_EXTRA_CA_CERTS.
//
//   node e2e/binary/tls-front.mjs <dir> <port> <target url>
// Prints "tls-front ready" once listening. Test use only; nothing persists
// outside <dir>.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";

const [dir, portArg, targetArg] = process.argv.slice(2);
if (!dir || !portArg || !targetArg) {
  console.error("usage: tls-front.mjs <dir> <port> <target url>");
  process.exit(2);
}
const target = new URL(targetArg);
const f = (n) => path.join(dir, n);
const ssl = (...args) => execFileSync("openssl", args, { stdio: ["ignore", "ignore", "pipe"] });

ssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=OpenPairing e2e test CA", "-keyout", f("ca.key"), "-out", f("ca.pem"),
  "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign");
ssl("req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=10.0.2.2", "-keyout", f("server.key"), "-out", f("server.csr"));
writeFileSync(f("ext.cnf"), "subjectAltName=IP:10.0.2.2,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n");
ssl("x509", "-req", "-in", f("server.csr"), "-CA", f("ca.pem"), "-CAkey", f("ca.key"), "-CAcreateserial", "-days", "2", "-extfile", f("ext.cnf"), "-out", f("server.pem"));

const server = https.createServer({ key: readFileSync(f("server.key")), cert: readFileSync(f("server.pem")) }, (req, res) => {
  const up = http.request(
    { host: target.hostname, port: target.port, method: req.method, path: req.url, headers: { ...req.headers, host: target.host } },
    (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    },
  );
  up.on("error", (e) => {
    res.writeHead(502, { "content-type": "text/plain" });
    res.end(`tls-front: ${e.message}`);
  });
  req.pipe(up);
});
server.listen(Number(portArg), "127.0.0.1", () => console.log(`tls-front ready https://127.0.0.1:${portArg} -> ${target.origin}`));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => server.close(() => process.exit(0)));
