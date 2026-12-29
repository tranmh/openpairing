import { describe, it, expect, vi, beforeEach } from "vitest";

const mockConsume = vi.fn();
const mockCount = vi.fn();
const mockFindMany = vi.fn();

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...a: unknown[]) => mockConsume(...a),
}));
// Keep the real schema + where/orderBy builders; stub only the Prisma client.
vi.mock("@/lib/db", () => ({
  db: {
    rankingEntry: {
      count: (...a: unknown[]) => mockCount(...a),
      findMany: (...a: unknown[]) => mockFindMany(...a),
    },
  },
}));

import { GET as getJson } from "../players/rankings-export.json/route";
import { GET as getCsv } from "../players/rankings-export.csv/route";
import { RANKING_EXPORT_CAP } from "@/lib/rankings/ranking-export";

function req(path: string, qs = ""): Request {
  return new Request(`http://localhost/api/public/players/${path}${qs ? `?${qs}` : ""}`, {
    headers: { "x-forwarded-for": "9.9.9.9" },
  });
}

function entry(overrides: Record<string, unknown> = {}) {
  return {
    name: "Mustermann, Max",
    title: null,
    fideId: "12345678",
    dwz: 2105,
    fideStd: 2040,
    fideRapid: null,
    fideBlitz: null,
    birthYear: 1990,
    sex: "M",
    federation: "GER",
    club: "SC Beispiel",
    city: "Stuttgart",
    state: "Baden-Württemberg",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockConsume.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  mockCount.mockResolvedValue(1);
  mockFindMany.mockResolvedValue([entry()]);
});

