"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Link2, Loader2, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PublicConnection } from "@/lib/offline/sync-connection";
import { connectServer, disconnectServer, fetchConnection, refusalText, type ConnectionAnswer } from "./sync-api";

export const DEFAULT_SERVER_URL = "https://openpairing.org";

/**
 * The connection to openpairing.org (Phase 3b, A.3): server URL and a
 * personal API token made there; once connected who it belongs to, the
 * server's version, a newer offline app when there is one, Disconnect.
 */
export function ConnectionCard({
  connection,
  onChange,
}: {
  connection: PublicConnection | null;
  onChange: (connection: PublicConnection | null) => void;
}) {
  const t = useTranslations("offlineBinary");
  const [baseUrl, setBaseUrl] = useState(connection?.baseUrl ?? DEFAULT_SERVER_URL);
  const [token, setToken] = useState("");
  const [working, setWorking] = useState(false);
  const [check, setCheck] = useState<ConnectionAnswer | null>(null);

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    setWorking(true);
    try {
      const r = await connectServer(baseUrl, token);
      if (!r.ok) {
        toast.error(refusalText(r, t("connect.failed")));
        return;
      }
      setToken("");
      setCheck(r.data);
      onChange(r.data.connection);
      toast.success(t("connect.connected", { name: r.data.connection?.account.name ?? r.data.connection?.account.email ?? "" }));
    } catch {
      toast.error(t("connect.failed"));
    } finally {
      setWorking(false);
    }
  }

  async function handleCheck() {
    setWorking(true);
    try {
      const r = await fetchConnection(true);
      if (!r.ok) toast.error(refusalText(r, t("connect.checkFailed")));
      else setCheck(r.data);
    } catch {
      toast.error(t("connect.checkFailed"));
    } finally {
      setWorking(false);
    }
  }

  async function handleDisconnect() {
    setWorking(true);
    try {
      const r = await disconnectServer();
      if (!r.ok) {
        toast.error(r.error || t("connect.disconnectFailed"));
        return;
      }
      setCheck(null);
      onChange(null);
      toast.success(t("connect.disconnected"));
    } catch {
      toast.error(t("connect.disconnectFailed"));
    } finally {
      setWorking(false);
    }
  }

  const release = check?.server?.release ?? null;
  const updateAvailable = Boolean(release && check?.appVersion && release.version !== check.appVersion);

  return (
    <Card data-testid="sync-connection-card">
      <CardHeader>
        <CardTitle>{t("connect.title")}</CardTitle>
        <CardDescription>{t("connect.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {connection ? (
          <>
            <p className="text-sm" data-testid="sync-connected-as">
              {t("connect.connectedAs", {
                name: connection.account.name ?? connection.account.email ?? "?",
                server: connection.baseUrl,
              })}
            </p>
            {check?.server ? (
              <ul className="text-sm text-muted-foreground space-y-1">
                <li>{t("connect.serverVersion", { version: check.server.release?.version ?? "?" })}</li>
                {check.versionCode ? <li className="text-destructive">{t(`errors.${check.versionCode === "SERVER_OUTDATED" ? "SERVER_OUTDATED" : "OFFLINE_APP_OUTDATED"}`)}</li> : null}
                {updateAvailable ? (
                  <li>
                    {t("connect.updateAvailable", { version: release?.version ?? "" })}{" "}
                    <a href={`${connection.baseUrl}/download`} className="underline underline-offset-2" target="_blank" rel="noreferrer">
                      {t("connect.download")}
                    </a>
                  </li>
                ) : null}
              </ul>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={handleCheck} disabled={working}>
                {working ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                {t("connect.check")}
              </Button>
              <Button type="button" variant="outline" onClick={handleDisconnect} disabled={working}>
                <Unlink className="size-4" aria-hidden="true" />
                {t("connect.disconnect")}
              </Button>
            </div>
          </>
        ) : (
          <form onSubmit={handleConnect} className="space-y-3" data-testid="sync-connect-form">
            <div className="space-y-1">
              <Label htmlFor="sync-server-url">{t("connect.serverUrl")}</Label>
              <Input id="sync-server-url" type="url" dir="ltr" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} required autoComplete="url" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sync-token">{t("connect.token")}</Label>
              <Input id="sync-token" type="password" dir="ltr" value={token} onChange={(e) => setToken(e.target.value)} required autoComplete="off" aria-describedby="sync-token-help" />
              <p id="sync-token-help" className="text-xs text-muted-foreground">
                {t("connect.tokenHelp")}
              </p>
            </div>
            <Button type="submit" disabled={working || !token.trim()}>
              {working ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
              {t("connect.submit")}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
