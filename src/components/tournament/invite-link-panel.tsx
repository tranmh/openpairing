"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useOrigin } from "@/lib/url/use-origin";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Copy, Check, Link as LinkIcon, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";

interface InviteLinkPanelProps {
  tournamentId: string;
  publicSlug: string;
  isInviteOnly: boolean;
  registrationToken: string | null;
  registrationOpen: boolean;
}

export function InviteLinkPanel({
  tournamentId,
  publicSlug,
  isInviteOnly,
  registrationToken: initialToken,
  registrationOpen,
}: InviteLinkPanelProps) {
  const t = useTranslations("tournament");
  const [token, setToken] = useState(initialToken);
  const [copiedPublic, setCopiedPublic] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [loading, setLoading] = useState(false);
  // "" during SSR/hydration, window.location.origin afterwards (no mismatch).
  const origin = useOrigin();

  const publicUrl = `${origin}/public/tournaments/${publicSlug}`;
  const inviteUrl = token
    ? `${publicUrl}/register?invite=${encodeURIComponent(token)}`
    : null;

  async function copyToClipboard(text: string, type: "public" | "invite") {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard refused (permission, focus): say so; the URL stays visible.
      toast.error(t("copyLinkFailed"));
      return;
    }
    if (type === "public") {
      setCopiedPublic(true);
      setTimeout(() => setCopiedPublic(false), 2000);
    } else {
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    }
  }

  async function generateToken() {
    setLoading(true);
    try {
      const res = await apiFetch<{ registrationToken: string | null }>(
        `/api/tournaments/${tournamentId}/invite-token`,
        { method: "POST", errorBody: "skip" },
      );
      if (!res.ok) throw new Error();
      const data = res.data;
      setToken(data.registrationToken);
      toast.success(t("inviteLinkGenerated"));
    } catch {
      toast.error(t("inviteLinkError"));
    } finally {
      setLoading(false);
    }
  }

  async function revokeToken() {
    setLoading(true);
    try {
      const res = await apiFetch(`/api/tournaments/${tournamentId}/invite-token`, {
        method: "DELETE",
        parse: "none",
        errorBody: "skip",
      });
      if (!res.ok) throw new Error();
      setToken(null);
      toast.success(t("inviteLinkRevoked"));
    } catch {
      toast.error(t("inviteLinkError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex items-center gap-2">
          <LinkIcon className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-medium">{t("publicUrl")}</span>
        </div>
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded bg-muted px-2 py-1 text-xs">
            {publicUrl}
          </code>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            aria-label={t("copyPublicUrl")}
            title={t("copyPublicUrl")}
            onClick={() => copyToClipboard(publicUrl, "public")}
          >
            {copiedPublic ? (
              <Check className="h-4 w-4 text-green-600" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
          </Button>
        </div>

        {isInviteOnly && registrationOpen && (
          <>
            <div className="border-t pt-3">
              <div className="flex items-center gap-2">
                <LinkIcon className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">{t("inviteLink")}</span>
              </div>
            </div>
            {inviteUrl ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded bg-muted px-2 py-1 text-xs">
                    {inviteUrl}
                  </code>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={t("copyInviteLink")}
                    title={t("copyInviteLink")}
                    onClick={() => copyToClipboard(inviteUrl, "invite")}
                  >
                    {copiedInvite ? (
                      <Check className="h-4 w-4 text-green-600" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={generateToken}
                    disabled={loading}
                  >
                    <RefreshCw className="mr-1 h-3 w-3" />
                    {t("regenerateInviteLink")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={revokeToken}
                    disabled={loading}
                  >
                    <Trash2 className="mr-1 h-3 w-3" />
                    {t("revokeInviteLink")}
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={generateToken}
                disabled={loading}
              >
                {t("generateInviteLink")}
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