describe("GET /api/public/players/rankings-export.json", () => {
  it("rate-limits per IP with a 429 before querying", async () => {
    mockConsume.mockResolvedValue({ allowed: false, retryAfterMs: 30_000 });
    const res = await getJson(req("rankings-export.json"));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect(mockFindMany).not.toHaveBeenCalled();
    expect(mockConsume).toHaveBeenCalledWith(
      "rankings-export:9.9.9.9",
      expect.any(Number),
      expect.any(Number),
    );
  });

  it("rejects an unknown rating type with 400", async () => {
    const res = await getJson(req("rankings-export.json", "type=FIDE_BULLET"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toHaveProperty("details");
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("rejects a malformed org code with 400", async () => {
    const res = await getJson(req("rankings-export.json", "lv=C0%2600"));
    expect(res.status).toBe(400);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("forwards lv/bezirk/verein/club filters into the Prisma where", async () => {
    await getJson(
      req(
        "rankings-export.json",
        "type=FIDE_STANDARD&lv=C00&bezirk=C03&verein=Turm&club=sc-beispiel&sex=F",
      ),
    );
    const { where } = mockFindMany.mock.calls[0]![0] as {
      where: Record<string, unknown>;
    };
    expect(where.lvCode).toBe("C00");
    expect(where.bezirkCode).toBe("C03");
    expect(where.club).toEqual({ contains: "Turm", mode: "insensitive" });
    expect(where.clubSlug).toBe("sc-beispiel");
    expect(where.sex).toBe("F");
    expect(where.fideStd).toEqual({ not: null });
    expect(where.active).toBe(true);
  });

  it("fetches cap+1 rows and never paginates", async () => {
    await getJson(req("rankings-export.json"));
    const args = mockFindMany.mock.calls[0]![0] as {
      take: number;
      skip?: number;
    };
    expect(args.take).toBe(RANKING_EXPORT_CAP + 1);
    expect(args.skip).toBeUndefined();
  });

  it("returns a forced-download envelope with cap/total/truncated metadata", async () => {
    mockCount.mockResolvedValue(2);
    mockFindMany.mockResolvedValue([entry(), entry({ name: "Beispiel, Berta", dwz: 1980 })]);
    const res = await getJson(req("rankings-export.json", "lv=C00"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="rankings.json"',
    );

    const body = await res.json();
    expect(body.kind).toBe("rankings");
    expect(body.filters.lv).toBe("C00");
    expect(body.filters.type).toBe("DWZ");
    expect(body.cap).toBe(RANKING_EXPORT_CAP);
    expect(body.total).toBe(2);
    expect(body.truncated).toBe(false);
    expect(body.capped).toBe(false);
    expect(body.count).toBe(2);
    expect(body.data[0]).toMatchObject({ rank: 1, name: "Mustermann, Max" });
    expect(body.data[1]).toMatchObject({ rank: 2, name: "Beispiel, Berta" });
  });

  it("marks the download truncated when more rows exist than the cap", async () => {
    mockCount.mockResolvedValue(RANKING_EXPORT_CAP + 250);
    mockFindMany.mockResolvedValue(
      Array.from({ length: RANKING_EXPORT_CAP + 1 }, (_, i) =>
        entry({ name: `Player ${i}` }),
      ),
    );
    const res = await getJson(req("rankings-export.json"));
    const body = await res.json();
    expect(body.count).toBe(RANKING_EXPORT_CAP);
    expect(body.data).toHaveLength(RANKING_EXPORT_CAP);
    expect(body.truncated).toBe(true);
    expect(body.capped).toBe(true);
    expect(body.total).toBe(RANKING_EXPORT_CAP + 250);
  });
});

describe("GET /api/public/players/rankings-export.csv", () => {
  it("shares the export rate-limit budget and 429s when exhausted", async () => {
    mockConsume.mockResolvedValue({ allowed: false, retryAfterMs: 5000 });
    const res = await getCsv(req("rankings-export.csv"));
    expect(res.status).toBe(429);
    expect(mockConsume).toHaveBeenCalledWith(
      "rankings-export:9.9.9.9",
      expect.any(Number),
      expect.any(Number),
    );
  });

  it("rejects invalid params with 400 (same schema as the JSON flavour)", async () => {
    const res = await getCsv(req("rankings-export.csv", "sex=X"));
    expect(res.status).toBe(400);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("forwards filters into the Prisma where", async () => {
    await getCsv(req("rankings-export.csv", "bezirk=C03&includeInactive=true"));
    const { where } = mockFindMany.mock.calls[0]![0] as {
      where: Record<string, unknown>;
    };
    expect(where.bezirkCode).toBe("C03");
    expect(where.active).toBeUndefined();
  });

  it("returns BOM-prefixed CRLF CSV with download headers and escaping", async () => {
    mockCount.mockResolvedValue(2);
    mockFindMany.mockResolvedValue([
      entry(),
      entry({ name: 'Beispiel "Bär", Berta', club: "SK, Turm", dwz: null }),
    ]);
    const res = await getCsv(req("rankings-export.csv"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="rankings.csv"',
    );
    expect(res.headers.get("X-Truncated")).toBe("false");
    expect(res.headers.get("X-Total")).toBe("2");

    // res.text() strips a leading BOM per the UTF-8 decode spec, so check the
    // raw bytes for the EF BB BF prefix Excel needs.
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);

    const text = new TextDecoder().decode(bytes.slice(3));
    const lines = text.split("\r\n");
    expect(lines[0]).toBe(
      "rank,name,title,fideId,dwz,fideStd,fideRapid,fideBlitz,birthYear,sex,federation,club,city,state",
    );
    expect(lines[1]).toBe(
      '1,"Mustermann, Max",,12345678,2105,2040,,,1990,M,GER,SC Beispiel,Stuttgart,Baden-Württemberg',
    );
    // Quote-doubling + comma quoting + null → empty column.
    expect(lines[2]).toBe(
      '2,"Beispiel ""Bär"", Berta",,12345678,,2040,,,1990,M,GER,"SK, Turm",Stuttgart,Baden-Württemberg',
    );
    // Trailing CRLF → final split element is empty.
    expect(lines[3]).toBe("");
  });

  it("flags truncation via the X-Truncated header", async () => {
    mockCount.mockResolvedValue(RANKING_EXPORT_CAP + 1);
    mockFindMany.mockResolvedValue(
      Array.from({ length: RANKING_EXPORT_CAP + 1 }, (_, i) =>
        entry({ name: `Player ${i}` }),
      ),
    );
    const res = await getCsv(req("rankings-export.csv"));
    expect(res.headers.get("X-Truncated")).toBe("true");
    const text = await res.text(); // BOM already stripped by text()
    // Header + cap rows + trailing empty element.
    expect(text.split("\r\n")).toHaveLength(RANKING_EXPORT_CAP + 2);
  });
});
