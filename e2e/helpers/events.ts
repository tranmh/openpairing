/**
 * Events (several tournaments under one roof) over HTTP: create one, attach
 * a tournament to it. A tournament can also join an event at creation by
 * passing `eventId` in its create body.
 */
import { expect } from "@playwright/test";
import type { TournamentDriver } from "../drivers/tournament-driver";
import { uniqueId } from "./unique-id";

/** What `POST /api/events` answers (the fields the specs read). */
export interface CreatedEvent {
  id: string;
  name: string;
  publicSlug: string;
  [key: string]: unknown;
}

/** Options of `createEvent`. */
export interface CreateEventOptions {
  /** The event's name; default `E2E Event <unique id>`. */
  name?: string;
  /** Further create-body fields (publicSlug, location, dateFrom, …). */
  fields?: Record<string, unknown>;
}

/** `POST /api/events` as the driver's arbiter, asserted 201. */
export async function createEvent(driver: TournamentDriver, opts: CreateEventOptions = {}): Promise<CreatedEvent> {
  const res = await driver.rawRequest("POST", "/api/events", {
    name: opts.name ?? `E2E Event ${uniqueId()}`,
    ...opts.fields,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as CreatedEvent;
}

/** `PUT /api/tournaments/{tid}/event` — attach the tournament to `eventId` (null detaches), asserted 200. */
export async function attachToEvent(driver: TournamentDriver, tid: string, eventId: string | null): Promise<void> {
  const res = await driver.rawRequest("PUT", `/api/tournaments/${tid}/event`, { eventId });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}
