/* eslint-disable @typescript-eslint/no-require-imports -- plain CommonJS, run by node.exe in the Windows guest */
// Stand-in for the real program: HTTP server + child process + log file.
// usage: node server.js <port> <host> <logfile>
const http = require("http"), fs = require("fs"), cp = require("child_process");
const [port = "3000", host = "0.0.0.0", logFile = "C:\\op-test\\server.log"] = process.argv.slice(2);
const log = (m) => fs.appendFileSync(logFile, `${new Date().toISOString()} ${m}\n`);
function session(pid) {
  try { return cp.execFileSync("tasklist.exe", ["/fi", `PID eq ${pid}`, "/fo", "csv", "/nh"]).toString().trim(); }
  catch (e) { return String(e); }
}
http.createServer((req, res) => {
  let child, err = null;
  try { child = cp.spawnSync("cmd.exe", ["/c", "echo child-ok & whoami"], { encoding: "utf8" }); }
  catch (e) { err = String(e); }
  const body = { ok: true, url: req.url, pid: process.pid, node: process.version,
    session: session(process.pid), child: child && { status: child.status, out: child.stdout.trim(), pid: child.pid }, err };
  log(`request ${req.url} from ${req.socket.remoteAddress} -> child ${child && child.status}`);
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(body, null, 1));
}).listen(Number(port), host, () => log(`listening on ${host}:${port} pid ${process.pid}`));
