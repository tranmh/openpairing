import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Navbar } from "@/components/nav/navbar";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const tPage = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: tPage("datenschutz") }) };
}

const SECTIONS = [
  "s1",
  "s2",
  "s3",
  "s4",
  "s5",
  "s6",
  "s7",
  "s8",
  "s9",
  "s10",
  "s11",
  "s12",
  "s13",
  "s14",
  "s15",
  "s16",
  "s17",
  "s18",
] as const;

export default async function DatenschutzPage() {
  const t = await getTranslations("legal.datenschutz");

  return (
    <div className="bg">
      <Navbar variant="public" />
      <article
        style={{
          maxWidth: 780,
          margin: "0 auto",
          padding: "40px 32px 64px",
        }}
      >
        <header style={{ marginBottom: 24 }}>
          <h1 className="bg-h1" style={{ fontSize: 32 }}>
            {t("title")}
          </h1>
          <p
            style={{
              color: "var(--bg-muted)",
              marginTop: 8,
              fontSize: 14,
              lineHeight: 1.6,
            }}
          >
            {t("intro")}
          </p>
        </header>

        {SECTIONS.map((s) => (
          <section key={s} style={{ marginTop: 22 }}>
            <h3
              style={{
                fontSize: 15,
                margin: "0 0 6px",
                fontWeight: 600,
                letterSpacing: "-.01em",
              }}
            >
              {t(`${s}Heading`)}
            </h3>
            <p
              style={{
                color: "var(--bg-ink2)",
                fontSize: 13,
                lineHeight: 1.6,
                margin: 0,
              }}
            >
              {t(`${s}Content`)}
            </p>
          </section>
        ))}

        <p
          style={{
            marginTop: 32,
            fontFamily: "var(--bg-mono)",
            fontSize: 11,
            color: "var(--bg-muted)",
          }}
        >
          {t("updatedAt")}
        </p>
      </article>
    </div>
  );
}
