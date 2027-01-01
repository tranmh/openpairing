import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Navbar } from "@/components/nav/navbar";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { SOURCE_CODE_LABEL, SOURCE_CODE_URL } from "@/lib/source-url";

export async function generateMetadata(): Promise<Metadata> {
  const tPage = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: tPage("impressum") }) };
}

export default async function ImpressumPage() {
  const t = await getTranslations("legal.impressum");

  return (
    <div className="bg">
      <Navbar />
      <article
        style={{
          maxWidth: 780,
          margin: "0 auto",
          padding: "40px 32px 64px",
        }}
      >
        <h1 className="bg-h1" style={{ fontSize: "2rem" }}>
          {t("title")}
        </h1>

        <section className="bg-form-card" style={{ marginTop: 24 }}>
          <h2 className="bg-h3" style={{ marginBottom: 12 }}>{t("myStoryHeading")}</h2>
          <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, margin: 0 }}>
            {t.rich("myStoryContent", {
              club: (chunks) => (
                <a
                  href="https://sfgoeppingen.schachvereine.de"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: "var(--bg-accent)",
                    textDecoration: "underline",
                  }}
                >
                  {chunks}
                </a>
              ),
            })}
          </p>
        </section>

        <h2 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("providerHeading")}
        </h2>
        <address
          style={{
            fontSize: "0.8125rem",
            lineHeight: 1.7,
            fontStyle: "normal",
          }}
        >
          {t("providerName")}
          <br />
          {t("providerStreet")}
          <br />
          {t("providerCity")}
          <br />
          {t("providerCountry")}
        </address>

        <h2 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("contactHeading")}
        </h2>
        <div
          style={{
            fontSize: "0.8125rem",
            lineHeight: 1.7,
          }}
        >
          <p style={{ margin: 0 }}>
            {t("contactEmailLabel")}:{" "}
            <a
              href={`mailto:${t("contactEmail")}`}
              style={{
                color: "var(--bg-accent)",
                textDecoration: "underline",
              }}
            >
              {t("contactEmail")}
            </a>
          </p>
          <p style={{ margin: 0 }}>
            {t("contactPhoneLabel")}: {t("contactPhone")}
          </p>
        </div>

        <h2 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("responsibleHeading")}
        </h2>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: "0.8125rem", margin: 0 }}>
          {t("responsibleNote")}
        </p>

        <h2 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("liabilityHeading")}
        </h2>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: "0.8125rem", margin: 0 }}>
          {t("liabilityContent")}
        </p>

        <h2 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("linksHeading")}
        </h2>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: "0.8125rem", margin: 0 }}>
          {t("linksContent")}
        </p>

        <h2 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("copyrightHeading")}
        </h2>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: "0.8125rem", margin: 0 }}>
          {t("copyrightContent")}
        </p>

        <h2 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("disputeHeading")}
        </h2>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: "0.8125rem", margin: 0 }}>
          {t.rich("disputeContent", {
            a: (chunks) => (
              <a
                href="https://ec.europa.eu/consumers/odr/"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  color: "var(--bg-accent)",
                  textDecoration: "underline",
                }}
              >
                {chunks}
              </a>
            ),
          })}
        </p>

        <h2 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("licenseHeading")}
        </h2>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: "0.8125rem", margin: 0 }}>
          {t.rich("licenseContent", {
            source: SOURCE_CODE_LABEL,
            a: (chunks) => (
              <a
                href={SOURCE_CODE_URL}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  color: "var(--bg-accent)",
                  textDecoration: "underline",
                }}
              >
                {chunks}
              </a>
            ),
          })}
        </p>

        <h2 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("softwareLiabilityHeading")}
        </h2>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: "0.8125rem", margin: 0 }}>
          {t("softwareLiabilityContent")}
        </p>
      </article>
    </div>
  );
}
