"""Bot summary of the Caddy access log, run ON PROD by scripts/traffic-report.sh --bots.

Reads the JSON access log (current + rotated .gz) of the caddy_logs volume and
prints plain text: request rate, top user agents, paths, countries, the share
of client IPs that sent a single request (a residential-proxy scraper's mark),
render seconds per path and the requests per hour. Only the summary leaves the
box. Standard library only (prod has python3, no jq).

Usage (prod): python3 - [hours] < traffic-bots.py   (hours: only the last N; default all)
"""

import glob
import gzip
import json
import sys
import time
from collections import Counter

LOG_DIR = "/var/lib/docker/volumes/swiss-manager_caddy_logs/_data/"
HOURS = float(sys.argv[1]) if len(sys.argv) > 1 else None
SINCE = time.time() - HOURS * 3600 if HOURS else 0


def header(h, k):
    v = h.get(k)
    return v[0] if v else ""


def path_group(p):
    if p.startswith("/_next/"):
        return "/_next/*"
    return "/".join(p.split("/")[:4])


def main():
    files = sorted(glob.glob(LOG_DIR + "access-*.log.gz")) + [LOG_DIR + "access.log"]
    n = 0
    t_min, t_max = float("inf"), 0.0
    ua, paths, country, status, per_ip, hours = Counter(), Counter(), Counter(), Counter(), Counter(), Counter()
    secs = Counter()
    for f in files:
        opener = gzip.open if f.endswith(".gz") else open
        try:
            fh = opener(f, "rt", errors="replace")
        except FileNotFoundError:
            continue
        with fh:
            for line in fh:
                try:
                    r = json.loads(line)
                except ValueError:
                    continue
                ts = r.get("ts", 0)
                if ts < SINCE:
                    continue
                q = r.get("request", {})
                h = q.get("headers", {})
                p = q.get("uri", "").split("?")[0]
                n += 1
                t_min, t_max = min(t_min, ts), max(t_max, ts)
                g = path_group(p)
                ua[header(h, "User-Agent")[:100]] += 1
                paths[g] += 1
                secs[g] += r.get("duration", 0)
                country[header(h, "Cf-Ipcountry")] += 1
                status[r.get("status")] += 1
                per_ip[header(h, "Cf-Connecting-Ip") or q.get("client_ip", "")] += 1
                hours[time.strftime("%m-%d %H:00", time.gmtime(ts))] += 1
    if not n:
        print("no requests in the window")
        return
    span = max(t_max - t_min, 1)
    single = sum(1 for c in per_ip.values() if c == 1)
    print(f"{n} requests in {span / 3600:.1f} h = {n / span:.2f} req/s (UTC {time.strftime('%Y-%m-%d %H:%M', time.gmtime(t_min))} .. {time.strftime('%H:%M', time.gmtime(t_max))})")
    print(f"{len(per_ip)} client IPs, {single} of them sent exactly one request ({single / n:.0%} of all requests)")

    def show(title, counter, k=20, fmt=lambda v: f"{v:8d}"):
        print(f"\n== {title}")
        for key, v in counter.most_common(k):
            print(f"{fmt(v)}  {key}")

    show("user agents", ua, 25)
    show("paths", paths, 25)
    show("render seconds by path", secs, 15, lambda v: f"{v:8.0f}s")
    show("countries (Cloudflare)", country, 15)
    show("status", status, 10)
    print("\n== requests per hour (UTC)")
    for hour in sorted(hours):
        print(f"{hours[hour]:8d}  {hour}")


main()
