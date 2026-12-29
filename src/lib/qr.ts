import crypto from "crypto";
import QRCode from "qrcode";

function getQrSecret(): string {
  const secret = process.env.QR_SECRET;
  if (!secret && process.env.NODE_ENV === "production") {
    throw new Error(
      "QR_SECRET environment variable must be set in production"
    );
  }
  return secret || "default-qr-secret-change-me";
}

export function generateCheckInSignature(
  playerId: string,
  tournamentId: string
): string {
  return crypto
    .createHmac("sha256", getQrSecret())
    .update(`${playerId}:${tournamentId}`)
    .digest("hex");
}

export function verifyCheckInSignature(
  playerId: string,
  tournamentId: string,
  signature: string
): boolean {
  // Exactly the 64 hex digits `generateCheckInSignature` writes: `Buffer.from`
  // would silently drop a trailing odd digit or anything after the first
  // non-hex character, so "<valid>0" or "<valid>zz" would pass.
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
  try {
    const expected = generateCheckInSignature(playerId, tournamentId);
    const expectedBuf = Buffer.from(expected, "hex");
    const signatureBuf = Buffer.from(signature, "hex");
    if (expectedBuf.length !== signatureBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, signatureBuf);
  } catch {
    return false;
  }
}

export function generateCheckInUrl(
  baseUrl: string,
  slugOrId: string,
  playerId: string,
  tournamentId: string
): string {
  const sig = generateCheckInSignature(playerId, tournamentId);
  return `${baseUrl}/api/public/tournaments/${slugOrId}/check-in/qr-scan?playerId=${playerId}&sig=${sig}`;
}

export async function generateQRCodeSVG(data: string): Promise<string> {
  return QRCode.toString(data, { type: "svg", margin: 1 });
}

export async function generateQRCodeDataURL(data: string): Promise<string> {
  return QRCode.toDataURL(data, { margin: 1, width: 256 });
}
