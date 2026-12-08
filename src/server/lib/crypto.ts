// Encryption for secrets kept in the database (national ID, QR seed, NFC tag key) and one-time tokens.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** AES-256-GCM: iv (12) ‖ tag (16) ‖ ciphertext. `aad` ties the value to its row (e.g. the user id), so it cannot be copied to another. */
export function seal(key: Buffer, plain: Buffer | string, aad?: string): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  if (aad) c.setAAD(Buffer.from(aad, "utf8"));
  const body = Buffer.concat([c.update(typeof plain === "string" ? Buffer.from(plain, "utf8") : plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

export function open(key: Buffer, sealed: Buffer, aad?: string): Buffer {
  const d = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
  if (aad) d.setAAD(Buffer.from(aad, "utf8"));
  d.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([d.update(sealed.subarray(28)), d.final()]);
}

/** A random token for a link or a QR, and the hash that is stored instead of it. */
export const newToken = () => randomBytes(32).toString("base64url");
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();

/** Constant-time comparison of two byte strings of any length. */
export function sameBytes(a: Buffer, b: Buffer) {
  return a.length === b.length && timingSafeEqual(a, b);
}
