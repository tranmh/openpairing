import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { offerExpired, readAccommodations } from "@/lib/accommodation/schema";

/** The hotels the organiser names. Booking is between the guest and the hotel. */
export async function Accommodations({ text }: { text: string | null }) {
  const hotels = readAccommodations(text);
  if (hotels.length === 0) return null;
  const [t, format] = await Promise.all([getTranslations("accommodation"), getFormat()]);
  return (
    <section id="hotels" data-testid="hotels" style={{ marginTop: 28 }}>
      <h2 className="bg-h2" style={{ marginBottom: 6 }}>{t("title")}</h2>
      <p style={{ margin: "0 0 12px", fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{t("bookingNote")}</p>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))" }}>
        {hotels.map((h, i) => {
          const expired = offerExpired(h);
          const facts: [string, React.ReactNode][] = [
            [t("fields.address"), h.address],
            [t("fields.distanceKm"), h.distanceKm === undefined ? undefined : `${format.number(h.distanceKm, { maximumFractionDigits: 1 })} km`],
            [t("fields.price"), h.price && (expired ? <s>{h.price}</s> : h.price)],
            [t("fields.code"), h.code],
            [t("fields.until"), h.until && format.day(h.until)],
            [t("fields.contact"), h.contact],
          ];
          return (
            <li key={i} className="bg-panel" style={{ padding: 14, fontSize: "0.8125rem", overflowWrap: "anywhere" }}>
              <h3 style={{ margin: "0 0 8px", fontSize: "0.9375rem", fontWeight: 600 }}>{h.name}</h3>
              {expired && (
                <p style={{ margin: "0 0 8px" }}>
                  <span className="bg-tag err" data-testid="offer-expired">{t("expired")}</span>
                </p>
              )}
              <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 10px" }}>
                {facts.filter(([, v]) => v).map(([label, value]) => (
                  <div key={label} style={{ display: "contents" }}>
                    <dt style={{ color: "var(--bg-muted)" }}>{label}</dt>
                    <dd style={{ margin: 0 }}>{value}</dd>
                  </div>
                ))}
              </dl>
              {h.url && (
                <p style={{ margin: "10px 0 0" }}>
                  <a href={h.url} target="_blank" rel="noopener noreferrer nofollow" style={{ textDecoration: "underline" }} aria-label={`${t("toHotel")}: ${h.name}`}>
                    {t("toHotel")}
                  </a>
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
