// One-time QR tokens that change every 30 seconds: id (16) ‖ step (u64 BE) ‖ HMAC-SHA256(secret, id ‖ step)[0..16].
// Used for the member pass (secret = the device's sealed seed) and the guest pass (secret = GUEST_PASS_KEY).
import { hmac, sameBytes } from "./crypto";

export const QR_STEP_MS = 30_000;
export const qrStep = (now: Date) => Math.floor(now.getTime() / QR_STEP_MS);

const uuidBytes = (id: string) => Buffer.from(id.replace(/-/g, ""), "hex");
const bytesUuid = (b: Buffer) => {
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

export function makeQr(secret: Buffer, id: string, step: number) {
  const head = Buffer.concat([uuidBytes(id), Buffer.alloc(8)]);
  head.writeBigUInt64BE(BigInt(step), 16);
  const mac = hmac(secret, head).subarray(0, 16);
  return {
    token: Buffer.concat([head, mac]).toString("base64url"),
    step,
    expiresAt: new Date((step + 1) * QR_STEP_MS),
  };
}

/** Splits a token without trusting it; the caller looks up the secret by id and calls `qrValid`. */
export function parseQr(token: string): { id: string; step: number; head: Buffer; mac: Buffer } | null {
  const raw = Buffer.from(token, "base64url");
  if (raw.length !== 40) return null;
  const head = raw.subarray(0, 24);
  return { id: bytesUuid(head.subarray(0, 16)), step: Number(head.readBigUInt64BE(16)), head, mac: raw.subarray(24) };
}

export const qrValid = (secret: Buffer, p: { head: Buffer; mac: Buffer }) => sameBytes(hmac(secret, p.head).subarray(0, 16), p.mac);
