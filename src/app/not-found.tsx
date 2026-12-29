import Link from "next/link";
import { Compass } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Navbar } from "@/components/nav/navbar";

export default async function NotFound() {
  const t = await getTranslations("errorPage");

  return (
    <div className="bg">
      <Navbar variant="public" />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "120px 24px 80px",
          gap: 18,
          textAlign: "center",
        }}
      >
        <div
          style={{
            width: 56,
            height: 56,
            border: "2px solid var(--bg-rule2)",
            background: "var(--bg-surface)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--bg-muted)",
          }}
        >
          <Compass size={28} aria-hidden="true" />
        </div>
        <h1 className="bg-h1" style={{ fontSize: 32 }}>
          {t("notFoundTitle")}
        </h1>
        <p
          style={{
            color: "var(--bg-muted)",
            fontSize: 14,
            margin: 0,
            maxWidth: 420,
          }}
        >
          {t("notFoundDescription")}
        </p>
        <Link href="/" className="bg-btn acc" style={{ textDecoration: "none" }}>
          {t("goHome")}
        </Link>
      </div>
    </div>
  );
}
