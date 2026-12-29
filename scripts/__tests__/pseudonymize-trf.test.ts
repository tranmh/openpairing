import { describe, expect, it } from "vitest";
import { TrfPseudonymizer, fakeId } from "../pseudonymize-trf";

const player = (rank: number, name: string, id: string, birth: string) =>
  `001 ${String(rank).padStart(4)} M  f ${name.padEnd(33)} 2100 GER ${id.padStart(11)} ${birth.padEnd(10)}  1.0    1     2 w 1`;
const national = (rank: number, name: string, id: string, birth: string) =>
  `GER ${String(rank).padStart(4)} M    ${name.padEnd(33)} 2050 GER ${id.padStart(11)} ${birth.padEnd(10)}`;

const FIRST = [
  "005 SWISS-CHESS  Software for tournament organisation (9.52) / FIDE-Mode: YES",
  "005 Schachverein Musterstadt e.V.",
  "005 1234567890",
  "005 1. Musterstadt Open",
  "005 5 Minuten plus 2 Sekunden pro Zug",
  "012 1. Musterstadt Blitz (FIDE-Event-Code: 123456)",
  "022 Musterstadt",
  "102 Muster, Max, ID: 12345678",
  "112 ; ; ; ",
  national(1, "Beispiel,Erika", "10000001", "2010/  /"),
  player(1, "Beispiel,Erika", "12345679", "2010/  /"),
  player(2, "Exempel,Otto", "", "2011/08/17"),
  "",
].join("\r\n");
const SECOND = ["102 Max Muster", player(1, "Exempel,Otto", "", "2011/08/17"), player(2, "Beispiel, Erika", "12345679", "2010/  /")].join("\r\n");

const run = (texts: string[]) => {
  const p = new TrfPseudonymizer(texts);
  return texts.map((t, i) => p.rewrite(t, i + 1));
};

describe("pseudonymize-trf", () => {
  const [first, second] = run([FIRST, SECOND]);

  it("rewrites the header, keeping version, time control and speed word", () => {
    expect(first.split("\r\n").slice(0, 9)).toEqual([
      "005 SWISS-CHESS  Software for tournament organisation (9.52) / FIDE-Mode: YES",
      "005 Organiser A",
      "005 0000000000",
      "005 Youth tournament 01",
      "005 5 Minuten plus 2 Sekunden pro Zug",
      "012 Youth tournament 01 Blitz (FIDE-Event-Code: 000001)",
      "022 Town A",
      "102 Arbiter A, ID: 99009001",
      "112 ; ; ; ",
    ]);
    expect(second.split("\r\n")[0]).toBe("102 Arbiter A");
  });

  it("changes only name, id and birth day of a player line", () => {
    expect(first.split("\r\n").slice(9)).toEqual([
      national(1, "Player 0001,Test", "99000001", "2010/  /"),
      player(1, "Player 0001,Test", "99000001", "2010/  /"),
      player(2, "Player 0002,Test", "", "2011/01/01"),
      "",
    ]);
  });

  it("gives the same person the same pseudonym in every file", () => {
    expect(second.split("\r\n").slice(1)).toEqual([
      player(1, "Player 0002,Test", "", "2011/01/01"),
      player(2, "Player 0001,Test", "99000001", "2010/  /"),
    ]);
  });

  it("changes nothing on its own output", () => {
    expect(run([first, second])).toEqual([first, second]);
  });

  it("keeps the digit count of an id", () => {
    expect(fakeId("4600001", 7)).toBe("0000007");
    expect(fakeId("533000001", 7)).toBe("990000007");
  });
});
