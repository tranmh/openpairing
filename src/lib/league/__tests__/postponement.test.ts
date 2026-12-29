import { describe, expect, it } from "vitest";
import {
  isOpenPostponement,
  postponedMatchColumns,
  postponementRuleBlocks,
  postponementRulesOf,
  postponementTransition,
  requestRefusal,
  requestingTeam,
} from "../postponement";
import { planMatchFactsPatch } from "../match-facts-plan";
import { BLOCKS } from "@/lib/blocks/definitions";

const isOverridable = (def: { overridable: boolean }) => def.overridable;

const match = { homeTeamId: "h", awayTeamId: "a" };
const director = { kind: "director" } as const;
const home = { kind: "teamOfficial", teamId: "h" } as const;
const away = { kind: "teamOfficial", teamId: "a" } as const;
const stranger = { kind: "teamOfficial", teamId: "x" } as const;
const original = new Date("2026-10-04T12:00:00Z");

describe("postponementRuleBlocks", () => {
  const rules = { onlyEarlier: true, noticeDays: 14 };

  it("refuses a later date under 'only earlier' and a short notice, as class-i blocks", () => {
    const blocks = postponementRuleBlocks({
      rules,
      originalAt: original,
      proposedAt: new Date("2026-10-11T12:00:00Z"),
      now: new Date("2026-09-25T00:00:00Z"),
    });
    expect(blocks.map((b) => b.code)).toEqual(["POSTPONEMENT_LATER_DATE", "POSTPONEMENT_SHORT_NOTICE"]);
    expect(blocks[1].params).toMatchObject({ days: 14, deadline: "2026-09-20" });
    for (const b of blocks) expect(isOverridable(BLOCKS[b.code])).toBe(true);
  });

  it("lets an earlier date in time pass", () => {
    expect(
      postponementRuleBlocks({ rules, originalAt: original, proposedAt: new Date("2026-10-01T12:00:00Z"), now: new Date("2026-09-01T00:00:00Z") }),
    ).toEqual([]);
  });

  it("applies no rule without an original date or with the rules off", () => {
    expect(postponementRuleBlocks({ rules, originalAt: null, proposedAt: original, now: original })).toEqual([]);
    expect(
      postponementRuleBlocks({
        rules: { onlyEarlier: false, noticeDays: null },
        originalAt: original,
        proposedAt: new Date("2027-01-01T00:00:00Z"),
        now: original,
      }),
    ).toEqual([]);
  });
});

