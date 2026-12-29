import { describe, expect, test, vi } from "vitest";
import { putAppSetting } from "../runtime-settings-api";

function call(fetchImpl: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
  return { url, method: init.method, body: JSON.parse(init.body as string) };
}

describe("putAppSetting", () => {
  test("PUT /api/admin/settings with { key, value } as JSON", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ setting: { key: "notify.adminEnabled", value: false }, changed: true }),
    );
    const result = await putAppSetting("notify.adminEnabled", false, fetchImpl as never);
    expect(result.ok).toBe(true);
    expect(call(fetchImpl)).toEqual({
      url: "/api/admin/settings",
      method: "PUT",
      body: { key: "notify.adminEnabled", value: false },
    });
  });

  test("value null: back to the server default", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ setting: {}, changed: true }));
    await putAppSetting("notify.adminEnabled", null, fetchImpl as never);
    expect(call(fetchImpl).body).toEqual({ key: "notify.adminEnabled", value: null });
  });
});
