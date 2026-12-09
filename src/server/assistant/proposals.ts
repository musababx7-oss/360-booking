// Confirmation cards. The assistant never changes anything: an action tool returns a card signed here,
// and only the user's own click on "تأكيد" sends it to /assistant/confirm, which checks it and runs it
// as that user through the normal API.
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

export type ActionKind =
  | "book_seat" | "book_room" | "cancel_booking" | "invite_guests"
  | "book_seat_for" | "book_room_for" | "manual_checkin";

export type Proposal = {
  kind: ActionKind;
  method: "POST" | "PATCH";
  path: string;
  body: unknown;
  /** What the card shows: built on the server from the tool input, not free text from the model. */
  title: string;
  lines: string[];
  uid: string;
  exp: number;
  nonce: string;
};

/** The only route each kind may call. A card that names anything else is refused. */
const SHAPES: Record<ActionKind, { method: Proposal["method"]; path: RegExp }> = {
  book_seat: { method: "POST", path: /^\/bookings$/ },
  book_room: { method: "POST", path: /^\/bookings$/ },
  book_seat_for: { method: "POST", path: /^\/bookings$/ },
  book_room_for: { method: "POST", path: /^\/bookings$/ },
  cancel_booking: { method: "PATCH", path: /^\/bookings\/[\w-]+$/ },
  invite_guests: { method: "POST", path: /^\/bookings\/[\w-]+\/invites$/ },
  manual_checkin: { method: "POST", path: /^\/reception\/checkins$/ },
};

const TTL_MS = 10 * 60_000;
// Cards live minutes, so a key per process is enough: a restart only expires open cards.
const KEY = randomBytes(32);
const used = new Map<string, number>(); // nonce -> expiry: each card runs once

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sign = (data: string) => createHmac("sha256", KEY).update(data).digest();

export function signProposal(p: Omit<Proposal, "uid" | "exp" | "nonce">, uid: string, now: Date): { token: string; proposal: Proposal } {
  const proposal: Proposal = { ...p, uid, exp: now.getTime() + TTL_MS, nonce: randomUUID() };
  const data = b64(JSON.stringify(proposal));
  return { token: `${data}.${b64(sign(data))}`, proposal };
}

export type VerifyError = "invalid" | "expired" | "not_yours" | "used" | "bad_shape";

export function verifyProposal(token: string, uid: string, now: Date): { ok: true; proposal: Proposal } | { ok: false; error: VerifyError } {
  const [data, sig] = token.split(".");
  if (!data || !sig) return { ok: false, error: "invalid" };
  const want = sign(data);
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return { ok: false, error: "invalid" };
  let p: Proposal;
  try { p = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as Proposal; } catch { return { ok: false, error: "invalid" }; }
  if (p.uid !== uid) return { ok: false, error: "not_yours" };
  if (p.exp < now.getTime()) return { ok: false, error: "expired" };
  const shape = SHAPES[p.kind];
  if (!shape || shape.method !== p.method || !shape.path.test(p.path)) return { ok: false, error: "bad_shape" };
  if (used.has(p.nonce)) return { ok: false, error: "used" };
  return { ok: true, proposal: p };
}

export function markUsed(p: Proposal, now: Date) {
  for (const [n, exp] of used) if (exp < now.getTime()) used.delete(n);
  used.set(p.nonce, p.exp);
}
