/**
 * The binary's local rules for linked tournaments (Phase 3b, A.7):
 * `syncUnitOf` / `localSyncRefusal` over an in-memory reader.
 */
import { describe, expect, test } from "vitest";
import { localSyncRefusal, syncUnitOf, syncUnitOfEvent } from "../local-sync-rules";
import { EMPTY_LOCAL_STATE, serializeLocalState, type LocalSyncState } from "../sync";

type Row = { eventId?: string | null; remoteId: string | null; remoteRevision: number | null; syncState: string | null };

const state = (patch: Partial<LocalSyncState> = {}) => serializeLocalState({ ...EMPTY_LOCAL_STATE, baseHash: "h", ...patch });
const linked = (patch: Partial<LocalSyncState> = {}): Row => ({ remoteId: "r", remoteRevision: 1, syncState: state(patch) });
const local: Row = { remoteId: null, remoteRevision: null, syncState: null };

function reader(tournaments: Record<string, Row>, events: Record<string, Row> = {}) {
  return {
    tournament: { findUnique: async ({ where }: { where: { id: string } }) => (tournaments[where.id] ? { eventId: null, ...tournaments[where.id] } : null) },
    event: { findUnique: async ({ where }: { where: { id: string } }) => events[where.id] ?? null },
  } as unknown as Parameters<typeof syncUnitOf>[0];
}

describe("syncUnitOf", () => {
  test("a local-only tournament has no unit", async () => {
    expect(await syncUnitOf(reader({ a: local }), "a")).toBeNull();
  });
  test("a tournament taken offline alone is its own unit, while linked", async () => {
    expect(await syncUnitOf(reader({ a: linked() }), "a")).toBe("tournament:a");
    expect(await syncUnitOf(reader({ a: linked({ pendingPush: { pushId: "p", hash: "h", checkin: false, startedAt: "" } }) }), "a")).toBe("tournament:a");
    expect(await syncUnitOf(reader({ a: linked({ conflict: { serverRevision: 2, at: "" } }) }), "a")).toBe("tournament:a");
  });
  test("checked in or released: no longer linked", async () => {
    expect(await syncUnitOf(reader({ a: linked({ checkedInAt: "x" }) }), "a")).toBeNull();
    expect(await syncUnitOf(reader({ a: linked({ released: { at: "x", reason: "r" } }) }), "a")).toBeNull();
  });
  test("a tournament of a linked event belongs to the event", async () => {
    expect(await syncUnitOf(reader({ a: { ...linked({ eventId: "e" }), eventId: "e" } }, { e: linked() }), "a")).toBe("event:e");
    expect(await syncUnitOfEvent(reader({}, { e: linked() }), "e")).toBe(true);
    expect(await syncUnitOfEvent(reader({}, { e: local }), "e")).toBe(false);
  });
  test("a missing tournament has no unit", async () => {
    expect(await syncUnitOf(reader({}), "x")).toBeNull();
  });
});

describe("localSyncRefusal", () => {
  const r = reader(
    {
      solo: linked(),
      inEventA: { ...linked({ eventId: "e" }), eventId: "e" },
      inEventB: { ...linked({ eventId: "e" }), eventId: "e" },
      plain: local,
      plain2: local,
      done: linked({ checkedInAt: "x" }),
    },
    { e: linked() },
  );
  test("delete and restore of a linked tournament are refused; of a local one allowed", async () => {
    expect(await localSyncRefusal(r, { kind: "delete" }, "solo")).toBe("DELETE_LINKED");
    expect(await localSyncRefusal(r, { kind: "restore" }, "inEventA")).toBe("RESTORE_LINKED");
    expect(await localSyncRefusal(r, { kind: "delete" }, "plain")).toBeNull();
    expect(await localSyncRefusal(r, { kind: "restore" }, "done")).toBeNull();
  });
  test("a move only inside one sync unit", async () => {
    expect(await localSyncRefusal(r, { kind: "move", sourceId: "inEventA" }, "inEventB")).toBeNull();
    expect(await localSyncRefusal(r, { kind: "move", sourceId: "plain" }, "plain2")).toBeNull();
    expect(await localSyncRefusal(r, { kind: "move", sourceId: "solo" }, "plain")).toBe("MOVE_OTHER_UNIT");
    expect(await localSyncRefusal(r, { kind: "move", sourceId: "plain" }, "inEventA")).toBe("MOVE_OTHER_UNIT");
    expect(await localSyncRefusal(r, { kind: "move", sourceId: "solo" }, "inEventA")).toBe("MOVE_OTHER_UNIT");
  });
  test("attach / detach: refused for a tournament of a linked event, and (finding 74) for any tournament the server knows", async () => {
    expect(await localSyncRefusal(r, { kind: "event" }, "inEventA")).toBe("EVENT_LINKED");
    expect(await localSyncRefusal(r, { kind: "event" }, "solo")).toBe("ATTACH_LINKED");
    // Checked in: its event link is still the server's (unlink first).
    expect(await localSyncRefusal(r, { kind: "event" }, "done")).toBe("ATTACH_LINKED");
    // A local-only tournament may join or leave any event (a linked one: it goes up with the event push).
    expect(await localSyncRefusal(r, { kind: "event" }, "plain")).toBeNull();
  });
});