describe("SVW WTO § 14 (6) (league WTO port, phase 7)", () => {
  const wto = { onlyEarlier: false, noticeDays: null, lastRound: true, pastNextRound: true };
  const now = new Date("2026-09-01T00:00:00Z");
  const codes = (proposedAt: string, schedule: Parameters<typeof postponementRuleBlocks>[0]["schedule"], rules = wto) =>
    postponementRuleBlocks({ rules, originalAt: original, proposedAt: new Date(proposedAt), now, schedule }).map((b) => b.code);
  // Round 3 of 7 on 2026-10-04; round 4 on 2026-11-08 (13:00 UTC = 14:00 in Berlin).
  const mid = { roundNumber: 3, lastRoundNumber: 7, nextRoundAt: new Date("2026-11-08T13:00:00Z") };

  it("S. 2: a match of the last round is not moved — later or earlier — class i", () => {
    const last = { roundNumber: 7, lastRoundNumber: 7, nextRoundAt: null };
    const later = postponementRuleBlocks({ rules: wto, originalAt: original, proposedAt: new Date("2026-10-11T12:00:00Z"), now, schedule: last });
    expect(later.map((b) => b.code)).toEqual(["POSTPONEMENT_LAST_ROUND"]);
    expect(later[0].params).toEqual({ round: 7 });
    expect(isOverridable(BLOCKS.POSTPONEMENT_LAST_ROUND)).toBe(true);
    expect(codes("2026-09-27T12:00:00Z", last)).toEqual(["POSTPONEMENT_LAST_ROUND"]);
    expect(codes("2026-10-11T12:00:00Z", mid)).toEqual([]);
  });

  it("S. 1: a new date after the next round's day; on that day and before it pass", () => {
    const after = postponementRuleBlocks({ rules: wto, originalAt: original, proposedAt: new Date("2026-11-09T09:00:00Z"), now, schedule: mid });
    expect(after.map((b) => b.code)).toEqual(["POSTPONEMENT_PAST_NEXT_ROUND"]);
    expect(after[0].params).toEqual({ next: 4, nextDay: "2026-11-08", proposed: "2026-11-09" });
    expect(isOverridable(BLOCKS.POSTPONEMENT_PAST_NEXT_ROUND)).toBe(true);
    // Exactly on the next round's day (even later in the day): no block.
    expect(codes("2026-11-08T18:00:00Z", mid)).toEqual([]);
    // 23:30 UTC on 8 November is 00:30 on 9 November in Berlin: the league day counts.
    expect(codes("2026-11-08T23:30:00Z", mid)).toEqual(["POSTPONEMENT_PAST_NEXT_ROUND"]);
    expect(codes("2026-10-20T12:00:00Z", mid)).toEqual([]);
  });

  it("no schedule, no next round's date, no last round known, or the rules off: no block", () => {
    expect(codes("2027-03-01T12:00:00Z", null)).toEqual([]);
    expect(codes("2027-03-01T12:00:00Z", { roundNumber: 3, lastRoundNumber: null, nextRoundAt: null })).toEqual([]);
    expect(codes("2027-03-01T12:00:00Z", { roundNumber: 7, lastRoundNumber: 7, nextRoundAt: null }, { onlyEarlier: false, noticeDays: null, lastRound: false, pastNextRound: false })).toEqual([]);
    // A team tournament outside a league season: the rules carry no § 14 (6).
    expect(codes("2027-03-01T12:00:00Z", { roundNumber: 7, lastRoundNumber: 7, nextRoundAt: new Date("2026-11-08T13:00:00Z") }, { onlyEarlier: false, noticeDays: null } as typeof wto)).toEqual([]);
  });

  it("no original date (a match getting its first date): no rule", () => {
    expect(
      postponementRuleBlocks({ rules: wto, originalAt: null, proposedAt: new Date("2027-03-01T12:00:00Z"), now, schedule: { roundNumber: 7, lastRoundNumber: 7, nextRoundAt: null } }),
    ).toEqual([]);
  });

  it("the director's direct postpone judges both (planMatchFactsPatch)", () => {
    const plan = planMatchFactsPatch({
      body: { postpone: true, scheduledAt: "2026-11-15T12:00:00.000Z" },
      current: { scheduledAt: original, postponedFrom: null, effectiveAt: original, decided: false, bye: false },
      venue: undefined,
      rules: wto,
      schedule: mid,
      now,
    });
    expect(plan.ok && plan.blocks.map((b) => b.code)).toEqual(["POSTPONEMENT_PAST_NEXT_ROUND"]);
  });
});

describe("postponementRulesOf", () => {
  it("adds § 14 (6) only with the division's WTO values (a league season)", () => {
    const t = { postponeOnlyEarlier: false, postponeNoticeDays: null };
    expect(postponementRulesOf(t)).toEqual({ onlyEarlier: false, noticeDays: null });
    expect(postponementRulesOf(t, { postponeLastRound: true, postponePastNextRound: false })).toEqual({
      onlyEarlier: false,
      noticeDays: null,
      lastRound: true,
      pastNextRound: false,
    });
  });
});

describe("requestRefusal", () => {
  it("refuses a bye, a decided match, a second open request and an outsider (class ii)", () => {
    const base = { match, decided: false, openRequest: false, actor: director };
    expect(requestRefusal({ ...base, match: { homeTeamId: "h", awayTeamId: null } })?.code).toBe("POSTPONEMENT_NOT_A_MATCH");
    expect(requestRefusal({ ...base, decided: true })?.code).toBe("POSTPONEMENT_MATCH_DECIDED");
    expect(requestRefusal({ ...base, openRequest: true })?.code).toBe("POSTPONEMENT_OPEN_REQUEST");
    expect(requestRefusal({ ...base, actor: stranger })?.code).toBe("POSTPONEMENT_NOT_PARTY");
    expect(requestRefusal(base)).toBeNull();
    expect(requestRefusal({ ...base, actor: home })).toBeNull();
    for (const code of ["POSTPONEMENT_NOT_A_MATCH", "POSTPONEMENT_MATCH_DECIDED", "POSTPONEMENT_OPEN_REQUEST", "POSTPONEMENT_NOT_PARTY"] as const) {
      expect(isOverridable(BLOCKS[code])).toBe(false);
    }
  });

  it("records the official's team as the requesting side, none for the director", () => {
    expect(requestingTeam(home)).toBe("h");
    expect(requestingTeam(director)).toBeNull();
  });
});

