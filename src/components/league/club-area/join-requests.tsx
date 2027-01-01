"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { decideJoinRequest } from "@/components/league/rating/rating-api";
import { useClubAction } from "@/components/league/rating/use-club-action";
import { Button } from "@/components/ui/button";

export interface JoinRequestItem {
  id: string;
  name: string;
  message: string | null;
  requestedAt: Date;
}

/** The open requests to join, for the club's admins. `unlinked`: the members without an account. */
export function JoinRequests({ clubId, requests, unlinked }: { clubId: string; requests: JoinRequestItem[]; unlinked: { id: string; name: string }[] }) {
  return (
    <ul className="divide-y text-sm" data-testid="club-join-requests">
      {requests.map((r) => (
        <Request key={r.id} clubId={clubId} request={r} unlinked={unlinked} />
      ))}
    </ul>
  );
}

function Request({ clubId, request, unlinked }: { clubId: string; request: JoinRequestItem; unlinked: { id: string; name: string }[] }) {
  const t = useTranslations("clubJoin");
  const format = useFormat();
  const { busy, run } = useClubAction();
  // Entered by name before the account existed: most likely the same person.
  const [memberId, setMemberId] = useState(unlinked.find((m) => m.name.trim().toLowerCase() === request.name.trim().toLowerCase())?.id ?? "");
  const decide = (action: "accept" | "decline") => void run(() => decideJoinRequest(clubId, request.id, { action, memberId: memberId || null }));
  return (
    <li className="space-y-2 py-3" data-testid={`club-join-${request.id}`}>
      <p>
        <span className="font-medium">{request.name}</span> <span className="text-muted-foreground">{format.date(request.requestedAt)}</span>
      </p>
      {request.message && <p className="whitespace-pre-line break-words">{request.message}</p>}
      <div className="flex flex-wrap items-end gap-2">
        {unlinked.length > 0 && (
          <label className="bg-field">
            <span className="bg-label">{t("asMember")}</span>
            <select className="bg-input" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
              <option value="">{t("newMember")}</option>
              {unlinked.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button type="button" size="sm" disabled={busy} onClick={() => decide("accept")}>
          {t("accept")}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => decide("decline")}>
          {t("decline")}
        </Button>
      </div>
    </li>
  );
}
