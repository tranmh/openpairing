/**
 * "Export everything" (docs/plans/offline-single-binary.md, Phase 5 A): the
 * last-resort way out of the binary — one zip with every tournament's
 * backup JSON (the hosted `export/backup` builder, `buildBackupJson`, as it
 * is: each file imports on any OpenPairing through "Import backup", the
 * route `POST /api/tournaments/import`), the events (`events.json`: which
 * tournaments belong together; the hosted site has no event import — the
 * event is made again there and the imported tournaments attached), and
 * `manifest.json` (when, which version, which tournaments are demo data).
 *
 * Streamed: one tournament is read, serialized and deflated at a time and
 * written to the response; memory stays at one tournament whatever the
 * number of tournaments. The zip writer is the minimal one below (deflate
 * entries with a data descriptor, no zip64: a backup JSON of the ≤ 500-player
 * bound is a few MB, the archive far below 4 GB).
 */
import { crc32, deflateRawSync } from "node:zlib";
import { db } from "@/lib/db";
import { buildBackupJson } from "@/lib/backup";
import { readDemoDataRecord } from "./demo-data/store";

export const EXPORT_FORMAT = 1;

export interface ExportManifest {
  format: typeof EXPORT_FORMAT;
  kind: "openpairing-export-everything";
  createdAt: string;
  appVersion: string;
  tournaments: { file: string; id: string; name: string; eventId: string | null; demo: boolean }[];
  events: { id: string; name: string; publicSlug: string; demo: boolean }[];
}

/** `tournaments/003-Club_Championship_2026.json` — unique, sortable, a valid name on every system. */
export function tournamentFileName(index: number, name: string): string {
  const safe = name.normalize("NFKD").replace(/\p{M}+/gu, "").replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "tournament";
  return `tournaments/${String(index + 1).padStart(3, "0")}-${safe}.json`;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
  date?: Date;
}

function dosDateTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** A zip archive written entry by entry as the async source yields them. */
export function zipStream(entries: AsyncIterable<ZipEntry>): ReadableStream<Uint8Array> {
  const central: Buffer[] = [];
  let offset = 0;
  let count = 0;
  const iterator = entries[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await iterator.next();
      if (next.done) {
        const dir = Buffer.concat(central);
        const end = Buffer.alloc(22);
        end.writeUInt32LE(0x06054b50, 0);
        end.writeUInt16LE(count, 8);
        end.writeUInt16LE(count, 10);
        end.writeUInt32LE(dir.length, 12);
        end.writeUInt32LE(offset, 16);
        controller.enqueue(new Uint8Array(Buffer.concat([dir, end])));
        controller.close();
        return;
      }
      const { name, data, date = new Date() } = next.value;
      const nameBytes = Buffer.from(name, "utf8");
      const compressed = deflateRawSync(data);
      const crc = crc32(data);
      const { time, date: day } = dosDateTime(date);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4); // version needed
      local.writeUInt16LE(0x0800, 6); // UTF-8 names
      local.writeUInt16LE(8, 8); // deflate
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(day, 12);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(compressed.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(nameBytes.length, 26);
      const head = Buffer.alloc(46);
      head.writeUInt32LE(0x02014b50, 0);
      head.writeUInt16LE(20, 4);
      head.writeUInt16LE(20, 6);
      head.writeUInt16LE(0x0800, 8);
      head.writeUInt16LE(8, 10);
      head.writeUInt16LE(time, 12);
      head.writeUInt16LE(day, 14);
      head.writeUInt32LE(crc, 16);
      head.writeUInt32LE(compressed.length, 20);
      head.writeUInt32LE(data.length, 24);
      head.writeUInt16LE(nameBytes.length, 28);
      head.writeUInt32LE(offset, 42);
      central.push(head, nameBytes);
      const chunk = Buffer.concat([local, nameBytes, compressed]);
      offset += chunk.length;
      count += 1;
      if (count > 0xffff || offset > 0xffffffff) throw new Error("export too large for a zip without zip64");
      controller.enqueue(new Uint8Array(chunk));
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}

/** Every tournament (oldest first), the events, the manifest — as zip entries, one tournament at a time. */
export async function* exportEverythingEntries(appVersion: string, now = new Date()): AsyncGenerator<ZipEntry> {
  const demo = await readDemoDataRecord();
  const demoTournaments = new Set(demo?.rows.tournament ?? []);
  const demoEvents = new Set(demo?.rows.event ?? []);
  const tournaments = await db.tournament.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true, eventId: true } });
  const manifest: ExportManifest = {
    format: EXPORT_FORMAT,
    kind: "openpairing-export-everything",
    createdAt: now.toISOString(),
    appVersion,
    tournaments: [],
    events: [],
  };
  for (const [i, t] of tournaments.entries()) {
    const backup = await buildBackupJson(t.id);
    if (!backup) continue; // deleted meanwhile
    const file = tournamentFileName(i, t.name);
    manifest.tournaments.push({ file, id: t.id, name: t.name, eventId: t.eventId, demo: demoTournaments.has(t.id) });
    yield { name: file, data: Buffer.from(JSON.stringify(backup, null, 2)), date: now };
  }
  const events = await db.event.findMany({
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, name: true, publicSlug: true, description: true, location: true, dateFrom: true, dateTo: true, organizer: true, website: true, email: true },
  });
  manifest.events = events.map((e) => ({ id: e.id, name: e.name, publicSlug: e.publicSlug, demo: demoEvents.has(e.id) }));
  const byEvent = events.map((e) => ({ ...e, demo: demoEvents.has(e.id), tournaments: manifest.tournaments.filter((t) => t.eventId === e.id).map((t) => t.file) }));
  yield { name: "events.json", data: Buffer.from(JSON.stringify(byEvent, null, 2)), date: now };
  yield { name: "manifest.json", data: Buffer.from(JSON.stringify(manifest, null, 2)), date: now };
}
