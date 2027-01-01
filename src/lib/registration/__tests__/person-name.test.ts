import { canonicalName, compareNames } from "../person-name";
import { missingFields, requiredFields } from "../requirements";
import { mayChangeRegistration, registrationState } from "../state";

describe("compareNames", () => {
  it.each([
    ["Carlsen, Magnus", "carlsen,  Magnus", "same"],
    ["Magnus Carlsen", "Carlsen, Magnus", "similar"],
    ["Müller, Jörg", "Mueller, Joerg", "similar"],
    ["Müller, Jörg", "Muller, Jorg", "similar"],
    ["Weiß, Anna", "Weiss, Anna", "similar"],
    ["Schmidt, Hans Peter", "Schmidt, Hans", "similar"],
    ["Schmidt, Hans-Peter", "Schmidt, Hanspeter", "similar"],
    ["Schmidt, H.", "Schmidt, Hans", "similar"],
    ["Schmitt, Hans", "Schmidt, Hans", "similar"],
    ["Иванов, Пётр", "Ivanov, Petr", "similar"],
    ["Schmidt, Hans", "Schmidt, Anna", "different"],
    ["Carlsen, Magnus", "Nakamura, Hikaru", "different"],
    ["Schmidt", "Schmidt, Hans", "different"],
    ["S. H.", "Schmidt, Hans", "different"],
    ["Li, Na", "Li, Bo", "different"],
  ])("%s / %s: %s", (a, b, expected) => {
    expect(compareNames(a, b)).toBe(expected);
    expect(compareNames(b, a)).toBe(expected);
  });

  it("one form whatever the order and the umlauts", () => {
    expect(canonicalName("Müller, Hans")).toBe(canonicalName("Hans Mueller"));
  });
});

describe("required fields", () => {
  const now = new Date("2026-06-01");
  it("names what is missing or invalid", () => {
    const all = requiredFields(["CLUB", "FIDE_ID", "NONSENSE", "BIRTH_YEAR", "FEDERATION"]);
    expect(all).toEqual(["FIDE_ID", "CLUB", "BIRTH_YEAR", "FEDERATION"]);
    expect(missingFields({ name: "A" }, all, now)).toEqual(all);
    expect(missingFields({ name: "A", fideId: "4600000", club: " SV ", birthDate: "1990", federation: "GER" }, all, now)).toEqual([]);
    expect(missingFields({ name: "A", fideId: "abc", club: "  ", birthDate: "2090-01-01", federation: "GER" }, all, now)).toEqual(["FIDE_ID", "CLUB", "BIRTH_YEAR"]);
    expect(missingFields({ name: "A" }, requiredFields(null), now)).toEqual([]);
  });
});

describe("registrationState", () => {
  const t = { status: "SETUP", registrationOpen: true, registrationDeadline: new Date("2026-06-10"), registrationMaxPlayers: 4 };
  const now = new Date("2026-06-01");
  it("open, or why not", () => {
    expect(registrationState(t, 3, now)).toBe("open");
    expect(registrationState(t, 3, now, 2)).toBe("full");
    expect(registrationState(t, 4, now)).toBe("full");
    expect(registrationState(t, 0, new Date("2026-06-11"))).toBe("deadline");
    expect(registrationState({ ...t, registrationOpen: false }, 0, now)).toBe("closed");
    expect(registrationState({ ...t, status: "IN_PROGRESS" }, 0, now)).toBe("started");
    expect(registrationState({ ...t, status: "COMPLETED", registrationOpen: false }, 0, now)).toBe("finished");
  });
  it("an entry may change in a full field, not after the deadline", () => {
    expect(mayChangeRegistration(t, now)).toBe(true);
    expect(mayChangeRegistration(t, new Date("2026-06-11"))).toBe(false);
  });
});
