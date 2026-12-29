"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { BlockedAction } from "@/components/blocks/use-blocked-action";
import { getMissedRounds, putMissedRounds, type LateEntryEntity } from "./late-entry-api";
import {
  changedMissedRounds,
  initialEdit,
  type LateEntryResult,
  type MissedRoundsEdit,
  type MissedRoundsState,
} from "./late-entry-logic";

/**
 * The missed rounds of an existing player / team (GET …/missed-rounds),
 * loaded when the edit sheet opens (`entityId` set and `enabled`), the
 * arbiter's changes, and the save: a PUT of the changed rounds only, an
 * explained block (FIDE mode) through the view's BlockedActionDialog, a toast.
 */
export function useMissedRoundsEditor(
  tournamentId: string,
  entity: LateEntryEntity,
  entityId: string | null,
  enabled: boolean,
  blocked: BlockedAction,
) {
  const tl = useTranslations("tournament");
  const [state, setState] = useState<MissedRoundsState | null>(null);
  const [edit, setEdit] = useState<MissedRoundsEdit>({});
  const [saving, setSaving] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled || !entityId) return;
    const controller = new AbortController();
    getMissedRounds(tournamentId, entity, entityId, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) return;
        setState(res.data);
        setEdit(initialEdit(res.data));
      })
      .catch(() => {
        // Aborted (sheet closed) or offline: no section.
      });
    return () => controller.abort();
  }, [tournamentId, entity, entityId, enabled, nonce]);

  // Another entrant or a closed sheet drops the previous answer (adjusting
  // state during render).
  const key = enabled && entityId ? entityId : null;
  const [prevKey, setPrevKey] = useState(key);
  if (key !== prevKey) {
    setPrevKey(key);
    setState(null);
    setEdit({});
  }

  function change(roundNumber: number, result: LateEntryResult | null) {
    setEdit((e) => ({ ...e, [roundNumber]: result }));
  }

  const changes = changedMissedRounds(state, edit);

  async function save() {
    if (!entityId || changes.length === 0) return;
    setSaving(true);
    try {
      await blocked.run(
        (acks) => putMissedRounds(tournamentId, entity, entityId, changes, acks),
        {
          onSuccess: () => {
            toast.success(tl("lateEntry.saved"));
            setNonce((n) => n + 1);
          },
          onError: (res) => {
            toast.error(res.error || tl("lateEntry.saveFailed"));
          },
        },
      );
    } catch {
      toast.error(tl("lateEntry.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  return { state, edit, change, save, saving, dirty: changes.length > 0 };
}
