"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/client/api-fetch";

interface Props {
  profileKey: string;
  playerName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function SplitPlayerModal({ profileKey, playerName, open, onOpenChange, onSuccess }: Props) {
  const t = useTranslations("account.split");
  const [email, setEmail] = useState("");
  const [name, setName] = useState(playerName);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      // The success body is parsed (a non-JSON 2xx lands in the catch) but not used.
      const res = await apiFetch(`/api/account/players/${encodeURIComponent(profileKey)}/split`, {
        method: "POST",
        body: { email, name },
        errorBody: "strict",
      });
      if (res.ok) {
        onSuccess();
        onOpenChange(false);
      } else {
        // Map server error codes to localized messages.
        setError(t(`error.${res.error}` as `error.${string}`));
      }
    } catch {
      setError(t("error.network"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title", { name: playerName })}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{t("body")}</p>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="split-email">{t("emailLabel")}</Label>
            <Input
              id="split-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t("emailPlaceholder")}
              required
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="split-name">{t("nameLabel")}</Label>
            <Input
              id="split-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={playerName}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t("auditWarning")}</p>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            {t("cancel")}
          </Button>
          <Button onClick={submit} disabled={submitting || !email}>
            {submitting ? t("submitting") : t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
