import type { ReactNode } from "react";
import { StatusBar, type StatusKind } from "./status-bar";

interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  status?: StatusKind;
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, status, actions }: PageHeaderProps) {
  return (
    <div
      style={{
        padding: "28px 32px 18px",
        background: "var(--bg-bg)",
        borderBottom: "1px solid var(--bg-rule)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 14,
          justifyContent: "space-between",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h1 className="bg-h1">{title}</h1>
          {(subtitle || status) && (
            <div
              style={{
                color: "var(--bg-muted)",
                marginTop: 6,
                fontSize: "0.8125rem",
                display: "flex",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              {subtitle}
              {status && <StatusBar status={status} />}
            </div>
          )}
        </div>
        {actions && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{actions}</div>}
      </div>
    </div>
  );
}
