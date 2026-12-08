// NTAG 424 DNA "Secure Unique NFC" (SUN) check, per NXP AN12196: the tag puts encrypted PICCData and a truncated CMAC
// in the URL on every tap. One 16-byte key per check-in point; the counter in PICCData must grow (checked by the caller).
import { createCipheriv, createDecipheriv } from "node:crypto";
import { sameBytes } from "./crypto";

function aesEcb(key: Buffer, block: Buffer) {
  const c = createCipheriv("aes-128-ecb", key, null);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(block), c.final()]);
}
const xor16 = (a: Buffer, b: Buffer) => Buffer.from(a.map((x, i) => x ^ b[i]));
const dbl = (b: Buffer) => {
  const o = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) o[i] = ((b[i] << 1) | (i < 15 ? b[i + 1] >> 7 : 0)) & 0xff;
  if (b[0] & 0x80) o[15] ^= 0x87;
  return o;
};

/** AES-128-CMAC (RFC 4493). */
export function aesCmac(key: Buffer, msg: Buffer) {
  const k1 = dbl(aesEcb(key, Buffer.alloc(16)));
  const k2 = dbl(k1);
  const n = Math.max(1, Math.ceil(msg.length / 16));
  const complete = msg.length > 0 && msg.length % 16 === 0;
  let last: Buffer;
  if (complete) last = xor16(msg.subarray((n - 1) * 16), k1);
  else {
    const pad = Buffer.alloc(16);
    msg.copy(pad, 0, (n - 1) * 16);
    pad[msg.length - (n - 1) * 16] = 0x80;
    last = xor16(pad, k2);
  }
  let x = Buffer.alloc(16);
  for (let i = 0; i < n - 1; i++) x = aesEcb(key, xor16(x, msg.subarray(i * 16, i * 16 + 16)));
  return aesEcb(key, xor16(x, last));
}

/** Decrypts PICCData and checks the MAC. Returns the tag UID (uppercase hex) and counter, or null if anything is wrong. */
export function verifySun(key: Buffer, piccHex: string, cmacHex: string): { uid: string; counter: number } | null {
  const picc = Buffer.from(piccHex, "hex");
  const mac = Buffer.from(cmacHex, "hex");
  if (picc.length !== 16 || mac.length !== 8 || key.length !== 16) return null;
  const d = createDecipheriv("aes-128-cbc", key, Buffer.alloc(16));
  d.setAutoPadding(false);
  const plain = Buffer.concat([d.update(picc), d.final()]);
  if (plain[0] !== 0xc7) return null; // UID and counter mirrored, 7-byte UID
  const uid = plain.subarray(1, 8);
  const ctr = plain.subarray(8, 11);
  const sv2 = Buffer.concat([Buffer.from("3CC300010080", "hex"), uid, ctr]);
  const full = aesCmac(aesCmac(key, sv2), Buffer.alloc(0));
  const expected = Buffer.from([1, 3, 5, 7, 9, 11, 13, 15].map((i) => full[i]));
  if (!sameBytes(expected, mac)) return null;
  return { uid: uid.toString("hex").toUpperCase(), counter: ctr.readUIntLE(0, 3) };
}
