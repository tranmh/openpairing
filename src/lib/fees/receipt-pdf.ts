import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { localeFormat } from "@/lib/locale-format";
import { A4, MM, PdfSheet, wrapText } from "@/lib/pdf/document";
import type { ReceiptContent } from "./receipt";
import { reasonText } from "./tiers";

/** The receipt on one A4 sheet, from its snapshot alone: the same today and in ten years. */
export async function receiptPdf(content: ReceiptContent): Promise<Uint8Array<ArrayBuffer>> {
  const locale = content.locale as Locale;
  const t = await getTranslations({ locale, namespace: "fees" });
  const format = localeFormat(locale);
  const title = t(content.cancels ? "receipt.cancellation" : "receipt.title");
  const sheet = await PdfSheet.create(`${title} ${content.number}`);
  const page = sheet.page();
  const [left, right] = [25 * MM, A4.width - 25 * MM];
  let y = A4.height - 30 * MM;

  sheet.text(page, content.organizer, { x: left, y, size: 13, font: sheet.bold, maxWidth: right - left });
  for (const line of wrapText(sheet.regular, content.organizerAddress, 10, right - left)) {
    y -= 14;
    sheet.text(page, line, { x: left, y, size: 10, font: sheet.regular, maxWidth: right - left });
  }
  y -= 22 * MM;
  sheet.text(page, title, { x: left, y, size: 22, font: sheet.bold });
  if (content.cancels) {
    y -= 18;
    sheet.text(page, t("receipt.cancels", { number: content.cancels }), { x: left, y, size: 11, font: sheet.regular, maxWidth: right - left });
  }
  y -= 14 * MM;

  const days = format.dayRange(content.tournamentFrom, content.tournamentTo);
  const rows: [string, string][] = [
    [t("receipt.number"), content.number],
    [t("receipt.date"), format.day(content.issuedOn)],
    [t("receipt.player"), content.player],
    [t("receipt.tournament"), days ? `${content.tournament} (${days})` : content.tournament],
    [t("receipt.tier"), reasonText(content.reason, (key, values) => t(`reason.${key}`, values as never), (iso) => format.day(iso))],
    [t("receipt.method"), t(`method.${content.method}`)],
    [t("receipt.paidOn"), format.day(content.paidOn)],
  ];
  const column = left + 48 * MM;
  for (const [label, value] of rows) {
    sheet.text(page, label, { x: left, y, size: 10.5, font: sheet.regular, gray: 0.35, maxWidth: 45 * MM });
    for (const line of wrapText(sheet.regular, value, 10.5, right - column)) {
      sheet.text(page, line, { x: column, y, size: 10.5, font: sheet.regular, maxWidth: right - column });
      y -= 15;
    }
    y -= 5;
  }
  y -= 8;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.8 });
  y -= 24;
  const amount = `${content.cancels ? "−" : ""}${format.number(content.amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${content.currency}`;
  sheet.text(page, t("receipt.amount"), { x: left, y, size: 14, font: sheet.bold });
  sheet.text(page, amount, { x: right, y, size: 14, font: sheet.bold, align: "right" });
  y -= 12;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.8 });
  return sheet.save();
}