describe("postponementTransition", () => {
  const requested = { status: "REQUESTED" as const, requestedByTeamId: "h" };

  it("request -> consent -> approve without a block", () => {
    const consent = postponementTransition(requested, match, "consent", away);
    expect(consent).toEqual({ ok: true, status: "CONSENTED", blocks: [] });
    const approve = postponementTransition({ ...requested, status: "CONSENTED" }, match, "approve", director);
    expect(approve).toEqual({ ok: true, status: "APPROVED", blocks: [] });
  });

  it("approving without the opponent's consent is a block the director accepts", () => {
    const t = postponementTransition(requested, match, "approve", director);
    expect(t.ok && t.blocks.map((b) => b.code)).toEqual(["POSTPONEMENT_WITHOUT_CONSENT"]);
    const declined = postponementTransition({ ...requested, status: "DECLINED" }, match, "approve", director);
    expect(declined.ok && declined.blocks.map((b) => b.code)).toEqual(["POSTPONEMENT_WITHOUT_CONSENT"]);
  });

  it("the requesting side cannot answer its own request; only the director decides", () => {
    expect(postponementTransition(requested, match, "consent", home)).toMatchObject({ ok: false, block: { code: "POSTPONEMENT_NOT_PARTY" } });
    expect(postponementTransition(requested, match, "approve", away)).toMatchObject({ ok: false, block: { code: "POSTPONEMENT_NOT_PARTY" } });
    expect(postponementTransition(requested, match, "decline", director)).toEqual({ ok: true, status: "DECLINED", blocks: [] });
  });

  it("only the requesting side or the director withdraws", () => {
    expect(postponementTransition(requested, match, "withdraw", away)).toMatchObject({ ok: false });
    expect(postponementTransition(requested, match, "withdraw", home)).toEqual({ ok: true, status: "WITHDRAWN", blocks: [] });
    expect(postponementTransition(requested, match, "withdraw", director)).toEqual({ ok: true, status: "WITHDRAWN", blocks: [] });
  });

  it("a closed request takes no action; consent only from REQUESTED", () => {
    for (const status of ["APPROVED", "REFUSED", "WITHDRAWN"] as const) {
      expect(isOpenPostponement(status)).toBe(false);
      expect(postponementTransition({ ...requested, status }, match, "refuse", director)).toMatchObject({
        ok: false,
        block: { code: "POSTPONEMENT_NOT_OPEN" },
      });
    }
    expect(postponementTransition({ ...requested, status: "CONSENTED" }, match, "decline", away)).toMatchObject({ ok: false });
    expect(postponementTransition({ ...requested, status: "CONSENTED" }, match, "refuse", director)).toEqual({
      ok: true,
      status: "REFUSED",
      blocks: [],
    });
  });
});

describe("postponedMatchColumns", () => {
  it("keeps the first original date of a match moved twice", () => {
    const now = new Date("2026-09-01T00:00:00Z");
    const first = postponedMatchColumns({ currentAt: original, postponedFrom: null, newAt: new Date("2026-10-11T12:00:00Z"), now });
    expect(first.postponedFrom).toEqual(original);
    const second = postponedMatchColumns({
      currentAt: first.scheduledAt,
      postponedFrom: first.postponedFrom,
      newAt: new Date("2026-10-18T12:00:00Z"),
      now,
    });
    expect(second.postponedFrom).toEqual(original);
    expect(second.scheduledAt.toISOString()).toBe("2026-10-18T12:00:00.000Z");
    expect(second.factsChangedAt).toBe(now);
  });
});

