import "dotenv/config";
import { describe, test, expect, beforeAll, afterAll, afterEach } from "vitest";
import { createServer, type Server } from "node:http";
import { AddressInfo } from "node:net";
import { db } from "@/lib/db";
import { bulkInsertRatingEntries } from "../bulk-insert";
import { buildPortalZip, SAMPLE_PORTAL_ZIP } from "./helpers/wertungsportal-zip";

/**
 * End-to-end exercise of the DWZ Wertungsportal REST transport.
 *
 * Since 2026-06 the DWZ-Liste API is PUBLIC (DSB announcement) — no OAuth2.
 * The unit suite (dwz-rest-sync.test.ts) injects a fake client and a mocked
 * db, so the only things it CAN'T prove are the genuinely integration-level
 * seams:
 *   - the real `DwzRestClient` over global `fetch` against live HTTP,
 *   - the anonymous binary ZIP download (`downloadZip`) — including that NO
 *     Authorization header leaks out (the stand-in rejects authenticated
 *     requests to pin the contract),
 *   - the DSB-format archive flowing through `sniffDwzListIdentity` /
 *     `parseDwzZipStream` into the real COPY-based `bulkInsertRatingEntries`
 *     and Postgres, read back through Prisma (incl. windows-1252 umlauts).
 *
 * This test wires all of those against a real in-process Wertungsportal
 * stand-in and a real database. It deliberately does NOT call `syncDwzViaRest`
 * (whose skip/resume/count/swap orchestration — including the global "delete
 * all other DWZ lists" swap — is fully covered by the unit suite): invoking
 * that swap here would delete the DWZ lists other integration files create in
 * parallel. Instead it inserts into its own list and cleans up only that list
 * by id, the same isolation discipline as bulk-insert.integration.test.ts.
 *
 * Skipped unless DATABASE_URL is set (same gate as the other integration
 * tests); run with `npm run test:integration`.
 */

const haveDb = Boolean(process.env.DATABASE_URL);

const DOWNLOAD_PATH = "/api/dwz/dwzliste/download/LV-0-dwzliste.zip";

// ── Fake Wertungsportal server ────────────────────────────────────────────
// Serves the public (unauthenticated) ZIP export. Requests that carry an
// Authorization header are rejected so a regression back to the retired
// OAuth2 transport fails loudly here instead of in production.

function startServer(zipBuffer: Buffer) {
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };

    if (req.headers.authorization) {
      json(400, { error: "unexpected_authorization_header" });
      return;
    }

    if (url.pathname === DOWNLOAD_PATH) {
      // The portal pins these via query params; assert they arrive.
      if (
        url.searchParams.get("charset") !== "windows-1252" ||
        url.searchParams.get("delimiter") !== ","
      ) {
        json(400, { error: "unexpected_params" });
        return;
      }
      res.writeHead(200, { "Content-Type": "application/zip" });
      res.end(zipBuffer);
      return;
    }

    json(404, { error: "not_found" });
  });

  server.listen(0);
  const port = (server.address() as AddressInfo).port;
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}/api`,
  };
}

describe.runIf(haveDb)("DWZ REST transport — end-to-end", () => {
  let handle: ReturnType<typeof startServer>;
  let listId: string;

  beforeAll(async () => {
    handle = startServer(await buildPortalZip(SAMPLE_PORTAL_ZIP));
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => handle.server.close(() => resolve()));
  });

  afterEach(async () => {
    if (listId) {
      await db.ratingList.delete({ where: { id: listId } }).catch(() => {});
    }
  });

  test("downloads the ZIP anonymously and COPY-inserts parsed rows", async () => {
    const { DwzRestClient } = await import("../dwz-rest-client");
    const { buildDwzDownloadPath } = await import("../dwz-rest-sync");
    const { sniffDwzListIdentity, parseDwzZipStream } = await import(
      "../dwz-parser"
    );

    const client = new DwzRestClient({ apiBaseUrl: handle.baseUrl });

    const buffer = await client.downloadZip(
      buildDwzDownloadPath("LV-0-dwzliste.zip"),
    );

    // The validity key survives the wire: max WocheLetztesRatingturnier.
    expect((await sniffDwzListIdentity(buffer)).validityPeriod).toBe("202519");

    const created = await db.ratingList.create({
      data: {
        type: "DWZ",
        validityPeriod: `rest-e2e-${Date.now()}`,
        playerCount: 0,
      },
    });
    listId = created.id;

    let total = 0;
    const { playerCount } = await parseDwzZipStream(buffer, async (batch) => {
      await bulkInsertRatingEntries(
        batch.map((e) => ({ ratingListId: created.id, ...e })),
      );
      total += batch.length;
    });
    expect(playerCount).toBe(3);
    expect(total).toBe(3);

    const entries = await db.ratingListEntry.findMany({
      where: { ratingListId: created.id },
      orderBy: { name: "asc" },
    });
    expect(entries.map((e) => e.name)).toEqual([
      "Müller,Hans", // windows-1252 ü decoded correctly end-to-end
      "Novak,Jan",
      "Schmidt,Petra",
    ]);

    const hans = entries.find((e) => e.name === "Müller,Hans")!;
    expect(hans).toMatchObject({
      rating: 2100,
      dwzIndex: 25,
      fideId: "4600001",
      title: "FM",
      nationalId: "C0327-014",
      pkz: "10103923",
      sex: "M",
      federation: "GER",
      birthDate: "1990",
      club: "SC Berlin",
    });

    const petra = entries.find((e) => e.name === "Schmidt,Petra")!;
    expect(petra.rating).toBe(1850);
    expect(petra.sex).toBe("F");
  });
});
