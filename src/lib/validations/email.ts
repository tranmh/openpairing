import { z } from "zod";

const ASCII_EMAIL = z.string().email();

/** Letters (any script), digits, dots and hyphens: what a domain name may hold before punycode. */
const DOMAIN_CHARS_RE = /^[\p{L}\p{M}\p{N}.-]+$/u;
const ASCII_RE = /^[\x21-\x7e]+$/;

/**
 * Whether `value` is a contact address the app can mail: an ASCII local part
 * and a domain that may be internationalized ("info@schachverein-müllheim.de").
 * The domain is checked in its punycode form (`xn--…`), the form the mailer
 * (nodemailer) sends to when the local part is ASCII. A non-ASCII local part
 * ("jörg@…") is refused: it needs SMTPUTF8 on every server on the way.
 */
export function isContactEmail(value: string): boolean {
  const at = value.lastIndexOf("@");
  if (at <= 0) return false;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (!ASCII_RE.test(local) || !DOMAIN_CHARS_RE.test(domain)) return false;
  if (ASCII_RE.test(domain)) return ASCII_EMAIL.safeParse(value).success;
  let asciiDomain: string;
  try {
    asciiDomain = new URL(`http://${domain}`).hostname;
  } catch {
    return false;
  }
  return ASCII_EMAIL.safeParse(`${local}@${asciiDomain}`).success;
}

/** A contact email (see {@link isContactEmail}); the message is zod's own. */
export function contactEmail(message = "Invalid email address") {
  return z.string().refine(isContactEmail, { message });
}
