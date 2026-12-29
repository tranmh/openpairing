"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Pause, Play, RefreshCw, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { SectionHelp } from "@/components/ui/section-help";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  broadcastSourceFormDefaults,
  broadcastSourceFormSchema,
  BROADCAST_POLL_SECONDS_MAX,
  BROADCAST_POLL_SECONDS_MIN,
  BROADCAST_UPLOAD_MAX_BYTES,
  type BroadcastSourceFormValues,
} from "@/lib/validations/broadcast";
import { apiFetch } from "@/lib/client/api-fetch";

export interface MatchTarget {
  id: string;
  kind: "pairing" | "boardPairing";
  label: string;
}

interface RoundOption {
  id: string;
  roundNumber: number;
}

interface SourceRow {
  id: string;
  kind: "PGN_URL" | "PGN_UPLOAD" | "LIVECHESS";
  status: "ACTIVE" | "PAUSED" | "ERROR";
  url: string | null;
  pollSeconds: number;
  suggestResults: boolean;
  lastPolledAt: string | null;
  lastError: string | null;
  roundId: string | null;
}

interface GameRow {
  id: string;
  status: "LIVE" | "FINISHED" | "UNMATCHED";
  moveCount: number;
  resultTag: string | null;
  venueBoard: number | null;
  lastError: string | null;
  roundId: string;
  roundNumber: number;
  pairingId: string | null;
  boardPairingId: string | null;
  whiteName: string | null;
  blackName: string | null;
}

interface BroadcastTabProps {
  tournamentId: string;
  rounds: RoundOption[];
  matchTargets: Record<string, MatchTarget[]>;
}

const WHOLE_TOURNAMENT = "__all__";

/** test-connection answer; `null` when the server sent a JSON null. */
type TestConnectionBody = { ok?: boolean; error?: string } | null;
/** upload answer (success counts or an error); `null` when the server sent a JSON null. */
type UploadBody = { parsedGames?: number; unmatched?: number; error?: string } | null;

/** Sources + games; a null field means that request failed (keep the old value). */
interface BroadcastSnapshot {
  sources: SourceRow[] | null;
  games: GameRow[] | null;
}

async function fetchBroadcastSnapshot(base: string): Promise<BroadcastSnapshot> {
  const [sourcesRes, gamesRes] = await Promise.all([
    apiFetch<SourceRow[]>(`${base}/sources`, { errorBody: "skip" }),
    apiFetch<GameRow[]>(`${base}/games`, { errorBody: "skip" }),
  ]);
  const sources = sourcesRes.ok ? sourcesRes.data : null;
  const games = gamesRes.ok ? gamesRes.data : null;
  return { sources, games };
}

