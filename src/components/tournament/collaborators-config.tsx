"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { getPostInsertPage } from "@/lib/pagination/pagination-state";
import { Plus, Trash2, Search } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";

interface Collaborator {
  id: string;
  permission: "FULL" | "OPERATIONS";
  user: {
    id: string;
    name: string;
    email: string;
  };
}

interface SearchResult {
  id: string;
  name: string;
  email: string;
}

interface CollaboratorsConfigProps {
  tournamentId: string;
}

const PAGE_SIZE = 10;

async function fetchCollaborators(tournamentId: string): Promise<Collaborator[] | null> {
  const res = await apiFetch<Collaborator[]>(`/api/tournaments/${tournamentId}/collaborators`, {
    errorBody: "skip",
  });
  return res.ok ? res.data : null;
}

export function CollaboratorsConfig({ tournamentId }: CollaboratorsConfigProps) {
  const t = useTranslations("tournament");
  const tc = useTranslations("common");
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searching, setSearching] = useState(false);
  const [selectedPermission, setSelectedPermission] = useState<"FULL" | "OPERATIONS">("OPERATIONS");
  const [adding, setAdding] = useState(false);

  // Re-fetch after an add / update / remove.
  const loadCollaborators = useCallback(async () => {
    const rows = await fetchCollaborators(tournamentId);
    if (rows) setCollaborators(rows);
  }, [tournamentId]);

  // Initial load; the cancel flag drops a stale response.
  useEffect(() => {
    let cancelled = false;
    fetchCollaborators(tournamentId).then((rows) => {
      if (!cancelled && rows) setCollaborators(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [tournamentId]);

  // Every query change resets to page 1, so changing the query never leaves
  // us stranded on a page that no longer exists; a query too short to search
  // clears the previous results.
  function changeSearchQuery(value: string) {
    setSearchQuery(value);
    setPage(1);
    if (value.length < 2) {
      setSearchResults([]);
      setTotal(0);
    }
  }

  // Stable, sorted exclude list keeps the dep array from re-firing on
  // unrelated collaborator-object identity changes (only refetch when the
  // *set* of ids actually changes).
  const excludeIds = collaborators
    .map((c) => c.user.id)
    .sort()
    .join(",");

  useEffect(() => {
    // Short queries were already cleared by changeSearchQuery().
    if (searchQuery.length < 2) return;

    const timeout = setTimeout(async () => {
      setSearching(true);
      try {
        const params = new URLSearchParams({
          q: searchQuery,
          limit: String(PAGE_SIZE),
          offset: String((page - 1) * PAGE_SIZE),
        });
        if (excludeIds) params.set("excludeIds", excludeIds);
        const res = await apiFetch<{ entries: SearchResult[]; total: number }>(
          `/api/users/search?${params.toString()}`,
          { errorBody: "skip" },
        );
        if (res.ok) {
          const data: { entries: SearchResult[]; total: number } = res.data;
          setSearchResults(data.entries);
          setTotal(data.total);
        }
      } finally {
        setSearching(false);
      }
    }, 300);

    return () => clearTimeout(timeout);
  }, [searchQuery, page, excludeIds]);

  async function addCollaborator(userId: string) {
    setAdding(true);
    try {
      const res = await apiFetch(`/api/tournaments/${tournamentId}/collaborators`, {
        method: "POST",
        body: { userId, permission: selectedPermission },
        parse: "none",
        errorBody: "strict",
      });

      if (res.ok) {
        toast.success(t("collaboratorAdded"));
        // Stay on a populated page rather than dropping the user back to
        // the input; the result that was just added is filtered out by
        // the existingIds check on the next fetch.
        const newTotal = Math.max(0, total - 1);
        const nextPage = getPostInsertPage(page, PAGE_SIZE, newTotal);
        if (nextPage === null) {
          changeSearchQuery("");
        } else if (nextPage !== page) {
          setPage(nextPage);
        }
        await loadCollaborators();
      } else {
        toast.error(res.error || tc("error"));
      }
    } finally {
      setAdding(false);
    }
  }

  async function updatePermission(collaboratorId: string, permission: "FULL" | "OPERATIONS") {
    const res = await apiFetch(`/api/tournaments/${tournamentId}/collaborators/${collaboratorId}`, {
      method: "PUT",
      body: { permission },
      parse: "none",
      errorBody: "strict",
    });

    if (res.ok) {
      toast.success(t("collaboratorUpdated"));
      await loadCollaborators();
    } else {
      toast.error(res.error || tc("error"));
    }
  }

  async function removeCollaborator(collaboratorId: string) {
    if (!confirm(t("confirmRemoveCollaborator"))) return;

    const res = await apiFetch(`/api/tournaments/${tournamentId}/collaborators/${collaboratorId}`, {
      method: "DELETE",
      parse: "none",
      errorBody: "strict",
    });

    if (res.ok) {
      toast.success(t("collaboratorRemoved"));
      await loadCollaborators();
    } else {
      toast.error(res.error || tc("error"));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("collaborators")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Add collaborator */}
        <div className="space-y-3">
          <h3 className="text-sm font-medium">{t("addCollaborator")}</h3>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label={t("searchArbiters")}
                placeholder={t("searchArbiters")}
                value={searchQuery}
                onChange={(e) => changeSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select
              value={selectedPermission}
              onValueChange={(v) => setSelectedPermission(v as "FULL" | "OPERATIONS")}
            >
              <SelectTrigger className="w-[180px]" aria-label={t("newCollaboratorPermission")}>
                <SelectValue>
                  {selectedPermission === "FULL" ? t("permissionFull") : t("permissionOperations")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="FULL">{t("permissionFull")}</SelectItem>
                <SelectItem value="OPERATIONS">{t("permissionOperations")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <p className="text-xs text-muted-foreground">{t("searchArbitersHint")}</p>

          {/* Search results dropdown */}
          {searchQuery.length >= 2 && (
            <div className="space-y-2">
              <div className="rounded-md border">
                {searching ? (
                  <p className="p-3 text-sm text-muted-foreground">{tc("loading")}</p>
                ) : searchResults.length === 0 ? (
                  <p className="p-3 text-sm text-muted-foreground">{t("noArbitersFound")}</p>
                ) : (
                  searchResults.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      className="flex w-full items-center justify-between p-3 text-left hover:bg-muted/50"
                      onClick={() => addCollaborator(user.id)}
                      disabled={adding}
                    >
                      <div>
                        <p className="text-sm font-medium">{user.name}</p>
                        <p className="text-xs text-muted-foreground">{user.email}</p>
                      </div>
                      <Plus className="h-4 w-4 text-muted-foreground" />
                    </button>
                  ))
                )}
              </div>
              <PaginationControls
                page={page}
                pageSize={PAGE_SIZE}
                total={total}
                onPageChange={setPage}
              />
            </div>
          )}
        </div>

        {/* Current collaborators */}
        {collaborators.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-sm font-medium">
              {t("collaborators")} ({collaborators.length})
            </h3>
            <div className="divide-y rounded-md border">
              {collaborators.map((collab) => (
                <div key={collab.id} className="flex items-center justify-between p-3">
                  <div>
                    <p className="text-sm font-medium">{collab.user.name}</p>
                    <p className="text-xs text-muted-foreground">{collab.user.email}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Select
                      value={collab.permission}
                      onValueChange={(v) => updatePermission(collab.id, v as "FULL" | "OPERATIONS")}
                    >
                      <SelectTrigger
                        className="h-8 w-[160px]"
                        aria-label={t("collaboratorPermissionOf", { name: collab.user.name })}
                      >
                        <SelectValue>
                          <Badge variant={collab.permission === "FULL" ? "default" : "secondary"} className="text-xs">
                            {collab.permission === "FULL" ? t("permissionFull") : t("permissionOperations")}
                          </Badge>
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="FULL">
                          <Badge variant="default" className="text-xs">{t("permissionFull")}</Badge>
                        </SelectItem>
                        <SelectItem value="OPERATIONS">
                          <Badge variant="secondary" className="text-xs">{t("permissionOperations")}</Badge>
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("removeCollaboratorNamed", { name: collab.user.name })}
                      title={t("removeCollaboratorNamed", { name: collab.user.name })}
                      onClick={() => removeCollaborator(collab.id)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Permission descriptions */}
        <div className="space-y-2 text-xs text-muted-foreground">
          <p><strong>{t("permissionFull")}:</strong> {t("permissionFullDesc")}</p>
          <p><strong>{t("permissionOperations")}:</strong> {t("permissionOperationsDesc")}</p>
        </div>
      </CardContent>
    </Card>
  );
}
