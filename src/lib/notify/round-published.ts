import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { isOptedOut, makeUnsubscribeUrl } from "@/lib/email/preferences";
import { getEmailTranslations } from "@/lib/email/locale";
import { escapeHtml } from "@/lib/email-templates";
import { getServerBaseUrl } from "@/lib/url/server-base-url";

/**
 * Sends bundled "pairings published" emails: one email per registrant per
 * tournament, listing every linked player's board, opponent, and color.
 * Not idempotent: nothing records a sent mail, so every call mails again —
 * a regenerated round (full or keep-paired) is announced once more, with
 * the new pairings. E-mail only (no push channel).
 */
export async function notifyRoundPublished(roundId: string): Promise<void> {
  const round = await db.round.findUnique({
    where: { id: roundId },
    include: {
      tournament: true,
      pairings: {
        include: {
          whitePlayer: {
            select: {
              id: true,
              name: true,
              email: true,
              preferredLocale: true,
              ratingNational: true,
            },
          },
          blackPlayer: {
            select: {
              id: true,
              name: true,
              email: true,
              preferredLocale: true,
              ratingNational: true,
            },
          },
        },
      },
    },
  });

  if (!round) return;
  // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) never mails.
  if (round.tournament.isTestCopy) return;
  if (round.status !== "PAIRED" && round.status !== "IN_PROGRESS") return;

  // Build per-registrant entries: each player appears in one pairing.
  type Entry = {
    playerName: string;
    boardNumber: number;
    color: "white" | "black";
    opponentName: string;
    opponentRating: number;
  };

  type Group = {
    email: string;
    locale: string;
    entries: Entry[];
  };

  const groups = new Map<string, Group>();

  for (const pairing of round.pairings) {
    for (const side of ["white", "black"] as const) {
      const player = side === "white" ? pairing.whitePlayer : pairing.blackPlayer;
      const opponent = side === "white" ? pairing.blackPlayer : pairing.whitePlayer;
      if (!player?.email) continue;

      const opponentName = opponent?.name ?? "(BYE)";
      const opponentRating = opponent?.ratingNational ?? 0;

      const key = `${player.email}|${player.preferredLocale}`;
      const existing = groups.get(key);
      const entry: Entry = {
        playerName: player.name,
        boardNumber: pairing.boardNumber,
        color: side,
        opponentName,
        opponentRating,
      };
      if (existing) {
        existing.entries.push(entry);
      } else {
        groups.set(key, { email: player.email, locale: player.preferredLocale, entries: [entry] });
      }
    }
  }

  for (const group of groups.values()) {
    if (await isOptedOut(group.email, "PAIRING_PUBLISHED")) continue;

    const t = await getEmailTranslations(group.locale, "email.pairingPublished");
    const tCommon = await getEmailTranslations(group.locale, "common");
    const baseUrl = getServerBaseUrl();
    const portalUrl = `${baseUrl}/public/tournaments/${round.tournament.publicSlug || round.tournament.id}/portal`;
    const unsubUrl = makeUnsubscribeUrl(baseUrl, group.email, "PAIRING_PUBLISHED");

    // playerName / opponentName / tournament.name come from arbiter & player
    // input — never raw-interpolate into HTML. Player names are settable
    // during public registration, so any unescaped name reaching the email
    // body is stored XSS / phishing-link injection landing in every recipient
    // mailbox.
    const rows = group.entries
      .map(
        (e) =>
          `<tr><td>${escapeHtml(e.playerName)}</td><td>${e.boardNumber}</td><td>${t(e.color)}</td><td>${escapeHtml(e.opponentName)}${e.opponentRating ? ` (${e.opponentRating})` : ""}</td></tr>`
      )
      .join("");

    const html = `
      <div style="font-family: sans-serif; max-width: 640px; margin: 0 auto; padding: 24px;">
        <h2>${t("title", { round: round.roundNumber, tournament: escapeHtml(round.tournament.name) })}</h2>
        <p>${t("intro")}</p>
        <table border="1" cellpadding="6" cellspacing="0" style="border-collapse: collapse; width: 100%;">
          <thead><tr><th>${t("player")}</th><th>${t("board")}</th><th>${t("color")}</th><th>${t("opponent")}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <p style="text-align: center; margin: 32px 0;">
          <a href="${portalUrl}" style="display: inline-block; padding: 12px 24px; background: #18181b; color: #fff; text-decoration: none; border-radius: 6px;">${tCommon("openPortal")}</a>
        </p>
        <p style="font-size: 12px; color: #666; margin-top: 32px;">
          <a href="${unsubUrl}" style="color: #666;">${t("unsubscribe")}</a>
        </p>
      </div>
    `;

    await sendEmail({
      to: group.email,
      subject: t("subject", { round: round.roundNumber, tournament: round.tournament.name }),
      html,
    });
  }
}
