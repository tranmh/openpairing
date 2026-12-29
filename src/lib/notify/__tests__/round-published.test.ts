import { describe, it, expect, beforeEach, vi } from "vitest";

const { dbMock, sendEmailMock } = vi.hoisted(() => ({
  dbMock: {
    round: { findUnique: vi.fn() },
    emailPreference: { findMany: vi.fn() },
  },
  sendEmailMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/email", () => ({ sendEmail: sendEmailMock }));
vi.mock("@/lib/email/locale", () => ({
  getEmailTranslations: vi.fn(async () => (key: string, args?: Record<string, unknown>) =>
    args ? `${key}:${Object.values(args).join(",")}` : key
  ),
  normalizeLocale: (s: string) => (s === "en" ? "en" : "de"),
}));

import { notifyRoundPublished } from "../round-published";

beforeEach(() => {
  dbMock.round.findUnique.mockReset();
  dbMock.emailPreference.findMany.mockReset();
  sendEmailMock.mockReset();
  dbMock.emailPreference.findMany.mockResolvedValue([]);
});

function makeRound(overrides: Partial<Parameters<typeof dbMock.round.findUnique.mockResolvedValue>[0]> = {}) {
  return {
    id: "r1",
    roundNumber: 3,
    status: "PAIRED",
    tournament: { id: "t1", name: "Test Cup", publicSlug: "test-cup" },
    pairings: [],
    ...overrides,
  };
}

describe("notifyRoundPublished — gating", () => {
  it("does nothing when round not found", async () => {
    dbMock.round.findUnique.mockResolvedValue(null);
    await notifyRoundPublished("missing");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("does nothing when round status is not PAIRED/IN_PROGRESS", async () => {
    dbMock.round.findUnique.mockResolvedValue(
      makeRound({ status: "PENDING", pairings: [] })
    );
    await notifyRoundPublished("r1");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("does nothing for empty pairings", async () => {
    dbMock.round.findUnique.mockResolvedValue(makeRound({ pairings: [] }));
    await notifyRoundPublished("r1");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  // docs/plans/arbiter-flexibility.md, Phase 6: a test copy never mails —
  // even if a player row still carried an address.
  it("does nothing for a round of a test copy", async () => {
    dbMock.round.findUnique.mockResolvedValue(
      makeRound({
        tournament: { id: "t2", name: "Test Cup (Test)", publicSlug: null, isTestCopy: true },
        pairings: [
          {
            boardNumber: 1,
            whitePlayer: { id: "w", name: "Anna", email: "anna@x.com", preferredLocale: "de", ratingNational: 1800 },
            blackPlayer: { id: "b", name: "Ben", email: "ben@x.com", preferredLocale: "de", ratingNational: 1700 },
          },
        ],
      }),
    );
    await notifyRoundPublished("r1");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});

describe("notifyRoundPublished — bundling", () => {
  function pairing(white: { name: string; email: string | null; locale?: string; rating?: number }, black: { name: string; email: string | null; locale?: string; rating?: number } | null, board: number) {
    return {
      boardNumber: board,
      whitePlayer: {
        id: `w${board}`,
        name: white.name,
        email: white.email,
        preferredLocale: white.locale ?? "de",
        ratingNational: white.rating ?? 1500,
      },
      blackPlayer: black
        ? {
            id: `b${board}`,
            name: black.name,
            email: black.email,
            preferredLocale: black.locale ?? "de",
            ratingNational: black.rating ?? 1500,
          }
        : null,
    };
  }

  it("sends one email per unique registrant email", async () => {
    dbMock.round.findUnique.mockResolvedValue(
      makeRound({
        pairings: [
          pairing({ name: "Anna", email: "parent@x.com" }, { name: "Bob", email: "other@x.com" }, 1),
          pairing({ name: "Charlie", email: "parent@x.com" }, { name: "Dave", email: "another@x.com" }, 2),
        ],
      })
    );
    await notifyRoundPublished("r1");
    expect(sendEmailMock).toHaveBeenCalledTimes(3); // parent, other, another
    const recipients = sendEmailMock.mock.calls.map((c) => c[0].to);
    expect(new Set(recipients)).toEqual(new Set(["parent@x.com", "other@x.com", "another@x.com"]));
  });

  it("groups multiple players sharing one registrant email into one bundled email", async () => {
    dbMock.round.findUnique.mockResolvedValue(
      makeRound({
        pairings: [
          pairing({ name: "Anna", email: "parent@x.com" }, { name: "Opp1", email: null }, 1),
          pairing({ name: "Charlie", email: "parent@x.com" }, { name: "Opp2", email: null }, 2),
        ],
      })
    );
    await notifyRoundPublished("r1");
    // Only one email to parent (bundled), no email to opponent (no email)
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).toContain("Anna");
    expect(html).toContain("Charlie");
  });

  it("splits bundles when locale differs", async () => {
    dbMock.round.findUnique.mockResolvedValue(
      makeRound({
        pairings: [
          pairing({ name: "Anna", email: "parent@x.com", locale: "de" }, null, 1),
          pairing({ name: "Charlie", email: "parent@x.com", locale: "en" }, null, 2),
        ],
      })
    );
    await notifyRoundPublished("r1");
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
  });

  it("skips emailless players entirely", async () => {
    dbMock.round.findUnique.mockResolvedValue(
      makeRound({
        pairings: [pairing({ name: "Anna", email: null }, { name: "Bob", email: null }, 1)],
      })
    );
    await notifyRoundPublished("r1");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});

describe("notifyRoundPublished — opt-out", () => {
  it("skips recipient who opted out of PAIRING_PUBLISHED", async () => {
    dbMock.round.findUnique.mockResolvedValue(
      makeRound({
        pairings: [
          {
            boardNumber: 1,
            whitePlayer: {
              id: "w1",
              name: "Anna",
              email: "anna@x.com",
              preferredLocale: "de",
              ratingNational: 1500,
            },
            blackPlayer: null,
          },
        ],
      })
    );
    dbMock.emailPreference.findMany.mockResolvedValue([
      { email: "anna@x.com", kind: "PAIRING_PUBLISHED", optedOut: true },
    ]);
    await notifyRoundPublished("r1");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

});

// tournament-completed.test.ts has a dedicated "HTML escaping (stored XSS)"
// describe block for the identical escapeHtml() usage on player/tournament
// names; this sibling file (round-published.ts) has the same comment calling
// out the stored-XSS risk but, until now, no behavioral test exercising it —
// only the file-level static-analysis grep in email-html-escape.test.ts
// covered it. Add the runtime pin so a future refactor that keeps the grep
// pattern matching but breaks actual escaping is still caught.
describe("notifyRoundPublished — HTML escaping (stored XSS)", () => {
  function pairingWithNames(whiteName: string, blackName: string) {
    return {
      boardNumber: 1,
      whitePlayer: {
        id: "w1",
        name: whiteName,
        email: "victim@x.com",
        preferredLocale: "de",
        ratingNational: 1500,
      },
      blackPlayer: {
        id: "b1",
        name: blackName,
        email: null,
        preferredLocale: "de",
        ratingNational: 1500,
      },
    };
  }

  it("escapes a malicious player/opponent name in the pairing row", async () => {
    dbMock.round.findUnique.mockResolvedValue(
      makeRound({
        pairings: [pairingWithNames(`<img src=x onerror=alert(1)>`, `Bob" onmouseover="alert(2)`)],
      })
    );
    await notifyRoundPublished("r1");
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).not.toContain(`Bob" onmouseover="alert(2)`);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&quot;");
  });

  it("escapes a malicious tournament name in the title", async () => {
    dbMock.round.findUnique.mockResolvedValue(
      makeRound({
        tournament: { id: "t1", name: `<script>alert(document.cookie)</script>`, publicSlug: "test-cup" },
        pairings: [pairingWithNames("Anna", "Bob")],
      })
    );
    await notifyRoundPublished("r1");
    const html = sendEmailMock.mock.calls[0][0].html as string;
    expect(html).not.toContain("<script>alert(document.cookie)</script>");
    expect(html).toContain("&lt;script&gt;alert(document.cookie)&lt;/script&gt;");
  });
});

describe("notifyRoundPublished — opt-out", () => {
  it("master-kill (ALL) suppresses non-transactional emails", async () => {
    dbMock.round.findUnique.mockResolvedValue(
      makeRound({
        pairings: [
          {
            boardNumber: 1,
            whitePlayer: {
              id: "w1",
              name: "Anna",
              email: "anna@x.com",
              preferredLocale: "de",
              ratingNational: 1500,
            },
            blackPlayer: null,
          },
        ],
      })
    );
    dbMock.emailPreference.findMany.mockResolvedValue([
      { email: "anna@x.com", kind: "ALL", optedOut: true },
    ]);
    await notifyRoundPublished("r1");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});

// A team round (Swiss team, team round robin, team knockout) has no Pairing
// rows: its games are BoardPairing rows under TeamPairing. The notification
// reads `round.pairings` only, so publishing a team round mails nobody
// (docs/plans/entropy-refactoring-round-2.md, Issue 2: the team generators
// publish like their individual twins).
describe("notifyRoundPublished — team rounds", () => {
  it("reads only the round's Pairing rows and mails nobody for a team round", async () => {
    dbMock.round.findUnique.mockResolvedValue(
      makeRound({
        pairings: [],
        teamPairings: [
          {
            boardPairings: [
              {
                boardNumber: 1,
                whitePlayer: { id: "w", name: "Anna", email: "anna@x.com", preferredLocale: "de", ratingNational: 1800 },
                blackPlayer: { id: "b", name: "Ben", email: "ben@x.com", preferredLocale: "de", ratingNational: 1700 },
              },
            ],
          },
        ],
      }),
    );
    await notifyRoundPublished("r1");
    const include = (dbMock.round.findUnique.mock.calls[0][0] as { include: Record<string, unknown> }).include;
    expect(Object.keys(include).sort()).toEqual(["pairings", "tournament"]);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});