describe("planMatchFactsPatch", () => {
  const now = new Date("2026-09-01T00:00:00Z");
  const current = { scheduledAt: null, postponedFrom: null, effectiveAt: original, decided: false, bye: false };
  const rules = { onlyEarlier: false, noticeDays: null };

  it("a postponement sets the new date, keeps the original and stamps the change", () => {
    const plan = planMatchFactsPatch({ body: { scheduledAt: "2026-10-11T12:00:00Z", postpone: true }, current, venue: undefined, rules, now });
    expect(plan).toMatchObject({ ok: true, postponed: true, blocks: [] });
    expect(plan.ok && plan.data).toEqual({ scheduledAt: new Date("2026-10-11T12:00:00Z"), postponedFrom: original, factsChangedAt: now });
  });

  it("a postponement of a decided match or a bye is refused", () => {
    const body = { scheduledAt: "2026-10-11T12:00:00Z", postpone: true };
    expect(planMatchFactsPatch({ body, current: { ...current, decided: true }, venue: undefined, rules, now })).toMatchObject({
      ok: false,
      block: { code: "POSTPONEMENT_MATCH_DECIDED" },
    });
    expect(planMatchFactsPatch({ body, current: { ...current, bye: true }, venue: undefined, rules, now })).toMatchObject({
      ok: false,
      block: { code: "POSTPONEMENT_NOT_A_MATCH" },
    });
  });

  it("the division's rules apply to a postponement set directly", () => {
    const plan = planMatchFactsPatch({
      body: { scheduledAt: "2026-10-11T12:00:00Z", postpone: true },
      current,
      venue: undefined,
      rules: { onlyEarlier: true, noticeDays: null },
      now,
    });
    expect(plan.ok && plan.blocks.map((b) => b.code)).toEqual(["POSTPONEMENT_LATER_DATE"]);
  });

  it("a plain date, a venue snapshot and remarks; an unchanged date does not stamp", () => {
    const plan = planMatchFactsPatch({
      body: { scheduledAt: null, clubRemark: "", directorRemark: "Note" },
      current,
      venue: { id: "v1", snapshot: { number: 1, name: "Hall", address: null } },
      rules,
      now,
    });
    expect(plan.ok && plan.data).toEqual({
      venueId: "v1",
      venueNumber: 1,
      venueName: "Hall",
      venueAddress: null,
      clubRemark: null,
      directorRemark: "Note",
      factsChangedAt: now,
    });
    const remarksOnly = planMatchFactsPatch({ body: { clubRemark: "x" }, current, venue: undefined, rules, now });
    expect(remarksOnly.ok && remarksOnly.data).toEqual({ clubRemark: "x" });
  });

  it("clears the postponed marker", () => {
    const plan = planMatchFactsPatch({
      body: { clearPostponement: true },
      current: { ...current, postponedFrom: original },
      venue: undefined,
      rules,
      now,
    });
    expect(plan.ok && plan.data).toEqual({ postponedFrom: null, factsChangedAt: now });
  });

  it("a 'postponement' of a match without a date gives it its date, no postponed marker (review finding 10)", () => {
    const plan = planMatchFactsPatch({
      body: { scheduledAt: "2026-10-11T12:00:00Z", postpone: true },
      current: { ...current, effectiveAt: null },
      venue: undefined,
      rules: { onlyEarlier: true, noticeDays: 30 },
      now,
    });
    expect(plan).toMatchObject({ ok: true, postponed: false, blocks: [] });
    expect(plan.ok && plan.data).toEqual({ scheduledAt: new Date("2026-10-11T12:00:00Z"), factsChangedAt: now });
  });

  it("a date change while a postponement request is open is refused; keeping the date is not (review finding 9)", () => {
    const open = { ...current, openRequest: true };
    for (const body of [{ scheduledAt: "2026-10-11T12:00:00Z", postpone: true }, { scheduledAt: "2026-10-11T12:00:00Z" }]) {
      expect(planMatchFactsPatch({ body, current: open, venue: undefined, rules, now })).toMatchObject({
        ok: false,
        block: { code: "POSTPONEMENT_OPEN_REQUEST" },
      });
    }
    // Pinning the round's date as the match's own: it keeps the date it has.
    const keep = planMatchFactsPatch({ body: { scheduledAt: original.toISOString() }, current: open, venue: undefined, rules, now });
    expect(keep.ok).toBe(true);
    // Remarks still save.
    expect(planMatchFactsPatch({ body: { clubRemark: "x" }, current: open, venue: undefined, rules, now }).ok).toBe(true);
  });

  it("the rules measure from the first original date of a match moved twice", () => {
    const moved = { ...current, scheduledAt: new Date("2026-09-27T12:00:00Z"), postponedFrom: original, effectiveAt: new Date("2026-09-27T12:00:00Z") };
    // Later than the current date but earlier than the original: 'only earlier' holds.
    const plan = planMatchFactsPatch({
      body: { scheduledAt: "2026-10-01T12:00:00Z", postpone: true },
      current: moved,
      venue: undefined,
      rules: { onlyEarlier: true, noticeDays: null },
      now,
    });
    expect(plan.ok && plan.blocks).toEqual([]);
    expect(plan.ok && plan.data.postponedFrom).toEqual(original);
  });
});

