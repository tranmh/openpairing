"use client";

import type { LocalSyncEntry } from "@/lib/offline/binary-sync";
import { canManageTournaments } from "@/lib/roles";
import type { PublicConnection } from "@/lib/offline/sync-connection";
import type { HelloView } from "@/lib/offline/hello";
import { HelloCard } from "./hello-card";
import { ConnectionCard } from "./connection-card";
import { LocalSyncList } from "./local-sync-list";
import { RatingListsCard } from "./rating-lists-card";
import { TakeOfflineList } from "./take-offline-list";
import { useOfflineSync } from "./use-offline-sync";

/** The client body of the Offline & Sync page (docs/plans/offline-single-binary.md, Phase 3b, B). */
export function OfflineSyncPage({ initial }: { initial: { connection: PublicConnection | null; entries: LocalSyncEntry[]; hello?: HelloView } }) {
  const { connection, setConnection, entries, busy, act, refresh } = useOfflineSync(initial);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        <ConnectionCard
          connection={connection}
          onChange={(c) => {
            setConnection(c);
            void refresh().catch(() => undefined);
          }}
        />
        <LocalSyncList entries={entries} busy={busy} onAction={act} serverUrl={connection?.baseUrl ?? null} />
      </div>
      <div className="space-y-4">
        {connection ? <TakeOfflineList busy={busy} onAction={act} serverUrl={connection.baseUrl} /> : null}
        <RatingListsCard connected={connection !== null} arbiterAccount={connection === null || canManageTournaments(connection.account.role)} />
        {initial.hello ? <HelloCard initial={initial.hello} /> : null}
      </div>
    </div>
  );
}
