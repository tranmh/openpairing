import { getTranslations } from "next-intl/server";

export default async function PublicArbiterLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const tc = await getTranslations("common");
  return (
    <div className="bg">
      {children}
      <footer
        style={{
          borderTop: "1px solid var(--bg-rule)",
          padding: "16px 32px",
          textAlign: "center",
          fontSize: 12,
          color: "var(--bg-muted)",
          fontFamily: "var(--bg-mono)",
          letterSpacing: ".04em",
        }}
      >
        {tc("poweredBy")}
        {" · "}
        <a
          href="/help"
          style={{ color: "var(--bg-muted)", textDecoration: "underline" }}
        >
          {tc("help")}
        </a>
      </footer>
    </div>
  );
}
