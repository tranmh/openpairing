"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { X, Pencil, Trash2, Users } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

interface PlayerOption {
  id: string;
  name: string;
  startingRank: number;
  subgroupId: string | null;
}

export interface SubgroupRow {
  id: string;
  name: string;
  players: { id: string; name: string; startingRank: number }[];
}

interface SubgroupManagerProps {
  tournamentId: string;
  players: PlayerOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Latest subgroup list after any change — parent keeps its column in sync. */
  onSubgroupsChange: (subgroups: SubgroupRow[]) => void;
  /** Member assignments changed — parent should re-fetch its players. */
  onMembersChanged: () => void;
  /** Engine of the tournament — non-bbp engines never apply the preference. */
  pairingEngine?: string;
  /** FIDE-mode hard lock active — the preference is skipped at generation. */
  fideModeActive?: boolean;
}

async function loadSubgroups(tournamentId: string): Promise<SubgroupRow[] | null> {
  const res = await apiFetch<SubgroupRow[]>(`/api/tournaments/${tournamentId}/subgroups`, {
    errorBody: "skip",
  });
  return res.ok ? res.data : null;
}

/**
 * Manage Swiss subgroups: create / rename / delete groups and edit their
 * member sets (docs/plans/swiss-subgroup-pairing-preference.md). Players
 * tied on points prefer opponents from their own subgroup during round
 * generation — a soft preference applied after bbpPairings runs.
 */