export function BroadcastTab({ tournamentId, rounds, matchTargets }: BroadcastTabProps) {
  const t = useTranslations("broadcast");
  const th = useTranslations("arbiterHelp");
  const base = `/api/tournaments/${tournamentId}/broadcast`;

  const [sources, setSources] = useState<SourceRow[] | null>(null);
  const [games, setGames] = useState<GameRow[] | null>(null);
  // Starts true: the initial load below is in flight from the first render.
  const [refreshing, setRefreshing] = useState(true);
  const [matchingGame, setMatchingGame] = useState<GameRow | null>(null);

  const applyBroadcast = useCallback((next: BroadcastSnapshot) => {
    if (next.sources) setSources(next.sources);
    if (next.games) setGames(next.games);
  }, []);

  // Manual refresh button + child mutations.
  const refetch = useCallback(async () => {
    setRefreshing(true);
    try {
      applyBroadcast(await fetchBroadcastSnapshot(base));
    } finally {
      setRefreshing(false);
    }
  }, [base, applyBroadcast]);

  // Initial load (and reload when the tournament changes). The refreshing
  // flag is reset while rendering rather than synchronously in the effect.
  const [prevBase, setPrevBase] = useState(base);
  if (base !== prevBase) {
    setPrevBase(base);
    setRefreshing(true);
  }

  useEffect(() => {
    let cancelled = false;
    fetchBroadcastSnapshot(base)
      .then((next) => {
        if (!cancelled) applyBroadcast(next);
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [base, applyBroadcast]);

  return (
    <div className="space-y-8" data-testid="broadcast-tab">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="bg-h2">{t("title")}</h2>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={refreshing}
            title={th("broadcast.refresh")}
          >
            {refreshing ? (
              <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw aria-hidden className="h-4 w-4" />
            )}
            {t("refresh")}
          </Button>
        </div>
        <SectionHelp text={th("broadcast.section")} />
      </div>

      <SourcesPanel base={base} rounds={rounds} sources={sources} onChanged={refetch} t={t} />
      <UploadPanel base={base} onChanged={refetch} t={t} />
      <GamesPanel
        games={games}
        onMatch={(game) => setMatchingGame(game)}
        t={t}
      />

      <MatchDialog
        base={base}
        game={matchingGame}
        targets={matchingGame ? matchTargets[matchingGame.roundId] ?? [] : []}
        linkedTargetIds={
          new Set(
            (games ?? []).flatMap((g) =>
              [g.pairingId, g.boardPairingId].filter((x): x is string => x !== null),
            ),
          )
        }
        onClose={() => setMatchingGame(null)}
        onChanged={refetch}
        t={t}
      />
    </div>
  );
}

type T = ReturnType<typeof useTranslations<"broadcast">>;

// --- Sources -----------------------------------------------------------------

function SourcesPanel({
  base,
  rounds,
  sources,
  onChanged,
  t,
}: {
  base: string;
  rounds: RoundOption[];
  sources: SourceRow[] | null;
  onChanged: () => Promise<void>;
  t: T;
}) {
  const [submitting, setSubmitting] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<BroadcastSourceFormValues>({
    resolver: zodResolver(broadcastSourceFormSchema),
    defaultValues: broadcastSourceFormDefaults,
  });

  const [testing, setTesting] = useState(false);
  const roundId = watch("roundId");
  const suggestResults = watch("suggestResults");
  const kind = watch("kind");
  const url = watch("url");
  const isLiveChess = kind === "LIVECHESS";

  const onSubmit = handleSubmit(async (values) => {
    setSubmitting(true);
    try {
      // Lenient error body (was `.catch(() => null)`): only `error` is read.
      const res = await apiFetch(`${base}/sources`, {
        method: "POST",
        body: {
          kind: values.kind,
          url: values.url,
          // pollSeconds is meaningless for the WS source; send the default.
          pollSeconds: values.pollSeconds,
          roundId: values.roundId || null,
          boardMapping: values.offset !== 0 ? { offset: values.offset } : null,
          suggestResults: values.suggestResults,
        },
        parse: "none",
        errorBody: "lenient",
      });
      if (!res.ok) {
        toast.error(res.error ?? t("sourceCreateFailed"));
        return;
      }
      toast.success(t("sourceCreated"));
      reset(broadcastSourceFormDefaults);
      await onChanged();
    } finally {
      setSubmitting(false);
    }
  });

  const testConnection = async () => {
    setTesting(true);
    try {
      // Body read on both paths before the ok check (was `.catch(() => null)`):
      // lenient on both arms; only optional `ok` / `error` fields are read.
      const res = await apiFetch<TestConnectionBody, TestConnectionBody>(`${base}/test-connection`, {
        method: "POST",
        body: { url },
        parse: "lenient",
        errorBody: "lenient",
      });
      const body = res.ok ? res.data : res.body;
      if (res.ok && body?.ok) {
        toast.success(t("testConnectionOk"));
      } else {
        toast.error(body?.error ? `${t("testConnectionFailed")}: ${body.error}` : t("testConnectionFailed"));
      }
    } finally {
      setTesting(false);
    }
  };

  const patchSource = async (sourceId: string, data: Record<string, unknown>, okMessage: string) => {
    const res = await apiFetch(`${base}/sources/${sourceId}`, {
      method: "PATCH",
      body: data,
      parse: "none",
      errorBody: "lenient",
    });
    if (!res.ok) {
      toast.error(res.error ?? t("sourceUpdateFailed"));
      return;
    }
    toast.success(okMessage);
    await onChanged();
  };

  const deleteSource = async (sourceId: string) => {
    const res = await apiFetch(`${base}/sources/${sourceId}`, {
      method: "DELETE",
      parse: "none",
      errorBody: "lenient",
    });
    if (!res.ok) {
      toast.error(res.error ?? t("sourceDeleteFailed"));
      return;
    }
    toast.success(t("sourceDeleted"));
    await onChanged();
  };

  return (
    <section aria-labelledby="broadcast-sources-heading" className="space-y-4">
      <h3 id="broadcast-sources-heading" className="text-base font-semibold">
        {t("sourcesHeading")}
      </h3>

      {sources === null ? (
        <p className="text-sm text-[color:var(--bg-muted)]">{t("loading")}</p>
      ) : sources.length === 0 ? (
        <div className="bg-empty">
          <h3>{t("noSources")}</h3>
          <p>{t("noSourcesHint")}</p>
        </div>
      ) : (
        <ul className="space-y-2" data-testid="broadcast-sources">
          {sources.map((source) => (
            <li
              key={source.id}
              data-testid="broadcast-source-row"
              className="flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm"
            >
              <SourceStatusBadge status={source.status} t={t} />
              <span className="font-medium">{t(`kind_${source.kind}`)}</span>
              {source.url && (
                <span className="break-all text-[color:var(--bg-muted)]">{source.url}</span>
              )}
              <span className="text-[color:var(--bg-muted)]">
                {source.roundId
                  ? t("roundScope", {
                      round: rounds.find((r) => r.id === source.roundId)?.roundNumber ?? 0,
                    })
                  : t("wholeTournament")}
              </span>
              {source.kind === "PGN_URL" && (
                <span className="text-[color:var(--bg-muted)]">
                  {t("pollEvery", { seconds: source.pollSeconds })}
                </span>
              )}
              {source.suggestResults && <Badge variant="secondary">{t("suggestResultsBadge")}</Badge>}
              {source.lastError && (
                <span role="status" className="basis-full text-destructive">
                  {t("lastError")}: {source.lastError}
                </span>
              )}
              <span className="ml-auto flex gap-1">
                {source.kind === "PGN_URL" &&
                  (source.status === "ACTIVE" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t("pause")}
                      onClick={() => void patchSource(source.id, { status: "PAUSED" }, t("sourcePaused"))}
                    >
                      <Pause aria-hidden className="h-4 w-4" />
                      {t("pause")}
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t("resume")}
                      onClick={() => void patchSource(source.id, { status: "ACTIVE" }, t("sourceResumed"))}
                    >
                      <Play aria-hidden className="h-4 w-4" />
                      {t("resume")}
                    </Button>
                  ))}
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={t("deleteSource")}
                  onClick={() => void deleteSource(source.id)}
                >
                  <Trash2 aria-hidden className="h-4 w-4" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={onSubmit} className="space-y-3 rounded-md border p-4" noValidate>
        <h4 className="text-sm font-semibold">{t("addSourceHeading")}</h4>
        <p className="text-xs text-[color:var(--bg-muted)]">{t("addSourceHint")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="broadcast-kind">{t("fieldKind")}</Label>
            <Select
              value={kind}
              onValueChange={(v) => v && setValue("kind", v as BroadcastSourceFormValues["kind"])}
            >
              <SelectTrigger id="broadcast-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PGN_URL">{t("kind_PGN_URL")}</SelectItem>
                <SelectItem value="LIVECHESS">{t("kind_LIVECHESS")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="broadcast-url">{isLiveChess ? t("fieldHost") : t("fieldUrl")}</Label>
            <div className="flex gap-2">
              <Input
                id="broadcast-url"
                placeholder={isLiveChess ? "192.168.1.50:1982" : "https://…/games.pgn"}
                aria-invalid={!!errors.url}
                {...register("url")}
              />
              {isLiveChess && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={testing || !url}
                  onClick={() => void testConnection()}
                >
                  {testing && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
                  {t("testConnection")}
                </Button>
              )}
            </div>
            {errors.url && (
              <p role="alert" className="text-xs text-destructive">
                {t("fieldUrlInvalid")}
              </p>
            )}
            <p className="text-xs text-[color:var(--bg-muted)]">
              {isLiveChess ? t("fieldHostHelp") : t("fieldUrlHelp")}
            </p>
          </div>
          {!isLiveChess && (
            <div className="space-y-1">
              <Label htmlFor="broadcast-poll">{t("fieldPollSeconds")}</Label>
              <Input
                id="broadcast-poll"
                type="number"
                min={BROADCAST_POLL_SECONDS_MIN}
                max={BROADCAST_POLL_SECONDS_MAX}
                aria-invalid={!!errors.pollSeconds}
                {...register("pollSeconds", { valueAsNumber: true })}
              />
              {errors.pollSeconds && (
                <p role="alert" className="text-xs text-destructive">
                  {t("fieldPollSecondsInvalid", {
                    min: BROADCAST_POLL_SECONDS_MIN,
                    max: BROADCAST_POLL_SECONDS_MAX,
                  })}
                </p>
              )}
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="broadcast-round">{t("fieldRound")}</Label>
            <Select
              value={roundId === "" ? WHOLE_TOURNAMENT : roundId}
              onValueChange={(v) => setValue("roundId", !v || v === WHOLE_TOURNAMENT ? "" : v)}
            >
              <SelectTrigger id="broadcast-round">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={WHOLE_TOURNAMENT}>{t("wholeTournament")}</SelectItem>
                {rounds.map((round) => (
                  <SelectItem key={round.id} value={round.id}>
                    {t("roundScope", { round: round.roundNumber })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-[color:var(--bg-muted)]">{t("fieldRoundHelp")}</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="broadcast-offset">{t("fieldOffset")}</Label>
            <Input
              id="broadcast-offset"
              type="number"
              aria-invalid={!!errors.offset}
              {...register("offset", { valueAsNumber: true })}
            />
            <p className="text-xs text-[color:var(--bg-muted)]">{t("fieldOffsetHelp")}</p>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="broadcast-suggest"
              checked={suggestResults}
              onCheckedChange={(v) => setValue("suggestResults", v === true)}
            />
            <Label htmlFor="broadcast-suggest" className="font-normal">
              {t("fieldSuggestResults")}
            </Label>
          </div>
        </div>
        <p className="text-xs text-[color:var(--bg-muted)]">{t("fieldSuggestResultsHelp")}</p>
        <Button type="submit" disabled={submitting}>
          {submitting && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
          {t("addSource")}
        </Button>
      </form>
    </section>
  );
}

function SourceStatusBadge({ status, t }: { status: SourceRow["status"]; t: T }) {
  const variant =
    status === "ACTIVE" ? ("default" as const) : status === "ERROR" ? ("destructive" as const) : ("secondary" as const);
  return <Badge variant={variant}>{t(`status_${status}`)}</Badge>;
}

// --- Upload ------------------------------------------------------------------

function UploadPanel({
  base,
  onChanged,
  t,
}: {
  base: string;
  onChanged: () => Promise<void>;
  t: T;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const upload = async (file: File) => {
    if (file.size > BROADCAST_UPLOAD_MAX_BYTES) {
      toast.error(t("uploadTooLarge"));
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      // Body read on both paths before the ok check (was `.catch(() => null)`).
      const res = await apiFetch<UploadBody, UploadBody>(`${base}/upload`, {
        method: "POST",
        rawBody: form,
        parse: "lenient",
        errorBody: "lenient",
      });
      const body = res.ok ? res.data : res.body;
      if (!res.ok) {
        toast.error(body?.error ?? t("uploadFailed"));
        return;
      }
      toast.success(
        t("uploadDone", {
          games: body?.parsedGames ?? 0,
          unmatched: body?.unmatched ?? 0,
        }),
      );
      await onChanged();
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <section aria-labelledby="broadcast-upload-heading" className="space-y-2">
      <h3 id="broadcast-upload-heading" className="text-base font-semibold">
        {t("uploadHeading")}
      </h3>
      <p className="text-xs text-[color:var(--bg-muted)]">{t("uploadHint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          ref={inputRef}
          type="file"
          accept=".pgn,application/x-chess-pgn,text/plain"
          aria-label={t("uploadHeading")}
          className="max-w-xs"
          disabled={uploading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        {uploading ? (
          <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
        ) : (
          <Upload aria-hidden className="h-4 w-4 text-[color:var(--bg-muted)]" />
        )}
      </div>
    </section>
  );
}

// --- Games -------------------------------------------------------------------

function GamesPanel({
  games,
  onMatch,
  t,
}: {
  games: GameRow[] | null;
  onMatch: (game: GameRow) => void;
  t: T;
}) {
  if (games === null) {
    return <p className="text-sm text-[color:var(--bg-muted)]">{t("loading")}</p>;
  }

  // UNMATCHED first, then by round + venue board.
  const sorted = [...games].sort((a, b) => {
    const ua = a.status === "UNMATCHED" ? 0 : 1;
    const ub = b.status === "UNMATCHED" ? 0 : 1;
    if (ua !== ub) return ua - ub;
    if (a.roundNumber !== b.roundNumber) return a.roundNumber - b.roundNumber;
    return (a.venueBoard ?? 0) - (b.venueBoard ?? 0);
  });

  return (
    <section aria-labelledby="broadcast-games-heading" className="space-y-2">
      <h3 id="broadcast-games-heading" className="text-base font-semibold">
        {t("gamesHeading")}{" "}
        <span className="text-sm font-normal text-[color:var(--bg-muted)]">
          {t("gamesCount", { count: games.length })}
        </span>
      </h3>

      {games.length === 0 ? (
        <div className="bg-empty">
          <h3>{t("noGames")}</h3>
          <p>{t("noGamesHint")}</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm" data-testid="broadcast-games-table">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-[color:var(--bg-muted)]">
                <th scope="col" className="py-2 pr-2">{t("colRound")}</th>
                <th scope="col" className="py-2 pr-2">{t("colBoard")}</th>
                <th scope="col" className="py-2 pr-2">{t("colGame")}</th>
                <th scope="col" className="py-2 pr-2">{t("colMoves")}</th>
                <th scope="col" className="py-2 pr-2">{t("colStatus")}</th>
                <th scope="col" className="py-2">{t("colActions")}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((game) => (
                <tr key={game.id} className="border-b align-top">
                  <td className="py-2 pr-2">{game.roundNumber}</td>
                  <td className="py-2 pr-2">{game.venueBoard ?? "—"}</td>
                  <td className="py-2 pr-2">
                    {game.whiteName ?? "?"} – {game.blackName ?? "?"}
                    {game.resultTag && <span className="ml-1 font-medium">{game.resultTag}</span>}
                    {game.lastError && (
                      <p className="text-xs text-destructive">{game.lastError}</p>
                    )}
                  </td>
                  <td className="py-2 pr-2">{game.moveCount}</td>
                  <td className="py-2 pr-2">
                    <GameStatusBadge status={game.status} t={t} />
                  </td>
                  <td className="py-2">
                    <Button variant="outline" size="sm" onClick={() => onMatch(game)}>
                      {game.status === "UNMATCHED" ? t("matchAction") : t("rematchAction")}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function GameStatusBadge({ status, t }: { status: GameRow["status"]; t: T }) {
  const variant =
    status === "UNMATCHED"
      ? ("destructive" as const)
      : status === "LIVE"
        ? ("default" as const)
        : ("secondary" as const);
  return <Badge variant={variant}>{t(`gameStatus_${status}`)}</Badge>;
}

// --- Manual match dialog -------------------------------------------------------

function MatchDialog({
  base,
  game,
  targets,
  linkedTargetIds,
  onClose,
  onChanged,
  t,
}: {
  base: string;
  game: GameRow | null;
  targets: MatchTarget[];
  linkedTargetIds: Set<string>;
  onClose: () => void;
  onChanged: () => Promise<void>;
  t: T;
}) {
  const [selected, setSelected] = useState<string>(
    () => game?.pairingId ?? game?.boardPairingId ?? "",
  );
  const [saving, setSaving] = useState(false);

  // Preselect the game's current link whenever a different game is opened
  // (adjusting state during render instead of a prop-mirroring effect).
  const [prevGame, setPrevGame] = useState(game);
  if (game !== prevGame) {
    setPrevGame(game);
    setSelected(game?.pairingId ?? game?.boardPairingId ?? "");
  }

  const currentLink = game?.pairingId ?? game?.boardPairingId ?? null;
  const available = targets.filter((tg) => tg.id === currentLink || !linkedTargetIds.has(tg.id));

  const submit = async (clear: boolean) => {
    if (!game) return;
    const target = clear ? null : targets.find((tg) => tg.id === selected) ?? null;
    if (!clear && !target) return;
    setSaving(true);
    try {
      const res = await apiFetch(`${base}/games/${game.id}/match`, {
        method: "POST",
        body: {
          pairingId: target?.kind === "pairing" ? target.id : null,
          boardPairingId: target?.kind === "boardPairing" ? target.id : null,
        },
        parse: "none",
        errorBody: "lenient",
      });
      if (!res.ok) {
        toast.error(res.error ?? t("matchFailed"));
        return;
      }
      toast.success(clear ? t("matchCleared") : t("matchSaved"));
      onClose();
      await onChanged();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={game !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("matchDialogTitle")}</DialogTitle>
          <DialogDescription>
            {game ? `${game.whiteName ?? "?"} – ${game.blackName ?? "?"}` : ""}
          </DialogDescription>
        </DialogHeader>
        {available.length === 0 ? (
          <p className="text-sm text-[color:var(--bg-muted)]">{t("matchNoTargets")}</p>
        ) : (
          <div className="space-y-1">
            <Label htmlFor="broadcast-match-target">{t("matchTarget")}</Label>
            <Select value={selected} onValueChange={(v) => setSelected(v ?? "")}>
              <SelectTrigger id="broadcast-match-target">
                <SelectValue placeholder={t("matchTargetPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {available.map((target) => (
                  <SelectItem key={target.id} value={target.id}>
                    {target.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="flex justify-end gap-2">
          {currentLink && (
            <Button variant="outline" disabled={saving} onClick={() => void submit(true)}>
              {t("matchClear")}
            </Button>
          )}
          <Button disabled={saving || !selected} onClick={() => void submit(false)}>
            {saving && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
            {t("matchSave")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
