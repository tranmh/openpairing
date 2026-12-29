export interface TiebreakConfigItem {
  type: string;
  priority: number;
  parameters?: Record<string, unknown>;
}

export type SaveResult = { ok: true } | { ok: false; message: string };

export async function saveTiebreakConfig(
  tournamentId: string,
  tiebreaks: TiebreakConfigItem[],
  fetchImpl: typeof fetch = fetch,
): Promise<SaveResult> {
  let res: Response;
  try {
    res = await fetchImpl(`/api/tournaments/${tournamentId}/tiebreaks`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tiebreaks }),
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Network error",
    };
  }

  if (res.ok) return { ok: true };

  let message = `Request failed (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body && typeof body.error === "string") message = body.error;
  } catch {
    // keep generic message
  }
  return { ok: false, message };
}