export function SubgroupManager({
  tournamentId,
  players,
  open,
  onOpenChange,
  onSubgroupsChange,
  onMembersChanged,
  pairingEngine,
  fideModeActive = false,
}: SubgroupManagerProps) {
  const t = useTranslations("subgroups");
  const tc = useTranslations("common");

  const [subgroups, setSubgroups] = useState<SubgroupRow[]>([]);
  const [newName, setNewName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [editingMembersId, setEditingMembersId] = useState<string | null>(null);
  const [memberDraft, setMemberDraft] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const applySubgroups = useCallback(
    (rows: SubgroupRow[]) => {
      setSubgroups(rows);
      onSubgroupsChange(rows);
    },
    [onSubgroupsChange],
  );

  // Re-fetch after a create / rename / delete / member edit.
  const fetchSubgroups = useCallback(async () => {
    const rows = await loadSubgroups(tournamentId);
    if (rows) applySubgroups(rows);
  }, [tournamentId, applySubgroups]);

  // (Re)load whenever the dialog opens; the cancel flag drops a stale response.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    loadSubgroups(tournamentId).then((rows) => {
      if (!cancelled && rows) applySubgroups(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [open, tournamentId, applySubgroups]);

  async function handleCreate() {
    const name = newName.trim();
    if (!name) return;
    setSaving(true);
    try {
      // Lenient error body (was `.catch(() => null)`): only `error` is read,
      // through `?.`, so `{}` answers it exactly like null did.
      const res = await apiFetch(`/api/tournaments/${tournamentId}/subgroups`, {
        method: "POST",
        body: { name },
        parse: "none",
        errorBody: "lenient",
      });
      if (res.ok) {
        setNewName("");
        await fetchSubgroups();
      } else {
        toast.error(res.error || t("saveFailed"));
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleRename(subgroupId: string) {
    const name = renameValue.trim();
    if (!name) return;
    setSaving(true);
    try {
      const res = await apiFetch(
        `/api/tournaments/${tournamentId}/subgroups/${subgroupId}`,
        {
          method: "PATCH",
          body: { name },
          parse: "none",
          errorBody: "lenient",
        },
      );
      if (res.ok) {
        setRenamingId(null);
        await fetchSubgroups();
      } else {
        toast.error(res.error || t("saveFailed"));
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(subgroupId: string) {
    setSaving(true);
    try {
      const res = await apiFetch(
        `/api/tournaments/${tournamentId}/subgroups/${subgroupId}`,
        { method: "DELETE", parse: "none", errorBody: "lenient" },
      );
      if (res.ok) {
        if (editingMembersId === subgroupId) setEditingMembersId(null);
        await fetchSubgroups();
        onMembersChanged();
      } else {
        toast.error(res.error || t("saveFailed"));
      }
    } finally {
      setSaving(false);
    }
  }

  function startEditMembers(subgroup: SubgroupRow) {
    setEditingMembersId(subgroup.id);
    setMemberDraft(new Set(subgroup.players.map((p) => p.id)));
  }

  async function handleSaveMembers(subgroupId: string) {
    setSaving(true);
    try {
      const res = await apiFetch(
        `/api/tournaments/${tournamentId}/subgroups/${subgroupId}/players`,
        {
          method: "PUT",
          body: { playerIds: [...memberDraft] },
          parse: "none",
          errorBody: "lenient",
        },
      );
      if (res.ok) {
        setEditingMembersId(null);
        await fetchSubgroups();
        onMembersChanged();
      } else {
        toast.error(res.error || t("saveFailed"));
      }
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const sortedPlayers = [...players].sort(
    (a, b) => a.startingRank - b.startingRank,
  );
  const nameById = new Map(subgroups.map((s) => [s.id, s.name]));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-background rounded-lg shadow-lg w-full max-w-lg p-6 max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{t("title")}</h2>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} aria-label={tc("close")}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <p className="text-sm text-muted-foreground mb-2">{t("description")}</p>

        {pairingEngine && pairingEngine !== "BBP_PAIRINGS" && (
          <p
            role="alert"
            className="text-sm mb-2"
            style={{ color: "var(--bg-warn)" }}
          >
            {t("requiresBbp")}
          </p>
        )}
        {fideModeActive && (
          <p
            role="alert"
            className="text-sm mb-2"
            style={{ color: "var(--bg-warn)" }}
          >
            {t("fideModeInactive")}
          </p>
        )}

        <div className="flex-1 overflow-y-auto mb-4 space-y-2">
          {subgroups.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              {t("noSubgroups")}
            </p>
          ) : (
            subgroups.map((sg) => (
              <div key={sg.id} className="rounded-md border px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  {renamingId === sg.id ? (
                    <span className="flex items-center gap-2 flex-1">
                      <input
                        className="bg-input flex-1"
                        style={{ fontSize: "0.8125rem", padding: "4px 8px" }}
                        value={renameValue}
                        maxLength={50}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleRename(sg.id);
                          if (e.key === "Escape") setRenamingId(null);
                        }}
                        aria-label={t("renameSubgroup")}
                        autoFocus
                      />
                      <Button size="sm" onClick={() => handleRename(sg.id)} disabled={saving || !renameValue.trim()}>
                        {tc("save")}
                      </Button>
                    </span>
                  ) : (
                    <span className="text-sm font-medium flex-1">
                      {sg.name}{" "}
                      <span className="text-muted-foreground">
                        ({t("memberCount", { count: sg.players.length })})
                      </span>
                    </span>
                  )}
                  <span className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t("editMembers")}
                      title={t("editMembers")}
                      onClick={() =>
                        editingMembersId === sg.id
                          ? setEditingMembersId(null)
                          : startEditMembers(sg)
                      }
                    >
                      <Users className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t("renameSubgroup")}
                      title={t("renameSubgroup")}
                      onClick={() => {
                        setRenamingId(sg.id);
                        setRenameValue(sg.name);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t("deleteSubgroup")}
                      title={t("deleteSubgroup")}
                      disabled={saving}
                      onClick={() => handleDelete(sg.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" style={{ color: "var(--bg-err)" }} />
                    </Button>
                  </span>
                </div>

                {editingMembersId === sg.id && (
                  <div className="mt-2 border-t pt-2">
                    <div className="max-h-48 overflow-y-auto space-y-1">
                      {sortedPlayers.map((p) => {
                        const otherGroup =
                          p.subgroupId && p.subgroupId !== sg.id
                            ? nameById.get(p.subgroupId)
                            : null;
                        return (
                          <Label
                            key={p.id}
                            className="flex items-center gap-2 text-sm font-normal"
                          >
                            <Checkbox
                              checked={memberDraft.has(p.id)}
                              onCheckedChange={(checked) => {
                                setMemberDraft((prev) => {
                                  const next = new Set(prev);
                                  if (checked) next.add(p.id);
                                  else next.delete(p.id);
                                  return next;
                                });
                              }}
                            />
                            {p.startingRank}. {p.name}
                            {otherGroup && (
                              <span className="text-muted-foreground">
                                ({otherGroup})
                              </span>
                            )}
                          </Label>
                        );
                      })}
                    </div>
                    <div className="flex justify-end gap-2 mt-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingMembersId(null)}
                      >
                        {tc("cancel")}
                      </Button>
                      <Button
                        size="sm"
                        disabled={saving}
                        onClick={() => handleSaveMembers(sg.id)}
                      >
                        {t("saveMembers")}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="border-t pt-4 flex items-center gap-2">
          <input
            className="bg-input flex-1"
            style={{ fontSize: "0.8125rem", padding: "6px 8px" }}
            placeholder={t("newSubgroupPlaceholder")}
            value={newName}
            maxLength={50}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCreate();
            }}
            aria-label={t("newSubgroupPlaceholder")}
          />
          <Button size="sm" onClick={handleCreate} disabled={saving || !newName.trim()}>
            {t("addSubgroup")}
          </Button>
        </div>
      </div>
    </div>
  );
}
