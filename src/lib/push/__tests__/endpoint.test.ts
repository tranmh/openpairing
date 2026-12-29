import { describe, expect, it } from "vitest";
import {
  base64UrlByteLength,
  extraPushEndpointHosts,
  isAllowedPushEndpoint,
  isValidAuthSecret,
  isValidP256dh,
  MAX_PUSH_ENDPOINT_LENGTH,
  pushEndpointProblem,
} from "../endpoint";

const NO_ENV = {};

function b64url(bytes: number[]): string {
  return Buffer.from(bytes).toString("base64url");
}
const P256DH = b64url([0x04, ...Array.from({ length: 64 }, (_, i) => i)]);
const AUTH = b64url(Array.from({ length: 16 }, (_, i) => 200 - i));

describe("pushEndpointProblem", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:APA91b",
    "https://fcm.googleapis.com/wp/abc",
    "https://jmt17.google.com/fcm/send/abc:APA91b",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
    "https://web.push.apple.com/QGz7",
    "https://wns2-db5p.notify.windows.com/w/?token=BQYAAA",
    "https://FCM.GoogleAPIs.com/fcm/send/abc",
    "https://fcm.googleapis.com:443/fcm/send/abc",
  ])("accepts %s", (url) => {
    expect(pushEndpointProblem(url, NO_ENV)).toBeNull();
  });

  it.each([
    // The userinfo trick: the real host is evil.example.
    ["https://fcm.googleapis.com@evil.example/", "credentials"],
    // WHATWG reads "\" as "/": the host is evil.example.
    ["https://evil.example\\@fcm.googleapis.com/", "host"],
    ["https://evil.example/fcm.googleapis.com", "host"],
    ["https://fcm.googleapis.com.evil.example/x", "host"],
    ["https://evilfcm.googleapis.com/x", "host"],
    ["https://jmt18.google.com/fcm/send/x", "host"],
    ["https://www.google.com/fcm/send/x", "host"],
    ["https://push.apple.com/x", "host"],
    ["https://evilpush.apple.com/x", "host"],
    ["https://notify.windows.com/x", "host"],
    ["https://fcm.googleapis.com./x", "host"],
    ["https://127.0.0.1/x", "host"],
    ["https://169.254.169.254/latest/meta-data", "host"],
    ["https://[::1]/x", "host"],
    ["https://2130706433/x", "host"],
    ["https://localhost/x", "host"],
    ["https://android.googleapis.com/gcm/send/x", "host"],
    ["http://fcm.googleapis.com/fcm/send/x", "notHttps"],
    ["ftp://fcm.googleapis.com/x", "notHttps"],
    ["https://fcm.googleapis.com:8443/fcm/send/x", "port"],
    ["https://user:pw@fcm.googleapis.com/fcm/send/x", "credentials"],
    ["https://user@fcm.googleapis.com/fcm/send/x", "credentials"],
    ["not a url", "invalidUrl"],
    ["", "invalidUrl"],
  ])("refuses %s (%s)", (url, problem) => {
    expect(pushEndpointProblem(url, NO_ENV)).toBe(problem);
  });

  it("refuses an endpoint over the length cap", () => {
    const base = "https://fcm.googleapis.com/fcm/send/";
    expect(pushEndpointProblem(base + "a".repeat(MAX_PUSH_ENDPOINT_LENGTH - base.length), NO_ENV)).toBeNull();
    expect(pushEndpointProblem(base + "a".repeat(MAX_PUSH_ENDPOINT_LENGTH - base.length + 1), NO_ENV)).toBe("tooLong");
  });

  it("adds exact extra hosts from PUSH_EXTRA_ENDPOINT_HOSTS but keeps the other rules", () => {
    const env = { PUSH_EXTRA_ENDPOINT_HOSTS: " push.e2e.invalid , Push.Example.org,," };
    expect([...extraPushEndpointHosts(env)]).toEqual(["push.e2e.invalid", "push.example.org"]);
    expect(isAllowedPushEndpoint("https://push.e2e.invalid/sub/1", env)).toBe(true);
    expect(isAllowedPushEndpoint("https://push.example.org/sub/1", env)).toBe(true);
    expect(pushEndpointProblem("https://sub.push.e2e.invalid/x", env)).toBe("host");
    expect(pushEndpointProblem("http://push.e2e.invalid/x", env)).toBe("notHttps");
    expect(pushEndpointProblem("https://push.e2e.invalid:4443/x", env)).toBe("port");
    expect(isAllowedPushEndpoint("https://push.e2e.invalid/sub/1", NO_ENV)).toBe(false);
  });
});

describe("subscription keys", () => {
  it("measures base64url", () => {
    expect(base64UrlByteLength(P256DH)).toBe(65);
    expect(base64UrlByteLength(AUTH)).toBe(16);
    expect(base64UrlByteLength(`${AUTH}==`)).toBe(16);
    expect(base64UrlByteLength("ab+/")).toBeNull();
    expect(base64UrlByteLength("a")).toBeNull();
    expect(base64UrlByteLength("")).toBeNull();
  });

  it("accepts a 65-byte uncompressed P-256 key only", () => {
    expect(isValidP256dh(P256DH)).toBe(true);
    expect(isValidP256dh(b64url([0x02, ...Array.from({ length: 64 }, () => 1)]))).toBe(false);
    expect(isValidP256dh(b64url([0x04, ...Array.from({ length: 63 }, () => 1)]))).toBe(false);
    expect(isValidP256dh(Buffer.from([4, ...Array.from({ length: 64 }, () => 251)]).toString("base64"))).toBe(false);
  });

  it("accepts a 16-byte auth secret only", () => {
    expect(isValidAuthSecret(AUTH)).toBe(true);
    expect(isValidAuthSecret(b64url(Array.from({ length: 15 }, () => 1)))).toBe(false);
    expect(isValidAuthSecret(b64url(Array.from({ length: 32 }, () => 1)))).toBe(false);
  });
});
