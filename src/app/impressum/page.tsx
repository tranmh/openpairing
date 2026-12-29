import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Navbar } from "@/components/nav/navbar";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const tPage = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: tPage("impressum") }) };
}

export default async function ImpressumPage() {
  const t = await getTranslations("legal.impressum");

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
        <h1 className="bg-h1" style={{ fontSize: 32 }}>
          {t("title")}
        </h1>

        <section className="bg-form-card" style={{ marginTop: 24 }}>
          <h4>{t("myStoryHeading")}</h4>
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

        <h3 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("providerHeading")}
        </h3>
        <address
          style={{
            fontFamily: "var(--bg-mono)",
            fontSize: 13,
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

        <h3 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("contactHeading")}
        </h3>
        <div
          style={{
            fontFamily: "var(--bg-mono)",
            fontSize: 13,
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

        <h3 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("responsibleHeading")}
        </h3>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: 13, margin: 0 }}>
          {t("responsibleNote")}
        </p>

        <h3 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("liabilityHeading")}
        </h3>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: 13, margin: 0 }}>
          {t("liabilityContent")}
        </p>

        <h3 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("linksHeading")}
        </h3>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: 13, margin: 0 }}>
          {t("linksContent")}
        </p>

        <h3 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("copyrightHeading")}
        </h3>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: 13, margin: 0 }}>
          {t("copyrightContent")}
        </p>

        <h3 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("disputeHeading")}
        </h3>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: 13, margin: 0 }}>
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

        <h3 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("licenseHeading")}
        </h3>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: 13, margin: 0 }}>
          {t.rich("licenseContent", {
            a: (chunks) => (
              <a
                href="https://github.com/tranmh/openpairing"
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

        <h3 className="bg-h3" style={{ margin: "28px 0 12px" }}>
          {t("softwareLiabilityHeading")}
        </h3>
        <p style={{ color: "var(--bg-ink2)", lineHeight: 1.6, fontSize: 13, margin: 0 }}>
          {t("softwareLiabilityContent")}
        </p>
      </article>
    </div>
  );
}
