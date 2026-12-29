/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * Review F1: the dashboard event strip resolves the viewer's access on every
 * sibling. That must cost a constant number of queries (not ~3 per sibling
 * on each of the 14 hero pages) AND stay identical to the per-tournament
 * getTournamentAccess result for every role.
 *
 * Only the DB and the session are faked — the real access helpers run.
 */

let mockPathname = "/tournaments/t0/activity";
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname }));

let session: { user: { id: string; role: string } } | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => session }));
vi.mock("@/lib/api-token/session", () => ({ resolveApiSession: vi.fn() }));

interface Trn {
  id: string;
  name: string;
  createdById: string;
}
let tournaments: Trn[] = [];
let dbRole = "ARBITER";
let collaborators: { tournamentId: string; userId: string; permission: string }[] = [];
let calls = 0;
const count = <T>(v: T) => {
  calls++;
  return v;
};

vi.mock("@/lib/db", () => ({
  db: {
    event: {
      findUnique: async () => ({
        id: "ev1",
        name: "Series",
        publicSlug: "series",
        createdById: "event-owner",
        tournaments: tournaments.map((t) => ({
          ...t,
          publicSlug: t.id,
          type: "SWISS",
          registrationOpen: false,
          checkInEnabled: false,
          onlinePlay: false,
        })),
      }),
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        count(where.id === session?.user.id ? { role: dbRole } : null),
    },
    tournament: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const t = tournaments.find((x) => x.id === where.id);
        return count(t ? { createdById: t.createdById } : null);
      },
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        count(
          tournaments
            .filter((t) => where.id.in.includes(t.id))
            .map((t) => ({ id: t.id, createdById: t.createdById })),
        ),
    },
    tournamentCollaborator: {
      findUnique: async ({
        where,
      }: {
        where: { tournamentId_userId: { tournamentId: string; userId: string } };
      }) => {
        const k = where.tournamentId_userId;
        const row = collaborators.find(
          (c) => c.tournamentId === k.tournamentId && c.userId === k.userId,
        );
        return count(row ? { permission: row.permission } : null);
      },
      findMany: async ({
        where,
      }: {
        where: { userId: string; tournamentId: { in: string[] } };
      }) =>
        count(
          collaborators
            .filter((c) => c.userId === where.userId && where.tournamentId.in.includes(c.tournamentId))
            .map((c) => ({ tournamentId: c.tournamentId, permission: c.permission })),
        ),
    },
  },
}));

import { DashboardEventStrip } from "../dashboard-event-strip";
import { getTournamentAccess } from "@/lib/tournament-access";
import { dashboardSiblingPaths } from "@/lib/event/siblings";
import { resolveSiblingHref } from "@/lib/event/sibling-href";

const ME = "me";

/** n siblings cycling through: own, FULL collab, OPERATIONS collab, foreign. */
function setup(n: number) {
  tournaments = [];
  collaborators = [];
  for (let i = 0; i < n; i++) {
    const kind = i % 4;
    const owner = kind === 0 ? ME : `other-${i}`;
    tournaments.push({ id: `t${i}`, name: `Section ${String(i).padStart(2, "0")}`, createdById: owner });
    if (kind === 1) collaborators.push({ tournamentId: `t${i}`, userId: ME, permission: "FULL" });
    if (kind === 2) collaborators.push({ tournamentId: `t${i}`, userId: ME, permission: "OPERATIONS" });
  }
}

async function render(): Promise<string> {
  const el = await DashboardEventStrip({ eventId: "ev1", tournamentId: "t0" });
  return el ? renderToStaticMarkup(el) : "";
}

function pillHrefs(html: string): string[] {
  return [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).slice(1);
}

beforeEach(() => {
  calls = 0;
  dbRole = "ARBITER";
  session = { user: { id: ME, role: "ARBITER" } };
});

describe("DashboardEventStrip — access resolution cost", () => {
  it("issues the same number of access queries for 4 and for 12 siblings", async () => {
    setup(4);
    calls = 0;
    await render();
    const small = calls;

    setup(12);
    calls = 0;
    await render();
    const large = calls;

    expect(large).toBe(small);
    // User role + tournament owners + at most one collaborator lookup.
    expect(large).toBeLessThanOrEqual(3);
  });
});

describe("DashboardEventStrip — access equals per-tournament getTournamentAccess", () => {
  const scenarios: { label: string; role: string }[] = [
    { label: "ARBITER (own / FULL / OPERATIONS / foreign mix)", role: "ARBITER" },
    { label: "ADMIN", role: "ADMIN" },
    { label: "SUPER_ADMIN", role: "SUPER_ADMIN" },
  ];

  for (const { label, role } of scenarios) {
    for (const from of ["activity", "edit", "media", "pairings", "backups"]) {
      it(`${label}: pills from /${from} match the per-sibling access`, async () => {
        setup(8);
        dbRole = role;
        session = { user: { id: ME, role } };
        mockPathname = `/tournaments/t0/${from}`;

        const expected: string[] = [];
        for (const t of tournaments) {
          const access = await getTournamentAccess(t.id);
          expected.push(
            resolveSiblingHref({
              pathname: mockPathname,
              currentBase: "/tournaments/t0",
              siblingBase: `/tournaments/${t.id}`,
              siblingPaths: dashboardSiblingPaths(
                { type: "SWISS", registrationOpen: false, checkInEnabled: false, onlinePlay: false },
                access,
              ),
            }),
          );
        }
        expect(pillHrefs(await render())).toEqual(expected);
      });
    }
  }

  it("the mix really differs per sibling (guards against a vacuous comparison)", async () => {
    setup(4);
    mockPathname = "/tournaments/t0/media";
    // own + FULL keep /media (config), OPERATIONS and foreign fall back.
    expect(pillHrefs(await render())).toEqual([
      "/tournaments/t0/media",
      "/tournaments/t1/media",
      "/tournaments/t2",
      "/tournaments/t3",
    ]);
  });
});
