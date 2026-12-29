/**
 * Finding 84 / 86: the Windows firewall steps of the console name the app as
 * Windows shows it now that the exe has its own version resource
 * ("OpenPairing"), and the delete line removes every rule of the program
 * (Windows' block rules carry the program's FileDescription as their name —
 * "OpenPairing" now, "Node.js JavaScript Runtime" for a binary built before),
 * so it is right for either.
 */
import { MESSAGES } from "../launcher/messages";

describe.each(["en", "de"] as const)("%s: the firewall steps", (lang) => {
  const text = MESSAGES[lang].lanWindowsFirewall("C:\\Users\\Jürgen Müller\\openpairing.exe");
  it("name the app OpenPairing, never Node.js", () => {
    expect(text).toMatch(/["„]OpenPairing["“]/);
    expect(text).not.toContain("Node.js");
  });
  it("two netsh lines: delete every rule of the program, then allow it", () => {
    const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("netsh"));
    expect(lines).toEqual([
      'netsh advfirewall firewall delete rule name=all program="C:\\Users\\Jürgen Müller\\openpairing.exe"',
      'netsh advfirewall firewall add rule name="OpenPairing" dir=in action=allow program="C:\\Users\\Jürgen Müller\\openpairing.exe" enable=yes profile=private,public',
    ]);
  });
  it("Windows' own question and button", () => {
    expect(text).toContain(lang === "en" ? "Do you want to allow public and private networks to access this app?" : "Möchten Sie öffentlichen und privaten Netzwerken den Zugriff auf diese App erlauben?");
    expect(text).toContain(lang === "en" ? '"Allow"' : "„Zulassen“");
  });
});
