import { describe, it, expect, vi } from "vitest";
import Link from "next/link";
import type { PublicTournament } from "@/lib/landing/types";
import { findElements } from "@/test/server-page";
import { TournamentCard } from "../tournament-card";

/**
 * The tournament card's event badge is a sibling of the card's Link, not a
 * child. Bug from the initial implementation: the badge (itself a link) sat
 * inside the wrapping <Link>; interactive content inside an anchor is invalid
 * HTML and breaks browser link parsing. The Save-star button already follows
 * the pattern (sibling of the Link inside the relative wrapper).
 */
vi.mock("@/lib/landing/use-saved-tournaments", () => ({
  useSavedTournaments: () => ({ isSaved: () => false, toggle: () => {}, hydrated: true }),
}));

const tournament: PublicTournament = {
  id: "t1",
  name: "Spring Open",
  type: "SWISS",
  status: "SETUP",
  location: null,
  latitude: null,
  longitude: null,
  dateFrom: null,
  dateTo: null,
  rounds: 7,
  publicSlug: "spring-open",
  registrationOpen: false,
  registrationDeadline: null,
  timeControlType: null,
  federation: null,
  organizer: null,
  heroImageUrl: null,
  playerCount: 12,
  event: { id: "e1", name: "Festival", publicSlug: "festival" },
};

const isBadge = (el: { props: Record<string, unknown> }) =>
  el.props["data-testid"] === "tournament-card-event-badge";

describe("TournamentCard", () => {
  it("event badge is rendered as a sibling of the Link, not a child", () => {
    const card = TournamentCard({ tournament });
    const links = findElements<{ href: string }>(card, Link);
    const cardLink = links.find((l) => l.props.href === "/public/tournaments/spring-open");
    expect(cardLink).toBeDefined();
    expect(findElements(card, "div").filter(isBadge)).toHaveLength(1);
    expect(findElements(cardLink, "div").filter(isBadge)).toHaveLength(0);
    // No link inside the card's link: it finds only itself.
    expect(findElements(cardLink, Link)).toHaveLength(1);
  });
});
