"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";

function hostnameFor(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function KioskExternalUrlView({ url }: { url: string }) {
  const t = useTranslations("kiosk");
  const host = useMemo(() => hostnameFor(url), [url]);

  return (
    <div
      data-testid="kiosk-external"
      style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%" }}
    >
      <div
        className="mono"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          padding: "10px 16px",
          fontSize: "0.8125rem",
          letterSpacing: ".06em",
          color: "var(--bg-muted)",
          background: "var(--bg-bg2)",
          borderBottom: "1px solid var(--bg-rule)",
        }}
      >
        <span style={{ flexShrink: 0 }}>{t("externalSource")}</span>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{host}</span>
      </div>
      {/*
        Sandbox omits allow-same-origin on purpose: combined with allow-scripts
        it lets the iframe escape sandboxing per HTML spec, which would let a
        same-origin URL ride the kiosk runner's ambient session. Pages that
        genuinely need access to their own origin's cookies/localStorage will
        appear broken here — that's by design for an unauthenticated kiosk
        embedding arbitrary URLs.
      */}
      <iframe
        src={url}
        title={host}
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-popups allow-forms"
        style={{ flex: 1, width: "100%", border: 0, background: "#fff" }}
      />
    </div>
  );
}
