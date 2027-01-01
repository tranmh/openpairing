/**
 * The club admins panel of the club directory page (team leagues, Phase 6
 * item 7) follows the club officials routes (`requireClubAdminsManager`).
 * Final review B3: the club's creator appoints no admin, not even the first.
 */
import { clubAdminsPanelMode } from "../club-admins-panel";

const club = { createdById: "creator" };
const base = { club, isClubAdmin: false };

describe("clubAdminsPanelMode", () => {
  it("the creator of a club gets the note, never the panel (the routes answer 403 clubAdminsByAdmins)", () => {
    expect(clubAdminsPanelMode({ ...base, role: "ARBITER", userId: "creator" })).toBe("creatorNote");
  });

  it("the club's own admins and the admin tier manage", () => {
    expect(clubAdminsPanelMode({ ...base, role: "ARBITER", userId: "someone", isClubAdmin: true })).toBe("manage");
    expect(clubAdminsPanelMode({ ...base, role: "ADMIN", userId: "admin" })).toBe("manage");
    expect(clubAdminsPanelMode({ ...base, role: "SUPER_ADMIN", userId: "creator" })).toBe("manage");
  });

  it("another organizer gets no panel", () => {
    expect(clubAdminsPanelMode({ ...base, role: "ARBITER", userId: "other" })).toBe("hidden");
    expect(clubAdminsPanelMode({ ...base, role: "UNKNOWN", userId: "creator" })).toBe("hidden");
  });
});
