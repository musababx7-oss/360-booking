// Black-box acceptance tests for docs/features-api.md (contract v2), written by the feature tester, not the builder.
// Everything goes through the Hono app (HTTP) and is checked through responses and database state.
// The database is written directly only to fake time passing, to reach states the API cannot reach, or to prove
// that a constraint or trigger exists. Manager-owned values (prices, hours, rules, timeouts) are set in each test
// block through the admin API, never taken from seed numbers.
// Test names carry the contract feature id, e.g. "[F18] ...".
import crypto from "node:crypto";
import { eq, sql, type SQL } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import * as s from "@db/schema";
import { createApp } from "@/server/app";
import type { SessionUser } from "@/server/types";
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { isoCBOR } from "@simplewebauthn/server/helpers";
import { NOW, setup } from "./harness";

// =====================================================================
// time
// =====================================================================
const SUN = "2027-01-03";
const MON = "2027-01-04"; // NOW is Monday 08:00 local
const TUE = "2027-01-05";
const WED = "2027-01-06";
const THU = "2027-01-07";
const FRI = "2027-01-08"; // closed (set in fsetup)
const MON2 = "2027-01-11";
const TUE2 = "2027-01-12";
const MIN = 60_000;
const at = (day: string, hm: string) => new Date(`${day}T${hm}:00+02:00`);
const iso = (day: string, hm: string) => `${day}T${hm}:00+02:00`;
const ms = (x: string | Date | null | undefined) => (x == null ? null : new Date(x).getTime());

let seq = 0;
const uniq = () => ++seq;
let receipt = 700_000;
const nextReceipt = () => ++receipt;

// =====================================================================
// test context: harness DB + an app with our own clock
// =====================================================================
type Res = { status: number; headers: Headers; bytes: Uint8Array; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function fsetup() {
  const t = await setup();
  const db = t.db;
  const clock = { now: new Date(NOW) };
  const features = (t as unknown as { features?: any }).features; // eslint-disable-line @typescript-eslint/no-explicit-any
  const getUser = async (headers: Headers): Promise<SessionUser | null> => {
    const id = headers.get("x-test-user");
    if (!id) return null;
    const [u] = await db.select().from(s.user).where(eq(s.user.id, id));
    return u ? { id: u.id, name: u.name, role: u.role, status: u.status, suspendedUntil: u.suspendedUntil } : null;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const app = createApp({ db, getUser, now: () => clock.now, ...(features ? { features } : {}) } as any);

  async function req(method: string, url: string, user?: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> {
    const raw = typeof body === "string" || body instanceof Uint8Array;
    const res = await app.request(`/api/v1${url}`, {
      method,
      headers: { ...(raw ? {} : { "content-type": "application/json" }), ...(user ? { "x-test-user": user } : {}), ...headers },
      body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body),
    });
    const bytes = new Uint8Array(await res.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, headers: res.headers, bytes, body: json };
  }
  const call = (method: string, url: string, user?: string, body?: unknown) => req(method, url, user, body);
  const setNow = (d: Date) => { clock.now = new Date(d); };

  const ctx = { t, db, app, features, clock, req, call, setNow, now: () => clock.now };

  // ---- manager-owned values, set through the admin API ----
  must(await call("PATCH", "/admin/settings", "manager", {
    releaseAfterMin: 30, restoreWindowMin: 60, payHoldMin: 15, extraPagePrice: 0.25, extraRoomHourPrice: 50, suspensionDays: 7,
  }), 200, "settings");
  must(await call("PUT", "/admin/opening-hours", "manager", [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
    weekday === 5 ? { weekday, closed: true, opensAt: null, closesAt: null } : { weekday, closed: false, opensAt: "09:00", closesAt: "21:00" })),
  200, "opening hours");
  must(await call("PUT", "/admin/refund-tiers", "manager", { bookingKind: "room", tiers: [
    { minHoursBefore: 48, refundPercent: 100 }, { minHoursBefore: 24, refundPercent: 50 }, { minHoursBefore: 0, refundPercent: 0 },
  ] }), 200, "room refund tiers");
  must(await call("PUT", "/admin/refund-tiers", "manager", { bookingKind: "seat", tiers: [
    { minHoursBefore: 24, refundPercent: 100 }, { minHoursBefore: 0, refundPercent: 0 },
  ] }), 200, "seat refund tiers");
  must(await call("POST", "/shifts", "reception"), 201, "reception shift");
  return ctx;
}
type Ctx = Awaited<ReturnType<typeof fsetup>>;

function must(r: Res, status: number | number[], what: string) {
  const ok = Array.isArray(status) ? status.includes(r.status) : r.status === status;
  if (!ok) throw new Error(`setup step "${what}" failed: ${r.status} ${JSON.stringify(r.body)}`);
  return r;
}
function expectErr(r: Res, status: number, code: string | string[]) {
  expect(r.status, JSON.stringify(r.body)).toBe(status);
  if (Array.isArray(code)) expect(code, JSON.stringify(r.body)).toContain(r.body?.error?.code);
  else expect(r.body?.error?.code, JSON.stringify(r.body)).toBe(code);
}
function expectStatus(r: Res, status: number) {
  expect(r.status, JSON.stringify(r.body)).toBe(status);
}

/** Raw SQL rows (works for tables the Drizzle schema in this file does not know). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function rows<T = any>(ctx: Ctx, q: SQL): Promise<T[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: any = await ctx.db.execute(q);
  return (r.rows ?? r) as T[];
}
async function tableExists(ctx: Ctx, name: string) {
  const r = await rows(ctx, sql`select to_regclass(${"public." + name}) is not null as e`);
  return !!r[0]?.e;
}
/** SQLSTATE of a (Drizzle-wrapped) Postgres error. */
function pgCode(err: unknown): string | undefined {
  let e = err as { code?: unknown; cause?: unknown } | undefined;
  for (let i = 0; e && i < 6; i++, e = e.cause as typeof e) if (typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code)) return e.code;
  return undefined;
}

// =====================================================================
// domain helpers (all through the API unless said otherwise)
// =====================================================================
async function mkUser(ctx: Ctx, extra: Partial<typeof s.user.$inferInsert> = {}) {
  const n = uniq();
  const id = `fu${n}`;
  await ctx.db.insert(s.user).values({
    id, name: `User ${n}`, email: `${id}@features.test`, emailVerified: true,
    phoneNumber: `+2189200${String(n).padStart(5, "0")}`, phoneNumberVerified: true, ...extra,
  });
  return id;
}
const mkStaff = (ctx: Ctx, role: "reception" | "manager" = "reception") => mkUser(ctx, { role });

async function mkRoom(ctx: Ctx, rules: Record<string, number> = {}) {
  const r = must(await ctx.call("POST", "/admin/spaces", "manager", {
    kind: "room", name: `FR${uniq()}`, capacity: 10, slotMinutes: 60, minMinutes: 60, maxMinutes: 180, dailyCapMinutes: 240, hourlyPrice: 40, ...rules,
  }), 201, "room");
  return r.body.id as string;
}
async function mkDesk(ctx: Ctx) {
  return must(await ctx.call("POST", "/admin/spaces", "manager", { kind: "desk", name: `FD${uniq()}` }), 201, "desk").body.id as string;
}
async function mkPlan(ctx: Ctx, fields: Record<string, unknown> = {}) {
  return must(await ctx.call("POST", "/admin/plans", "manager", {
    name: `FP${uniq()}`, kind: "monthly", price: 100, durationDays: 30, ...fields,
  }), 201, "plan").body.id as string;
}
async function payCash(ctx: Ctx, target: { bookingId?: string; subscriptionId?: string }, amount: number, staff = "reception") {
  return must(await ctx.call("POST", "/payments/cash", staff, { ...target, amount, receiptNo: nextReceipt() }), 201, "cash payment").body;
}
/** A subscription bought by reception for the user and (by default) paid in cash. */
async function buySub(ctx: Ctx, user: string, plan: Record<string, unknown> = {}, opts: { pay?: boolean; deskSpaceId?: string; startDate?: string } = {}) {
  const planId = await mkPlan(ctx, plan);
  const r = must(await ctx.call("POST", "/subscriptions", "reception", {
    planId, startDate: opts.startDate ?? MON, userId: user, acceptContract: true, ...(opts.deskSpaceId ? { deskSpaceId: opts.deskSpaceId } : {}),
  }), 201, "subscription");
  if (opts.pay !== false) await payCash(ctx, { subscriptionId: r.body.id }, r.body.pricePaid);
  return r.body.id as string;
}
async function bookRoom(ctx: Ctx, user: string, room: string, day: string, from: string, to: string,
  paymentMethod: "cash" | "online" | "included" = "cash", extra: Record<string, unknown> = {}) {
  const r = must(await ctx.call("POST", "/bookings", user, {
    kind: "room", spaceId: room, startsAt: iso(day, from), endsAt: iso(day, to), attendees: 2, paymentMethod, ...extra,
  }), 201, `room booking ${day} ${from}-${to}`);
  return r.body as { id: string; amountDue: number; status: string; endsAt: string };
}
async function bookSeat(ctx: Ctx, user: string, subscriptionId: string, day = MON) {
  return must(await ctx.call("POST", "/bookings", user, { kind: "seat", date: day, subscriptionId }), 201, "seat booking").body as { id: string };
}
const dbBooking = async (ctx: Ctx, id: string) => (await ctx.db.select().from(s.bookings).where(eq(s.bookings.id, id)))[0];
const dbUser = async (ctx: Ctx, id: string) => (await ctx.db.select().from(s.user).where(eq(s.user.id, id)))[0];
async function apiBooking(ctx: Ctx, user: string, id: string) {
  const r = await ctx.call("GET", "/me/bookings", user);
  return (r.body as { id: string; amountDue: number; amountPaid: number; status: string; endsAt: string }[]).find((b) => b.id === id)!;
}
async function creditBalanceDb(ctx: Ctx, user: string) {
  const r = await rows(ctx, sql`select coalesce(sum(amount), 0)::float8 as b from credit_entries where user_id = ${user}`);
  return Number(r[0].b);
}
async function creditRows(ctx: Ctx, user: string) {
  return rows(ctx, sql`select amount::float8 as amount, reason::text as reason, booking_id, subscription_id, payment_id,
    payout_method::text as payout_method, shift_id, reference, created_by from credit_entries where user_id = ${user} order by created_at`);
}
/**
 * Gives a user `amount` of account credit the way the contract creates it: a paid cash room booking cancelled by
 * its owner more than 48 hours ahead (100 % tier) becomes credit (F18).
 */
async function giveCredit(ctx: Ctx, user: string, amount: number) {
  const room = await mkRoom(ctx, { hourlyPrice: amount });
  const b = await bookRoom(ctx, user, room, THU, "10:00", "11:00", "cash");
  await payCash(ctx, { bookingId: b.id }, amount);
  const c = must(await ctx.call("PATCH", `/bookings/${b.id}`, user, { action: "cancel" }), 200, "cancel for credit");
  if (c.body.creditAdded !== amount) throw new Error(`setup step "credit from cancel" failed: ${JSON.stringify(c.body)}`);
  return c.body;
}
async function setSettings(ctx: Ctx, patch: Record<string, unknown>) {
  must(await ctx.call("PATCH", "/admin/settings", "manager", patch), 200, `settings ${JSON.stringify(patch)}`);
  const got = (await ctx.call("GET", "/admin/settings", "manager")).body;
  for (const [k, v] of Object.entries(patch)) {
    if (got?.[k] !== v) throw new Error(`setup step "settings": ${k} not saved/returned (got ${JSON.stringify(got?.[k])})`);
  }
}

// ---------- DPay (stub provider from the harness features) ----------
function stub(ctx: Ctx) {
  const d = ctx.features?.dpay;
  if (!d || typeof d.markPaid !== "function" || typeof d.sign !== "function") {
    throw new Error("setup: harness does not expose features.dpay as the StubDpayProvider (markPaid/sign)");
  }
  return d as { markPaid(id: string, charged?: number): unknown; markFailed(id: string): unknown; sign(body: string): string };
}
async function sessionOf(ctx: Ctx, paymentId: string) {
  const [p] = await ctx.db.select().from(s.payments).where(eq(s.payments.id, paymentId));
  if (!p?.dpaySessionId) throw new Error("setup: payment has no dpay_session_id");
  return p.dpaySessionId;
}
async function webhook(ctx: Ctx, sessionId: string, opts: { badSignature?: boolean } = {}) {
  const body = JSON.stringify({ sessionId });
  const sig = opts.badSignature ? "0".repeat(64) : stub(ctx).sign(body);
  return ctx.req("POST", "/payments/dpay/webhook", undefined, body, { "content-type": "application/json", "x-dpay-signature": sig });
}
type Target = { bookingId?: string; subscriptionId?: string; extensionId?: string };
async function dpayCheckout(ctx: Ctx, user: string, target: Target) {
  return must(await ctx.call("POST", "/payments/dpay/checkout", user, target), [200, 201], "dpay checkout").body as { paymentId: string; checkoutUrl: string; amount: number };
}
async function dpayPay(ctx: Ctx, user: string, target: Target) {
  const co = await dpayCheckout(ctx, user, target);
  const sid = await sessionOf(ctx, co.paymentId);
  await stub(ctx).markPaid(sid);
  must(await webhook(ctx, sid), 200, "dpay webhook");
  return co.paymentId;
}

// ---------- worker jobs (called directly with a fixed now) ----------
type Job = (db: unknown, now: Date) => Promise<number>;
const JOB_NAMES: Record<string, string[]> = {
  "expire-unpaid": ["expireUnpaidJob", "expireUnpaid", "runExpireUnpaid", "expireUnpaidHolds"],
  "release-no-shows": ["releaseNoShows", "releaseNoShowsJob", "releaseNoShow"],
  "auto-checkout": ["autoCheckout", "autoCheckoutJob", "autoCheckOut", "autoCheckoutAtClosing"],
  "clear-suspensions": ["clearSuspensions", "clearExpiredSuspensions", "clearSuspensionsJob"],
};
async function job(name: keyof typeof JOB_NAMES): Promise<Job> {
  const path = "../src/server/worker/jobs";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mod: any = await import(/* @vite-ignore */ path);
  const reg = mod.jobs ?? mod.JOBS ?? mod.default;
  if (reg && typeof reg === "object" && typeof reg[name] === "function") return reg[name];
  if (reg && typeof reg === "object" && typeof reg[name]?.run === "function") return reg[name].run;
  for (const n of JOB_NAMES[name]) if (typeof mod[n] === "function") return mod[n];
  throw new Error(`worker job "${name}" not found in src/server/worker/jobs.ts (exports: ${Object.keys(mod).join(", ")})`);
}
async function runJob(ctx: Ctx, name: keyof typeof JOB_NAMES, now: Date) {
  const n = await (await job(name))(ctx.db, now);
  expect(typeof n).toBe("number");
  return n;
}

// =====================================================================
// fixtures: software WebAuthn authenticator and NTAG 424 DNA SUN generator
// =====================================================================
const b64u = (b: Uint8Array | string) => Buffer.from(b).toString("base64url");
const sha256 = (b: Uint8Array | string) => crypto.createHash("sha256").update(b).digest();
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };

/** A platform authenticator in software: ES256 key, "none" attestation, UP+UV flags. */
class SoftAuthenticator {
  keys = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  credId = crypto.randomBytes(16);
  counter = 0;
  deviceId?: string;
  constructor(public origin: string, public rpID = "localhost") {}
  get id() { return b64u(this.credId); }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  register(options: any) {
    const rpID = options?.rp?.id ?? this.rpID;
    this.rpID = rpID;
    const clientDataJSON = JSON.stringify({ type: "webauthn.create", challenge: options.challenge, origin: this.origin, crossOrigin: false });
    const jwk = this.keys.publicKey.export({ format: "jwk" }) as { x: string; y: string };
    const coseKey = isoCBOR.encode(new Map<number, number | Uint8Array>([
      [1, 2], [3, -7], [-1, 1], [-2, new Uint8Array(Buffer.from(jwk.x, "base64url"))], [-3, new Uint8Array(Buffer.from(jwk.y, "base64url"))],
    ]));
    const authData = Buffer.concat([sha256(rpID), Buffer.from([0x45]), u32(this.counter), Buffer.alloc(16), u16(this.credId.length), this.credId, Buffer.from(coseKey)]);
    const attestationObject = isoCBOR.encode(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", new Uint8Array(authData)]]) as never);
    return {
      id: this.id, rawId: this.id, type: "public-key" as const,
      response: { clientDataJSON: b64u(clientDataJSON), attestationObject: b64u(attestationObject), transports: ["internal"] },
      clientExtensionResults: {}, authenticatorAttachment: "platform" as const,
    };
  }

  /** Signs an assertion. `counter` overrides the sign count (no increment); `credentialId` claims another credential. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sign(options: any, o: { counter?: number; credentialId?: string; origin?: string } = {}) {
    const rpID = options?.rpId ?? this.rpID;
    const counter = o.counter ?? ++this.counter;
    const clientDataJSON = JSON.stringify({ type: "webauthn.get", challenge: options.challenge, origin: o.origin ?? this.origin, crossOrigin: false });
    const authenticatorData = Buffer.concat([sha256(rpID), Buffer.from([0x05]), u32(counter)]);
    const signature = crypto.sign("sha256", Buffer.concat([authenticatorData, sha256(clientDataJSON)]), this.keys.privateKey);
    const id = o.credentialId ?? this.id;
    return {
      id, rawId: id, type: "public-key" as const,
      response: { clientDataJSON: b64u(clientDataJSON), authenticatorData: b64u(authenticatorData), signature: b64u(signature) },
      clientExtensionResults: {}, authenticatorAttachment: "platform" as const,
    };
  }
}

function aesEcb(key: Buffer, block: Buffer) {
  const c = crypto.createCipheriv(`aes-${key.length * 8}-ecb`, key, null);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(block), c.final()]);
}
const xor16 = (a: Buffer, b: Buffer) => Buffer.from(a.map((x, i) => x ^ b[i]));
/** AES-CMAC (RFC 4493). */
function aesCmac(key: Buffer, msg: Buffer) {
  const dbl = (b: Buffer) => {
    const o = Buffer.alloc(16);
    for (let i = 0; i < 16; i++) o[i] = ((b[i] << 1) | (i < 15 ? b[i + 1] >> 7 : 0)) & 0xff;
    if (b[0] & 0x80) o[15] ^= 0x87;
    return o;
  };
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
/** SUN MAC (NXP AN12196) for a UID and counter: session key from SV2, then CMAC over nothing, odd bytes. */
function sunMac(key: Buffer, uid: Buffer, ctr: Buffer) {
  const sv2 = Buffer.concat([Buffer.from("3CC300010080", "hex"), uid, ctr]);
  const full = aesCmac(aesCmac(key, sv2), Buffer.alloc(0));
  return Buffer.from([1, 3, 5, 7, 9, 11, 13, 15].map((i) => full[i]));
}
/** What an NTAG 424 DNA puts in the URL on a tap: encrypted PICCData and the truncated CMAC, as uppercase hex. */
function sunTap(keyHex: string, uidHex: string, counter: number) {
  const key = Buffer.from(keyHex, "hex");
  const uid = Buffer.from(uidHex, "hex");
  const ctr = Buffer.from([counter & 0xff, (counter >> 8) & 0xff, (counter >> 16) & 0xff]);
  const plain = Buffer.concat([Buffer.from([0xc7]), uid, ctr, crypto.randomBytes(5)]);
  const c = crypto.createCipheriv("aes-128-cbc", key, Buffer.alloc(16));
  c.setAutoPadding(false);
  const picc = Buffer.concat([c.update(plain), c.final()]).toString("hex").toUpperCase();
  return { picc, cmac: sunMac(key, uid, ctr).toString("hex").toUpperCase() };
}

const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

function originOf(ctx: Ctx) {
  return (ctx.features?.webauthn?.origin as string | undefined) ?? "http://localhost:3000";
}
/** The member sends a face photo of themselves (needed before their phone can be activated). */
async function givePhoto(ctx: Ctx, user: string) {
  must(await ctx.req("POST", "/me/photos", user, new Uint8Array(PNG_1x1), { "content-type": "image/png" }), 201, "send photo");
}
/** Reception activates the user's phone: a passkey from our software authenticator becomes the attendance device. */
async function enrol(ctx: Ctx, user: string, opts: { photo?: boolean } = {}) {
  if (opts.photo !== false) await givePhoto(ctx, user);
  const a = must(await ctx.call("POST", "/reception/activations", "reception", { userId: user }), 201, "activation");
  const o = must(await ctx.call("POST", "/attendance/activations/options", user, { token: a.body.token }), 200, "activation options");
  const auth = new SoftAuthenticator(originOf(ctx));
  const v = must(await ctx.call("POST", "/attendance/activations/verify", user, { token: a.body.token, response: auth.register(o.body) }), 201, "activation verify");
  auth.deviceId = v.body.deviceId;
  return auth;
}
/** Unlocks /me/pass with the passkey, then returns a fresh QR token. */
async function passQr(ctx: Ctx, user: string, auth: SoftAuthenticator) {
  let q = await ctx.call("GET", "/me/pass/qr", user);
  if (q.status === 409 && q.body?.error?.code === "pass_locked") {
    const o = must(await ctx.call("POST", "/me/pass/options", user), 200, "pass options");
    must(await ctx.call("POST", "/me/pass/unlock", user, { challengeId: o.body.challengeId, response: auth.sign(o.body.options) }), 200, "pass unlock");
    q = await ctx.call("GET", "/me/pass/qr", user);
  }
  return must(q, 200, "pass qr").body as { token: string; step: number; expiresAt: string };
}
/** The user shows the QR and reception scans it. The clock then moves to the next 30 s step. */
async function qrCheckin(ctx: Ctx, user: string, auth: SoftAuthenticator, staff = "reception") {
  const q = await passQr(ctx, user, auth);
  const r = await ctx.call("POST", "/checkins/qr", staff, { token: q.token, clientEventId: crypto.randomUUID() });
  ctx.setNow(new Date(ctx.now().getTime() + 30_000));
  return r;
}
/** An attendance device inserted directly (for features whose test is not about activation). */
async function rawDevice(ctx: Ctx, user: string) {
  await ctx.db.insert(s.attendanceDevices).values({
    userId: user, passkeyCredentialId: b64u(crypto.randomBytes(16)), passkeyPublicKey: Buffer.from(crypto.randomBytes(65)),
    qrSecretEnc: Buffer.from(crypto.randomBytes(60)), activatedBy: "reception",
  } as never);
}

// =====================================================================
// fixtures self-check: proves the generators are right, so failures elsewhere are not test-setup bugs
// =====================================================================
describe("fixtures self-check", () => {
  it("[fixture] AES-CMAC matches RFC 4493 vectors", () => {
    const key = Buffer.from("2b7e151628aed2a6abf7158809cf4f3c", "hex");
    expect(aesCmac(key, Buffer.alloc(0)).toString("hex")).toBe("bb1d6929e95937287fa37d129b756746");
    expect(aesCmac(key, Buffer.from("6bc1bee22e409f96e93d7e117393172a", "hex")).toString("hex")).toBe("070a16b46b4d4144f79bdd9dd04a287c");
  });

  it("[fixture] SUN generator matches the NXP AN12196 example (zero key, UID 04DE5F1EACC040, counter 61)", () => {
    const key = Buffer.alloc(16);
    const d = crypto.createDecipheriv("aes-128-cbc", key, Buffer.alloc(16));
    d.setAutoPadding(false);
    const plain = Buffer.concat([d.update(Buffer.from("EF963FF7828658A599F3041510671E88", "hex")), d.final()]);
    expect(plain[0]).toBe(0xc7);
    expect(plain.subarray(1, 8).toString("hex").toUpperCase()).toBe("04DE5F1EACC040");
    expect(plain.readUIntLE(8, 3)).toBe(61);
    expect(sunMac(key, plain.subarray(1, 8), plain.subarray(8, 11)).toString("hex").toUpperCase()).toBe("94EED9EE65337086");
    // and our own tap round-trips
    const tap = sunTap("00112233445566778899aabbccddeeff", "04112233445566", 7);
    expect(tap.picc).toMatch(/^[0-9A-F]{32}$/);
    expect(tap.cmac).toMatch(/^[0-9A-F]{16}$/);
  });

  it("[fixture] software authenticator passes @simplewebauthn/server registration and authentication", async () => {
    const origin = "http://localhost:3000";
    const auth = new SoftAuthenticator(origin);
    const ro = await generateRegistrationOptions({
      rpName: "t", rpID: "localhost", userName: "x", attestationType: "none",
      authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" },
    });
    const reg = await verifyRegistrationResponse({
      response: auth.register(ro) as never, expectedChallenge: ro.challenge, expectedOrigin: origin, expectedRPID: "localhost", requireUserVerification: true,
    });
    expect(reg.verified).toBe(true);
    const cred = reg.registrationInfo!.credential;
    const ao = await generateAuthenticationOptions({ rpID: "localhost", allowCredentials: [{ id: cred.id }], userVerification: "required" });
    const ok = await verifyAuthenticationResponse({
      response: auth.sign(ao) as never, expectedChallenge: ao.challenge, expectedOrigin: origin, expectedRPID: "localhost",
      credential: { id: cred.id, publicKey: cred.publicKey, counter: cred.counter }, requireUserVerification: true,
    });
    expect(ok.verified).toBe(true);
    // another key claiming the same credential id is refused
    const thief = new SoftAuthenticator(origin);
    await expect(verifyAuthenticationResponse({
      // a higher counter than stored, so the library reaches the signature check (a lower one is refused earlier)
      response: thief.sign(ao, { credentialId: auth.id, counter: 5 }) as never, expectedChallenge: ao.challenge, expectedOrigin: origin, expectedRPID: "localhost",
      credential: { id: cred.id, publicKey: cred.publicKey, counter: 1 }, requireUserVerification: true,
    }).then((r) => r.verified, () => false)).resolves.toBe(false);
  });
});

// =====================================================================
// section 0: new manager-owned settings
// =====================================================================
describe("section 0: new settings are manager-owned", () => {
  let ctx: Ctx;
  beforeAll(async () => { ctx = await fsetup(); });

  it("[S0] the new settings have the contract defaults", async () => {
    const r = await ctx.call("GET", "/admin/settings", "manager");
    expectStatus(r, 200);
    expect(r.body).toMatchObject({ releaseSeats: false, passUnlockMin: 5, checkinEarlyMin: 0, offlineMaxAgeMin: null, strikeExpiryDays: null, subPayHoldMin: 15 });
  });

  it("[S0] the manager can change every new setting through PATCH /admin/settings", async () => {
    await setSettings(ctx, { releaseSeats: true, passUnlockMin: 9, checkinEarlyMin: 10, offlineMaxAgeMin: 120, strikeExpiryDays: 90, subPayHoldMin: 20 });
    await setSettings(ctx, { offlineMaxAgeMin: null, strikeExpiryDays: null });
  });

  it("[S0] invalid values are refused (passUnlockMin must be > 0)", async () => {
    expectStatus(await ctx.call("PATCH", "/admin/settings", "manager", { passUnlockMin: 0 }), 422);
    expectStatus(await ctx.call("PATCH", "/admin/settings", "manager", { checkinEarlyMin: -1 }), 422);
  });

  it("[S0] subPayHoldMin sets pay_by of an unpaid subscription", async () => {
    await setSettings(ctx, { subPayHoldMin: 25, payHoldMin: 15 });
    const u = await mkUser(ctx);
    const planId = await mkPlan(ctx);
    const r = await ctx.call("POST", "/subscriptions", u, { planId, startDate: MON, acceptContract: true });
    expectStatus(r, 201);
    const [row] = await ctx.db.select().from(s.subscriptions).where(eq(s.subscriptions.id, r.body.id));
    expect(ms(row.payBy)).toBe(NOW.getTime() + 25 * MIN);
  });
});

// =====================================================================
// F18: account credit ledger
// =====================================================================
describe("F18 account credit ledger", () => {
  let ctx: Ctx;
  beforeAll(async () => { ctx = await fsetup(); });

  it("[F18] refund on cancel becomes credit", async () => {
    const u = await mkUser(ctx);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, u, room, THU, "10:00", "11:00", "cash");
    await payCash(ctx, { bookingId: b.id }, 40);
    const r = await ctx.call("PATCH", `/bookings/${b.id}`, u, { action: "cancel" });
    expectStatus(r, 200);
    expect(r.body.refundDue).toBe(40);
    expect(r.body.creditAdded).toBe(40);
    const me = await ctx.call("GET", "/me/credit", u);
    expectStatus(me, 200);
    expect(me.body.balance).toBe(40);
    expect(me.body.entries).toHaveLength(1);
    expect(me.body.entries[0]).toMatchObject({ amount: 40, reason: "refund", bookingId: b.id });
    const db = await creditRows(ctx, u);
    expect(db).toEqual([expect.objectContaining({ amount: 40, reason: "refund", booking_id: b.id })]);
  });

  it("[F18] a partial tier refunds only its percentage as credit; a 0 % tier adds no credit", async () => {
    const u = await mkUser(ctx);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    // Tuesday 10:00 is 26 h ahead: the 24 h tier (50 %)
    const half = await bookRoom(ctx, u, room, TUE, "10:00", "11:00", "cash");
    await payCash(ctx, { bookingId: half.id }, 40);
    const r1 = await ctx.call("PATCH", `/bookings/${half.id}`, u, { action: "cancel" });
    expectStatus(r1, 200);
    expect(r1.body.creditAdded).toBe(20);
    // Monday 10:00 is 2 h ahead: 0 %
    const none = await bookRoom(ctx, u, room, MON, "10:00", "11:00", "cash");
    await payCash(ctx, { bookingId: none.id }, 40);
    const r2 = await ctx.call("PATCH", `/bookings/${none.id}`, u, { action: "cancel" });
    expectStatus(r2, 200);
    expect(r2.body.refundDue).toBe(0);
    expect(r2.body.creditAdded ?? 0).toBe(0);
    expect(await creditBalanceDb(ctx, u)).toBe(20);
    expect(await creditRows(ctx, u)).toHaveLength(1);
  });

  it("[F18] credit pays a pending online booking; the ledger records the debit", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 40);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, u, room, WED, "10:00", "11:00", "online");
    const p = await ctx.call("POST", "/payments/credit", u, { bookingId: b.id });
    expectStatus(p, 201);
    expect(p.body).toMatchObject({ method: "credit", status: "paid", amount: 40 });
    const view = await apiBooking(ctx, u, b.id);
    expect(view.status).toBe("confirmed");
    expect(view.amountPaid).toBe(40);
    expect((await ctx.call("GET", "/me/credit", u)).body.balance).toBe(0);
    const ledger = await creditRows(ctx, u);
    expect(ledger.find((e) => e.reason === "payment")).toMatchObject({ amount: -40, payment_id: p.body.id });
  });

  it("[F18] credit pays a pending subscription and activates it", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 30);
    const planId = await mkPlan(ctx, { price: 30 });
    const sub = must(await ctx.call("POST", "/subscriptions", u, { planId, startDate: MON, acceptContract: true }), 201, "buy");
    const p = await ctx.call("POST", "/payments/credit", u, { subscriptionId: sub.body.id });
    expectStatus(p, 201);
    const mine = (await ctx.call("GET", "/me/subscriptions", u)).body as { id: string; status: string }[];
    expect(mine.find((x) => x.id === sub.body.id)!.status).toBe("active");
    expect(await creditBalanceDb(ctx, u)).toBe(0);
  });

  it("[F18] not enough credit is refused with the balance and the amount due", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 10);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, u, room, WED, "12:00", "13:00", "online");
    const r = await ctx.call("POST", "/payments/credit", u, { bookingId: b.id });
    expectErr(r, 422, "insufficient_credit");
    expect(r.body.error.details).toMatchObject({ balance: 10, due: 40 });
    expect((await dbBooking(ctx, b.id)).status).toBe("pending_payment");
    expect(await creditBalanceDb(ctx, u)).toBe(10);
  });

  it("[F18] paying twice for the same booking is refused (wrong_state or nothing_due)", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 80);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, u, room, WED, "14:00", "15:00", "online");
    expectStatus(await ctx.call("POST", "/payments/credit", u, { bookingId: b.id }), 201);
    const again = await ctx.call("POST", "/payments/credit", u, { bookingId: b.id });
    expect([409, 422]).toContain(again.status);
    expect(["wrong_state", "nothing_due"]).toContain(again.body.error.code);
    expect(await creditBalanceDb(ctx, u)).toBe(40);
  });

  it("[F18] someone else's booking cannot be paid from my credit (404)", async () => {
    const u = await mkUser(ctx);
    const other = await mkUser(ctx);
    await giveCredit(ctx, u, 40);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, other, room, WED, "16:00", "17:00", "online");
    expectErr(await ctx.call("POST", "/payments/credit", u, { bookingId: b.id }), 404, "not_found");
  });

  it("[F18] balance never goes negative under concurrent spends (Promise.all)", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 40);
    const room1 = await mkRoom(ctx, { hourlyPrice: 40 });
    const room2 = await mkRoom(ctx, { hourlyPrice: 40 });
    const b1 = await bookRoom(ctx, u, room1, WED, "18:00", "19:00", "online");
    const b2 = await bookRoom(ctx, u, room2, THU, "18:00", "19:00", "online");
    const results = await Promise.all([
      ctx.call("POST", "/payments/credit", u, { bookingId: b1.id }),
      ctx.call("POST", "/payments/credit", u, { bookingId: b2.id }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses, JSON.stringify(results.map((r) => r.body))).toEqual([201, 422]);
    expect(results.find((r) => r.status === 422)!.body.error.code).toBe("insufficient_credit");
    expect(await creditBalanceDb(ctx, u)).toBe(0);
    const confirmed = [await dbBooking(ctx, b1.id), await dbBooking(ctx, b2.id)].filter((b) => b.status === "confirmed");
    expect(confirmed).toHaveLength(1);
  });

  it("[F18] the database refuses an entry that would make the balance negative (trigger)", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 5);
    let err: unknown;
    try {
      await ctx.db.execute(sql`insert into credit_entries (user_id, amount, reason, payout_method, reference, created_by)
        values (${u}, -6, 'payout', 'bank', 'TRX-1', 'manager')`);
    } catch (e) { err = e; }
    expect(err, "insert below zero was accepted").toBeDefined();
    expect(pgCode(err)).toBe("23514");
    expect(await creditBalanceDb(ctx, u)).toBe(5);
  });

  it("[F18] the ledger is append-only: update and delete are refused", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 7);
    await expect(ctx.db.execute(sql`update credit_entries set amount = 700 where user_id = ${u}`)).rejects.toThrow();
    await expect(ctx.db.execute(sql`delete from credit_entries where user_id = ${u}`)).rejects.toThrow();
    expect(await creditBalanceDb(ctx, u)).toBe(7);
  });

  it("[F18] manager payout: bank needs a reference, cash needs an open shift, cannot exceed the balance", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 40);
    const noRef = await ctx.call("POST", `/admin/users/${u}/credit/payout`, "manager", { amount: 10, method: "bank" });
    expectErr(noRef, 422, "reference_required");
    const mgrNoShift = await mkStaff(ctx, "manager");
    expectErr(await ctx.call("POST", `/admin/users/${u}/credit/payout`, mgrNoShift, { amount: 10, method: "cash" }), 422, "no_open_shift");
    expectErr(await ctx.call("POST", `/admin/users/${u}/credit/payout`, "manager", { amount: 41, method: "bank", reference: "X" }), 422, "insufficient_credit");
    const bank = await ctx.call("POST", `/admin/users/${u}/credit/payout`, "manager", { amount: 10, method: "bank", reference: "TRX-77" });
    expectStatus(bank, 201);
    expect(bank.body).toMatchObject({ amount: -10, reason: "payout", payoutMethod: "bank", reference: "TRX-77", createdBy: "manager" });
    expect(await creditBalanceDb(ctx, u)).toBe(30);
  });

  it("[F18] a cash payout reduces the manager's shift expected cash", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 40);
    const mgr = await mkStaff(ctx, "manager");
    const shift = must(await ctx.call("POST", "/shifts", mgr), 201, "manager shift").body.id as string;
    // Role separation: the manager no longer takes cash from members; their shift only carries credit payouts.
    const p = await ctx.call("POST", `/admin/users/${u}/credit/payout`, mgr, { amount: 15, method: "cash" });
    expectStatus(p, 201);
    expect(p.body).toMatchObject({ amount: -15, reason: "payout", payoutMethod: "cash" });
    const ledger = await creditRows(ctx, u);
    expect(ledger.find((e) => e.reason === "payout")!.shift_id).toBe(shift);
    const closed = await ctx.call("POST", `/shifts/${shift}/close`, mgr, { countedCash: 0 });
    expectStatus(closed, 200);
    expect(closed.body.expectedCash).toBe(-15); // 15 left the manager's cash
    expectErr(await ctx.call("POST", "/payments/cash", mgr, { bookingId: crypto.randomUUID(), amount: 1, receiptNo: nextReceipt() }), 403, "forbidden");
  });

  it("[F18] only the manager pays out; reception and the owner are refused", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 10);
    expectStatus(await ctx.call("POST", `/admin/users/${u}/credit/payout`, "reception", { amount: 1, method: "bank", reference: "r" }), 403);
    expectStatus(await ctx.call("POST", `/admin/users/${u}/credit/payout`, u, { amount: 1, method: "bank", reference: "r" }), 403);
  });

  it("[F18] staff can read a user's credit; a subscriber cannot read someone else's", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 12);
    const r = await ctx.call("GET", `/admin/users/${u}/credit`, "reception");
    expectStatus(r, 200);
    expect(r.body.balance).toBe(12);
    expect(r.body.entries[0]).toMatchObject({ amount: 12, reason: "refund" });
    expectStatus(await ctx.call("GET", `/admin/users/${u}/credit`, "manager"), 200);
    const other = await mkUser(ctx);
    expectStatus(await ctx.call("GET", `/admin/users/${u}/credit`, other), 403);
    expectErr(await ctx.call("GET", `/admin/users/nobody-here/credit`, "manager"), 404, "not_found");
  });

  it("[F18] a suspended member can still read their credit and pay what they owe with it", async () => {
    const u = await mkUser(ctx);
    await giveCredit(ctx, u, 40);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, u, room, WED, "19:00", "20:00", "online");
    await ctx.db.update(s.user).set({ status: "suspended", suspendedUntil: new Date(NOW.getTime() + 3 * 86_400_000) }).where(eq(s.user.id, u));
    expectStatus(await ctx.call("GET", "/me/credit", u), 200);
    expectStatus(await ctx.call("POST", "/payments/credit", u, { bookingId: b.id }), 201);
  });
});

// =====================================================================
// F11: DPay checkout and webhook
// =====================================================================
describe("F11 DPay checkout and signed webhook", () => {
  let ctx: Ctx;
  let room: string;
  beforeAll(async () => {
    ctx = await fsetup();
    room = await mkRoom(ctx, { hourlyPrice: 40 });
  });

  it("[F11] checkout opens a pending DPay payment; asking again returns the same one with 200", async () => {
    const u = await mkUser(ctx);
    const b = await bookRoom(ctx, u, room, TUE, "10:00", "11:00", "online");
    const first = await ctx.call("POST", "/payments/dpay/checkout", u, { bookingId: b.id });
    expectStatus(first, 201);
    expect(first.body.amount).toBe(40);
    expect(typeof first.body.checkoutUrl).toBe("string");
    const again = await ctx.call("POST", "/payments/dpay/checkout", u, { bookingId: b.id });
    expectStatus(again, 200);
    expect(again.body.paymentId).toBe(first.body.paymentId);
    const st = await ctx.call("GET", `/payments/${first.body.paymentId}`, u);
    expectStatus(st, 200);
    expect(st.body).toMatchObject({ id: first.body.paymentId, purpose: "booking", method: "dpay", status: "pending", amount: 40, bookingId: b.id });
    const [row] = await ctx.db.select().from(s.payments).where(eq(s.payments.id, first.body.paymentId));
    expect(row.dpaySessionId).toBeTruthy();
  });

  it("[F11] checkout refuses a cash booking (not_online_booking) and an unknown target (404)", async () => {
    const u = await mkUser(ctx);
    const b = await bookRoom(ctx, u, room, TUE, "12:00", "13:00", "cash");
    expectErr(await ctx.call("POST", "/payments/dpay/checkout", u, { bookingId: b.id }), 422, "not_online_booking");
    expectErr(await ctx.call("POST", "/payments/dpay/checkout", u, { bookingId: crypto.randomUUID() }), 404, "not_found");
  });

  it("[F11] checkout needs exactly one target", async () => {
    const u = await mkUser(ctx);
    expectStatus(await ctx.call("POST", "/payments/dpay/checkout", u, {}), 422);
    expectStatus(await ctx.call("POST", "/payments/dpay/checkout", u, { bookingId: crypto.randomUUID(), subscriptionId: crypto.randomUUID() }), 422);
  });

  it("[F11] a webhook with a bad signature is refused with 401 and changes nothing", async () => {
    const u = await mkUser(ctx);
    const b = await bookRoom(ctx, u, room, TUE, "14:00", "15:00", "online");
    const co = await dpayCheckout(ctx, u, { bookingId: b.id });
    const sid = await sessionOf(ctx, co.paymentId);
    await stub(ctx).markPaid(sid);
    expectErr(await webhook(ctx, sid, { badSignature: true }), 401, "invalid_signature");
    const missing = await ctx.req("POST", "/payments/dpay/webhook", undefined, JSON.stringify({ sessionId: sid }), { "content-type": "application/json" });
    expectErr(missing, 401, "invalid_signature");
    // Read the row directly: GET /payments/{id} re-reads the DPay session (R12), which would legitimately settle it.
    const [p] = await ctx.db.select().from(s.payments).where(eq(s.payments.id, co.paymentId));
    expect(p.status).toBe("pending");
    expect((await dbBooking(ctx, b.id)).status).toBe("pending_payment");
  });

  it("[F11] a signed webhook for a paid session confirms the booking; a duplicate webhook is idempotent", async () => {
    const u = await mkUser(ctx);
    const b = await bookRoom(ctx, u, room, TUE, "16:00", "17:00", "online");
    const co = await dpayCheckout(ctx, u, { bookingId: b.id });
    const sid = await sessionOf(ctx, co.paymentId);
    await stub(ctx).markPaid(sid, 41);
    const w1 = await webhook(ctx, sid);
    expectStatus(w1, 200);
    expect(w1.body).toEqual({ ok: true });
    const st = (await ctx.call("GET", `/payments/${co.paymentId}`, u)).body;
    expect(st).toMatchObject({ status: "paid", amount: 40, amountCharged: 41 });
    expect(st.paidAt).toBeTruthy();
    const row = await dbBooking(ctx, b.id);
    expect(row.status).toBe("confirmed");
    expect(row.payBy).toBeNull();
    const w2 = await webhook(ctx, sid);
    expectStatus(w2, 200);
    const pays = await ctx.db.select().from(s.payments).where(eq(s.payments.bookingId, b.id));
    expect(pays).toHaveLength(1);
    expect((await apiBooking(ctx, u, b.id)).amountPaid).toBe(40);
    if (await tableExists(ctx, "credit_entries")) expect(await creditRows(ctx, u)).toHaveLength(0);
  });

  it("[F11] a webhook for an unknown session answers 200 and does nothing", async () => {
    const r = await webhook(ctx, "no-such-session");
    expectStatus(r, 200);
  });

  it("[F11] a session whose amount is below the payment is not accepted as paid", async () => {
    const u = await mkUser(ctx);
    const b = await bookRoom(ctx, u, room, WED, "10:00", "11:00", "online");
    const co = await dpayCheckout(ctx, u, { bookingId: b.id });
    const sid = await sessionOf(ctx, co.paymentId);
    // The provider session was opened for 40; make the stored payment claim more than DPay will report.
    await ctx.db.update(s.payments).set({ amount: 55 }).where(eq(s.payments.id, co.paymentId));
    await stub(ctx).markPaid(sid);
    const w = await webhook(ctx, sid);
    expect(w.status).toBeLessThan(500);
    const [p] = await ctx.db.select().from(s.payments).where(eq(s.payments.id, co.paymentId));
    expect(p.status).not.toBe("paid");
    expect((await dbBooking(ctx, b.id)).status).toBe("pending_payment");
  });

  it("[F11] a failed session marks the payment failed and leaves the booking unpaid", async () => {
    const u = await mkUser(ctx);
    const b = await bookRoom(ctx, u, room, WED, "12:00", "13:00", "online");
    const co = await dpayCheckout(ctx, u, { bookingId: b.id });
    const sid = await sessionOf(ctx, co.paymentId);
    await stub(ctx).markFailed(sid);
    expectStatus(await webhook(ctx, sid), 200);
    expect((await ctx.call("GET", `/payments/${co.paymentId}`, u)).body.status).toBe("failed");
    expect((await dbBooking(ctx, b.id)).status).toBe("pending_payment");
  });

  it("[F11][Q9] a DPay payment that arrives after the hold expired becomes account credit", async () => {
    const u = await mkUser(ctx);
    const b = await bookRoom(ctx, u, room, WED, "14:00", "15:00", "online");
    const co = await dpayCheckout(ctx, u, { bookingId: b.id });
    const sid = await sessionOf(ctx, co.paymentId);
    // 16 minutes later (pay hold 15): any booking request expires the hold lazily.
    ctx.setNow(new Date(NOW.getTime() + 16 * MIN));
    try {
      const other = await mkUser(ctx);
      await bookRoom(ctx, other, room, THU, "10:00", "11:00", "cash");
      expect((await dbBooking(ctx, b.id)).status).toBe("cancelled");
      await stub(ctx).markPaid(sid);
      expectStatus(await webhook(ctx, sid), 200);
      expect((await ctx.call("GET", `/payments/${co.paymentId}`, u)).body.status).toBe("paid");
      expect((await dbBooking(ctx, b.id)).status).toBe("cancelled");
      const ledger = await creditRows(ctx, u);
      expect(ledger).toEqual([expect.objectContaining({ amount: 40, reason: "late_payment", payment_id: co.paymentId })]);
      expect((await ctx.call("GET", "/me/credit", u)).body.balance).toBe(40);
      // and the late webhook delivered again does not add credit twice
      expectStatus(await webhook(ctx, sid), 200);
      expect(await creditBalanceDb(ctx, u)).toBe(40);
    } finally { ctx.setNow(NOW); }
  });

  it("[F11] checkout for a booking whose hold has passed is refused (hold_expired or wrong_state)", async () => {
    const u = await mkUser(ctx);
    const b = await bookRoom(ctx, u, room, THU, "14:00", "15:00", "online");
    ctx.setNow(new Date(NOW.getTime() + 20 * MIN));
    try {
      const r = await ctx.call("POST", "/payments/dpay/checkout", u, { bookingId: b.id });
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(["hold_expired", "wrong_state"]).toContain(r.body.error.code);
    } finally { ctx.setNow(NOW); }
  });

  it("[F11] paying a subscription through DPay activates it and confirms its pending seat days", async () => {
    const u = await mkUser(ctx);
    const planId = await mkPlan(ctx, { price: 120 });
    const sub = must(await ctx.call("POST", "/subscriptions", u, { planId, startDate: MON, acceptContract: true }), 201, "buy");
    const seat = await bookSeat(ctx, u, sub.body.id, TUE);
    expect((await dbBooking(ctx, seat.id)).status).toBe("pending_payment");
    const co = await dpayCheckout(ctx, u, { subscriptionId: sub.body.id });
    expect(co.amount).toBe(120);
    const sid = await sessionOf(ctx, co.paymentId);
    await stub(ctx).markPaid(sid);
    expectStatus(await webhook(ctx, sid), 200);
    const [row] = await ctx.db.select().from(s.subscriptions).where(eq(s.subscriptions.id, sub.body.id));
    expect(row.status).toBe("active");
    expect((await dbBooking(ctx, seat.id)).status).toBe("confirmed");
    expect((await ctx.call("GET", `/payments/${co.paymentId}`, u)).body.purpose).toBe("subscription");
  });

  it("[F11] payment status is visible to the owner and staff, not to another subscriber", async () => {
    const u = await mkUser(ctx);
    const b = await bookRoom(ctx, u, room, THU, "16:00", "17:00", "online");
    const co = await dpayCheckout(ctx, u, { bookingId: b.id });
    expectStatus(await ctx.call("GET", `/payments/${co.paymentId}`, "reception"), 200);
    const other = await mkUser(ctx);
    expectErr(await ctx.call("GET", `/payments/${co.paymentId}`, other), 404, "not_found");
  });

  it("[F11] a suspended owner can still pay online", async () => {
    const u = await mkUser(ctx);
    const b = await bookRoom(ctx, u, room, THU, "18:00", "19:00", "online");
    await ctx.db.update(s.user).set({ status: "suspended", suspendedUntil: new Date(NOW.getTime() + 86_400_000) }).where(eq(s.user.id, u));
    expectStatus(await ctx.call("POST", "/payments/dpay/checkout", u, { bookingId: b.id }), 201);
  });

  it("[F11] the database allows only one pending DPay payment per booking", async () => {
    const u = await mkUser(ctx);
    const b = await bookRoom(ctx, u, room, THU, "12:00", "13:00", "online");
    const co = await dpayCheckout(ctx, u, { bookingId: b.id });
    expect(co.paymentId).toBeTruthy();
    let err: unknown;
    try {
      await ctx.db.execute(sql`insert into payments (kind, user_id, booking_id, amount, method, status, dpay_session_id, purpose)
        values ('charge', ${u}, ${b.id}, 40, 'dpay', 'pending', ${"dup-" + uniq()}, 'booking')`);
    } catch (e) { err = e; }
    expect(pgCode(err)).toBe("23505");
  });

  it("[F11] without DPay configured the DPay routes answer 503 not_configured", async () => {
    const bare = createApp({ db: ctx.db, getUser: async () => ({ id: "alice", name: "Alice", role: "subscriber", status: "active", suspendedUntil: null }), now: () => NOW });
    const r = await bare.request("/api/v1/payments/dpay/checkout", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bookingId: crypto.randomUUID() }),
    });
    expect(r.status).toBe(503);
    expect((await r.json()).error.code).toBe("not_configured");
  });
});

// =====================================================================
// F19: online extend, the added time paid through DPay
// =====================================================================
describe("F19 online extend", () => {
  let ctx: Ctx;
  beforeAll(async () => { ctx = await fsetup(); });

  /** An online room booking, fully paid through DPay. */
  async function paidOnline(day: string, from = "10:00", to = "11:00") {
    const u = await mkUser(ctx);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, u, room, day, from, to, "online");
    await dpayPay(ctx, u, { bookingId: b.id });
    expect((await dbBooking(ctx, b.id)).status).toBe("confirmed");
    return { u, room, id: b.id };
  }

  it("[F19][Q18] the owner cannot start an online extend; only staff can", async () => {
    const { u, id } = await paidOnline(TUE);
    expectStatus(await ctx.call("PATCH", `/bookings/${id}`, u, { action: "extend", endsAt: iso(TUE, "12:00") }), 403);
    expect(ms((await dbBooking(ctx, id)).endsAt)).toBe(ms(at(TUE, "11:00")));
  });

  it("[F19] an unpaid online booking cannot be extended (unpaid_booking)", async () => {
    const u = await mkUser(ctx);
    const room = await mkRoom(ctx);
    const b = await bookRoom(ctx, u, room, TUE, "10:00", "11:00", "online");
    expectErr(await ctx.call("PATCH", `/bookings/${b.id}`, "reception", { action: "extend", endsAt: iso(TUE, "12:00") }), 422, "unpaid_booking");
    expect(ms((await dbBooking(ctx, b.id)).endsAt)).toBe(ms(at(TUE, "11:00")));
  });

  it("[F19] staff extend holds the room at once and opens a separate pending extension for the added time", async () => {
    const { u, id } = await paidOnline(TUE, "13:00", "14:00");
    const r = await ctx.call("PATCH", `/bookings/${id}`, "reception", { action: "extend", endsAt: iso(TUE, "15:00") });
    expectStatus(r, 200);
    expect(ms(r.body.booking.endsAt)).toBe(ms(at(TUE, "15:00")));
    expect(r.body.booking.status).toBe("confirmed");
    expect(r.body.extension).toMatchObject({ price: 40, status: "pending_payment" });
    expect(ms(r.body.extension.payBy)).toBe(NOW.getTime() + 15 * MIN);
    // the original booking keeps its price and its payment
    const view = await apiBooking(ctx, u, id);
    expect(view.amountDue).toBe(40);
    expect(view.amountPaid).toBe(40);
    const list = await ctx.call("GET", `/bookings/${id}/extensions`, u);
    expectStatus(list, 200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ minutes: 60, price: 40, status: "pending_payment", paidAt: null });
    expect(ms(list.body[0].oldEndsAt)).toBe(ms(at(TUE, "14:00")));
    expect(ms(list.body[0].newEndsAt)).toBe(ms(at(TUE, "15:00")));
    // one at a time
    expectErr(await ctx.call("PATCH", `/bookings/${id}`, "reception", { action: "extend", endsAt: iso(TUE, "16:00") }), 409, "extension_pending");
    // the added time is really held: someone else cannot book 14:00-15:00 in that room
    const room = (await dbBooking(ctx, id)).spaceId;
    const other = await mkUser(ctx);
    const clash = await ctx.call("POST", "/bookings", other, {
      kind: "room", spaceId: room, startsAt: iso(TUE, "14:00"), endsAt: iso(TUE, "15:00"), attendees: 2, paymentMethod: "cash",
    });
    expectErr(clash, 409, "conflict");
  });

  it("[F19] extending into time someone else holds gives 409 conflict and changes nothing", async () => {
    const { id, room } = await paidOnline(WED);
    const other = await mkUser(ctx);
    await bookRoom(ctx, other, room, WED, "11:00", "12:00", "cash");
    expectErr(await ctx.call("PATCH", `/bookings/${id}`, "reception", { action: "extend", endsAt: iso(WED, "12:00") }), 409, "conflict");
    expect(ms((await dbBooking(ctx, id)).endsAt)).toBe(ms(at(WED, "11:00")));
    expect((await ctx.call("GET", `/bookings/${id}/extensions`, "reception")).body).toHaveLength(0);
  });

  it("[F19] paying the extension through DPay marks it paid and raises the booking price", async () => {
    const { u, id } = await paidOnline(WED, "14:00", "15:00");
    const ext = must(await ctx.call("PATCH", `/bookings/${id}`, "reception", { action: "extend", endsAt: iso(WED, "16:00") }), 200, "extend").body.extension;
    const co = await dpayCheckout(ctx, u, { extensionId: ext.id });
    expect(co.amount).toBe(40);
    const sid = await sessionOf(ctx, co.paymentId);
    await stub(ctx).markPaid(sid);
    expectStatus(await webhook(ctx, sid), 200);
    const st = (await ctx.call("GET", `/payments/${co.paymentId}`, u)).body;
    expect(st).toMatchObject({ purpose: "extension", status: "paid", bookingId: id, extensionId: ext.id });
    const list = (await ctx.call("GET", `/bookings/${id}/extensions`, u)).body;
    expect(list[0].status).toBe("paid");
    expect(list[0].paidAt).toBeTruthy();
    const view = await apiBooking(ctx, u, id);
    expect(view.amountDue).toBe(80);
    expect(view.amountPaid).toBe(80);
    expect(ms(view.endsAt)).toBe(ms(at(WED, "16:00")));
  });

  it("[F19] the extension can be paid with account credit", async () => {
    const { u, id } = await paidOnline(WED, "17:00", "18:00");
    await giveCredit(ctx, u, 40);
    const ext = must(await ctx.call("PATCH", `/bookings/${id}`, "reception", { action: "extend", endsAt: iso(WED, "19:00") }), 200, "extend").body.extension;
    expectStatus(await ctx.call("POST", "/payments/credit", u, { extensionId: ext.id }), 201);
    expect((await ctx.call("GET", `/bookings/${id}/extensions`, u)).body[0].status).toBe("paid");
    expect((await apiBooking(ctx, u, id)).amountPaid).toBe(80);
    expect(await creditBalanceDb(ctx, u)).toBe(0);
  });

  it("[F19] unpaid past pay_by: only the added time reverts (lazy expiry); the paid booking is intact and the time is free again", async () => {
    const { u, id, room } = await paidOnline(THU);
    const ext = must(await ctx.call("PATCH", `/bookings/${id}`, "reception", { action: "extend", endsAt: iso(THU, "12:00") }), 200, "extend").body.extension;
    const paysBefore = await ctx.db.select().from(s.payments).where(eq(s.payments.bookingId, id));
    ctx.setNow(new Date(NOW.getTime() + 16 * MIN));
    try {
      // any booking request runs the lazy expiry; the freed hour can be booked by someone else
      const other = await mkUser(ctx);
      const r = await ctx.call("POST", "/bookings", other, {
        kind: "room", spaceId: room, startsAt: iso(THU, "11:00"), endsAt: iso(THU, "12:00"), attendees: 2, paymentMethod: "cash",
      });
      expectStatus(r, 201);
      const b = await dbBooking(ctx, id);
      expect(ms(b.endsAt)).toBe(ms(at(THU, "11:00")));
      expect(b.status).toBe("confirmed");
      expect(b.price).toBe(40);
      expect((await apiBooking(ctx, u, id)).amountPaid).toBe(40);
      expect(await ctx.db.select().from(s.payments).where(eq(s.payments.bookingId, id))).toHaveLength(paysBefore.length);
      const list = (await ctx.call("GET", `/bookings/${id}/extensions`, u)).body;
      expect(list.find((e: { id: string }) => e.id === ext.id).status).toBe("expired");
    } finally { ctx.setNow(NOW); }
  });

  it("[F19][F2] the expire-unpaid worker job reverts an unpaid extension; a moved end is not touched", async () => {
    const { id } = await paidOnline(THU, "14:00", "15:00");
    const ext = must(await ctx.call("PATCH", `/bookings/${id}`, "reception", { action: "extend", endsAt: iso(THU, "16:00") }), 200, "extend").body.extension;
    const later = new Date(NOW.getTime() + 16 * MIN);
    const n = await runJob(ctx, "expire-unpaid", later);
    expect(n).toBeGreaterThanOrEqual(1);
    const b = await dbBooking(ctx, id);
    expect(ms(b.endsAt)).toBe(ms(at(THU, "15:00")));
    expect(b.status).toBe("confirmed");
    const [e] = await rows(ctx, sql`select status::text as status from booking_extensions where id = ${ext.id}`);
    expect(e.status).toBe("expired");
  });

  it("[F19][Q9] an extension paid through DPay after it expired becomes credit and does not move the booking", async () => {
    const { u, id } = await paidOnline(THU, "17:00", "18:00");
    const ext = must(await ctx.call("PATCH", `/bookings/${id}`, "reception", { action: "extend", endsAt: iso(THU, "19:00") }), 200, "extend").body.extension;
    const co = await dpayCheckout(ctx, u, { extensionId: ext.id });
    const sid = await sessionOf(ctx, co.paymentId);
    await runJob(ctx, "expire-unpaid", new Date(NOW.getTime() + 16 * MIN));
    await stub(ctx).markPaid(sid);
    expectStatus(await webhook(ctx, sid), 200);
    const b = await dbBooking(ctx, id);
    expect(ms(b.endsAt)).toBe(ms(at(THU, "18:00")));
    expect(b.price).toBe(40);
    expect(await creditRows(ctx, u)).toEqual([expect.objectContaining({ amount: 40, reason: "late_payment", payment_id: co.paymentId })]);
  });

  it("[F19] cash extend still works as before and has no extension row", async () => {
    const u = await mkUser(ctx);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, u, room, TUE, "17:00", "18:00", "cash");
    await payCash(ctx, { bookingId: b.id }, 40);
    const r = await ctx.call("PATCH", `/bookings/${b.id}`, "reception", { action: "extend", endsAt: iso(TUE, "19:00"), amount: 40, receiptNo: nextReceipt() });
    expectStatus(r, 200);
    expect(r.body.extension).toBeUndefined();
    const [p] = await rows(ctx, sql`select count(*)::int as n from payments where booking_id = ${b.id} and purpose = 'booking'`);
    expect(p.n).toBe(2);
  });

  it("[F19] the database keeps one pending extension per booking and refuses deletes", async () => {
    const { id } = await paidOnline(MON2);
    must(await ctx.call("PATCH", `/bookings/${id}`, "reception", { action: "extend", endsAt: iso(MON2, "12:00") }), 200, "extend");
    let err: unknown;
    try {
      await ctx.db.execute(sql`insert into booking_extensions (booking_id, old_ends_at, new_ends_at, minutes, price, status, pay_by)
        values (${id}, ${at(MON2, "12:00").toISOString()}::timestamptz, ${at(MON2, "13:00").toISOString()}::timestamptz, 60, 40, 'pending_payment', now())`);
    } catch (e) { err = e; }
    expect(pgCode(err)).toBe("23505");
    await expect(ctx.db.execute(sql`delete from booking_extensions where booking_id = ${id}`)).rejects.toThrow();
  });
});

// =====================================================================
// F1-F4: worker jobs, called directly with a fixed now
// =====================================================================
describe("F1-F4 worker jobs", () => {
  let ctx: Ctx;
  beforeAll(async () => {
    ctx = await fsetup();
    await setSettings(ctx, { releaseAfterMin: 30, restoreWindowMin: 60 });
  });

  it("[F1] a paid room no-show is released after release_after_min; the money is kept and no credit is added", async () => {
    const u = await mkUser(ctx);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, u, room, MON, "10:00", "12:00", "cash");
    await payCash(ctx, { bookingId: b.id }, 80);
    await runJob(ctx, "release-no-shows", at(MON, "10:29"));
    expect((await dbBooking(ctx, b.id)).status).toBe("confirmed");
    const n = await runJob(ctx, "release-no-shows", at(MON, "10:30"));
    expect(n).toBeGreaterThanOrEqual(1);
    const row = await dbBooking(ctx, b.id);
    expect(row.status).toBe("released");
    expect(ms(row.releasedAt)).toBe(ms(at(MON, "10:30")));
    expect((await apiBooking(ctx, u, b.id)).amountPaid).toBe(80);
    const refunds = await ctx.db.select().from(s.payments).where(eq(s.payments.bookingId, b.id));
    expect(refunds.every((p) => p.kind === "charge")).toBe(true);
    if (await tableExists(ctx, "credit_entries")) expect(await creditRows(ctx, u)).toHaveLength(0);
    // restore inside the window
    ctx.setNow(at(MON, "11:00"));
    try {
      const r = await ctx.call("PATCH", `/bookings/${b.id}`, u, { action: "restore" });
      expectStatus(r, 200);
      expect(r.body.booking.status).toBe("confirmed");
    } finally { ctx.setNow(NOW); }
  });

  it("[F1] restore after the restore window is refused", async () => {
    const u = await mkUser(ctx);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, u, room, MON, "10:00", "13:00", "cash");
    await payCash(ctx, { bookingId: b.id }, 120);
    await runJob(ctx, "release-no-shows", at(MON, "10:30"));
    ctx.setNow(at(MON, "11:31"));
    try {
      expectErr(await ctx.call("PATCH", `/bookings/${b.id}`, u, { action: "restore" }), 409, "restore_window_over");
    } finally { ctx.setNow(NOW); }
  });

  it("[F1] unpaid, checked-in and already-ended bookings are not released", async () => {
    const u1 = await mkUser(ctx);
    const u2 = await mkUser(ctx);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const unpaid = await bookRoom(ctx, u1, room, MON, "14:00", "15:00", "cash");
    const inside = await bookRoom(ctx, u2, room, MON, "16:00", "17:00", "cash");
    await payCash(ctx, { bookingId: inside.id }, 40);
    await ctx.db.update(s.bookings).set({ status: "checked_in" }).where(eq(s.bookings.id, inside.id));
    await runJob(ctx, "release-no-shows", at(MON, "16:45"));
    expect((await dbBooking(ctx, unpaid.id)).status).not.toBe("released");
    expect((await dbBooking(ctx, inside.id)).status).toBe("checked_in");
    // ended: a paid booking whose end has passed is left alone
    const u3 = await mkUser(ctx);
    const ended = await bookRoom(ctx, u3, room, MON, "18:00", "19:00", "cash");
    await payCash(ctx, { bookingId: ended.id }, 40);
    await runJob(ctx, "release-no-shows", at(MON, "19:00"));
    expect((await dbBooking(ctx, ended.id)).status).toBe("confirmed");
  });

  it("[F1] seat days are released only when settings.release_seats is on", async () => {
    const u = await mkUser(ctx);
    const sub = await buySub(ctx, u);
    const seat = await bookSeat(ctx, u, sub, TUE);
    expect((await dbBooking(ctx, seat.id)).status).toBe("confirmed");
    await setSettings(ctx, { releaseSeats: false });
    await runJob(ctx, "release-no-shows", at(TUE, "09:45"));
    expect((await dbBooking(ctx, seat.id)).status).toBe("confirmed");
    await setSettings(ctx, { releaseSeats: true });
    await runJob(ctx, "release-no-shows", at(TUE, "09:45"));
    expect((await dbBooking(ctx, seat.id)).status).toBe("released");
    await setSettings(ctx, { releaseSeats: false });
  });

  it("[F2] expire-unpaid cancels an unpaid online booking and an unpaid subscription past pay_by", async () => {
    const u = await mkUser(ctx);
    const room = await mkRoom(ctx);
    const b = await bookRoom(ctx, u, room, WED, "10:00", "11:00", "online");
    const u2 = await mkUser(ctx);
    const planId = await mkPlan(ctx);
    const sub = must(await ctx.call("POST", "/subscriptions", u2, { planId, startDate: TUE, acceptContract: true }), 201, "buy").body.id;
    await setSettings(ctx, { subPayHoldMin: 15 });
    await runJob(ctx, "expire-unpaid", new Date(NOW.getTime() + 14 * MIN));
    expect((await dbBooking(ctx, b.id)).status).toBe("pending_payment");
    const n = await runJob(ctx, "expire-unpaid", new Date(NOW.getTime() + 16 * MIN));
    expect(n).toBeGreaterThanOrEqual(2);
    expect((await dbBooking(ctx, b.id)).status).toBe("cancelled");
    const [row] = await ctx.db.select().from(s.subscriptions).where(eq(s.subscriptions.id, sub));
    expect(row.status).toBe("cancelled");
  });

  it("[F3] auto check-out closes open visits at that day's closing time and completes ended checked-in bookings", async () => {
    const u = await mkUser(ctx);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, u, room, MON, "11:00", "12:00", "cash");
    await payCash(ctx, { bookingId: b.id }, 40);
    await ctx.db.update(s.bookings).set({ status: "checked_in" }).where(eq(s.bookings.id, b.id));
    const [v] = await ctx.db.insert(s.visits).values({ userId: u, bookingId: b.id, checkinAt: at(MON, "11:05") }).returning();
    await runJob(ctx, "auto-checkout", at(MON, "20:59"));
    expect((await ctx.db.select().from(s.visits).where(eq(s.visits.id, v.id)))[0].checkoutAt).toBeNull();
    const n = await runJob(ctx, "auto-checkout", at(MON, "21:01"));
    expect(n).toBeGreaterThanOrEqual(1);
    const [after] = await ctx.db.select().from(s.visits).where(eq(s.visits.id, v.id));
    expect(ms(after.checkoutAt)).toBe(ms(at(MON, "21:00")));
    expect(after.checkoutType).toBe("auto");
    expect((await dbBooking(ctx, b.id)).status).toBe("completed");
  });

  it("[F3] a visit left open from an earlier day closes at that day's closing; on a closed day at check-in time", async () => {
    const u1 = await mkUser(ctx);
    const u2 = await mkUser(ctx);
    const [old] = await ctx.db.insert(s.visits).values({ userId: u1, checkinAt: at(SUN, "15:00") }).returning();
    const [fri] = await ctx.db.insert(s.visits).values({ userId: u2, checkinAt: at(FRI, "10:00") }).returning();
    await runJob(ctx, "auto-checkout", at(MON, "08:00"));
    const [o] = await ctx.db.select().from(s.visits).where(eq(s.visits.id, old.id));
    expect(ms(o.checkoutAt)).toBe(ms(at(SUN, "21:00")));
    expect(o.checkoutType).toBe("auto");
    await runJob(ctx, "auto-checkout", at(FRI, "10:05"));
    const [f] = await ctx.db.select().from(s.visits).where(eq(s.visits.id, fri.id));
    expect(ms(f.checkoutAt)).toBe(ms(at(FRI, "10:00")));
    expect(f.checkoutType).toBe("auto");
  });

  it("[F4] clear-suspensions reactivates a user whose suspension has ended, not before", async () => {
    const u = await mkUser(ctx);
    await ctx.db.update(s.user).set({ status: "suspended", suspendedUntil: at(TUE, "10:00") }).where(eq(s.user.id, u));
    await runJob(ctx, "clear-suspensions", at(TUE, "09:59"));
    expect((await dbUser(ctx, u)).status).toBe("suspended");
    const n = await runJob(ctx, "clear-suspensions", at(TUE, "10:00"));
    expect(n).toBeGreaterThanOrEqual(1);
    const row = await dbUser(ctx, u);
    expect(row.status).toBe("active");
    expect(row.suspendedUntil).toBeNull();
  });
});

// =====================================================================
// Identity: no national ID; append-only face photos the member sends and never sees; user search
// =====================================================================
describe("member photos (no national ID) and user search", () => {
  let ctx: Ctx;
  let u: string;
  const png = (b: Buffer = PNG_1x1) => new Uint8Array(b);
  beforeAll(async () => {
    ctx = await fsetup();
    u = await mkUser(ctx, { name: "Zainab Search" });
  });

  it("the national ID routes are gone and /me carries no ID field", async () => {
    expect((await ctx.call("PUT", `/reception/users/${u}/identity`, "reception", { nationalId: "119900123456" })).status).toBe(404);
    expect((await ctx.call("GET", `/users/${u}/national-id`, "manager")).status).toBe(404);
    expect((await ctx.req("PUT", `/reception/users/${u}/photo`, "reception", png(), { "content-type": "image/png" })).status).toBe(404);
    const me = await ctx.call("GET", "/me", u);
    expectStatus(me, 200);
    expect(me.body).not.toHaveProperty("nationalIdLast4");
  });

  it("the member sends a photo; a bad, non-image or oversized file is refused", async () => {
    expectErr(await ctx.req("POST", "/me/photos", u, png(Buffer.from("not an image")), { "content-type": "image/png" }), 422, "bad_image");
    expect((await ctx.req("POST", "/me/photos", u, png(Buffer.from("GIF89a....")), { "content-type": "image/gif" })).status).toBe(422);
    expect((await ctx.req("POST", "/me/photos", u, png(Buffer.concat([PNG_1x1, Buffer.alloc(2 * 1024 * 1024 + 10)])), { "content-type": "image/png" })).status).toBe(422);
    const r = await ctx.req("POST", "/me/photos", u, png(), { "content-type": "image/png" });
    expectStatus(r, 201);
    expect(r.body).toEqual({ count: 1, max: 5 });
    expect(JSON.stringify(r.body)).not.toMatch(/\.png/);
  });

  it("the member sees only how many photos they sent, never the photos", async () => {
    const c = await ctx.call("GET", "/me/photos/count", u);
    expectStatus(c, 200);
    expect(c.body).toEqual({ count: 1, max: 5 });
    const [row] = await rows(ctx, sql`select key from user_photos where user_id = ${u}`);
    expect((await ctx.req("GET", `/photos/${row.key}`, u)).status).toBe(403);
  });

  it("reception and the manager see the photo privately; anyone else cannot", async () => {
    const [row] = await rows(ctx, sql`select key from user_photos where user_id = ${u}`);
    const got = await ctx.req("GET", `/photos/${row.key}`, "reception");
    expect(got.status).toBe(200);
    expect(Buffer.from(got.bytes).equals(PNG_1x1)).toBe(true);
    expect(got.headers.get("cache-control") ?? "").toContain("private");
    expect((await ctx.req("GET", `/photos/${row.key}`, "manager")).status).toBe(200);
    expect((await ctx.req("GET", `/photos/${row.key}`, await mkUser(ctx))).status).toBe(403);
    expect((await ctx.req("GET", "/photos/../../package.json", "reception")).status).toBe(404);
  });

  it("a sent photo can never be changed or removed, even directly in the database", async () => {
    await expect(ctx.db.execute(sql`update user_photos set key = 'x.png' where user_id = ${u}`)).rejects.toThrow();
    await expect(ctx.db.execute(sql`delete from user_photos where user_id = ${u}`)).rejects.toThrow();
  });

  it("the member may add more photos up to 5; staff get them newest first", async () => {
    for (let i = 2; i <= 5; i++) expectStatus(await ctx.req("POST", "/me/photos", u, png(), { "content-type": "image/png" }), 201);
    expectErr(await ctx.req("POST", "/me/photos", u, png(), { "content-type": "image/png" }), 422, "photo_limit");
    const card = await ctx.call("GET", `/reception/users/${u}`, "reception");
    expectStatus(card, 200);
    const keys = card.body.photoKeys as string[];
    expect(keys).toHaveLength(5);
    const stored = await rows(ctx, sql`select key from user_photos where user_id = ${u} order by created_at desc, id desc`);
    expect(keys).toEqual(stored.map((x) => x.key));
    expect(card.body.user.photoKey).toBe(keys[0]);
  });

  it("reception searches users by name with at least 2 characters; subscribers cannot", async () => {
    const r = await ctx.call("GET", `/reception/users?q=${encodeURIComponent("zainab")}`, "reception");
    expectStatus(r, 200);
    const hit = (r.body as { id: string }[]).find((x) => x.id === u);
    expect(hit).toMatchObject({ id: u, name: "Zainab Search", status: "active", hasActiveDevice: false });
    expect(hit).not.toHaveProperty("nationalIdLast4");
    expect((hit as unknown as { photoKey: string | null }).photoKey).toBeTruthy();
    expectStatus(await ctx.call("GET", "/reception/users?q=z", "reception"), 422);
    expectStatus(await ctx.call("GET", "/reception/users?q=zainab", u), 403);
  });
});

// =====================================================================
// F15: contract versions
// =====================================================================
describe("F15 contract versions", () => {
  let ctx: Ctx;
  let v1: string;
  let v2: string;
  beforeAll(async () => { ctx = await fsetup(); });

  it("[F15] the current contract is public", async () => {
    const r = await ctx.call("GET", "/contracts/current");
    expectStatus(r, 200);
    expect(r.body).toMatchObject({ version: 1 });
    v1 = r.body.id;
  });

  it("[F15] the manager publishes a new version (max+1); a past effective date is refused; others are forbidden", async () => {
    expectErr(await ctx.call("POST", "/admin/contracts", "manager", { body: "old", effectiveFrom: "2027-01-03" }), 422, "past");
    expectStatus(await ctx.call("POST", "/admin/contracts", "reception", { body: "x", effectiveFrom: MON }), 403);
    const r = await ctx.call("POST", "/admin/contracts", "manager", { body: "contract two", effectiveFrom: MON });
    expectStatus(r, 201);
    expect(r.body).toMatchObject({ version: 2, body: "contract two", effectiveFrom: MON });
    v2 = r.body.id;
    expect((await ctx.call("GET", "/contracts/current")).body).toMatchObject({ id: v2, version: 2 });
  });

  it("[F15] a future version does not replace the current one before its date", async () => {
    const r = await ctx.call("POST", "/admin/contracts", "manager", { body: "contract three", effectiveFrom: "2027-02-01" });
    expectStatus(r, 201);
    expect(r.body.version).toBe(3);
    expect((await ctx.call("GET", "/contracts/current")).body.id).toBe(v2);
  });

  it("[F15] buying with an outdated contract version is refused with the current id", async () => {
    const u = await mkUser(ctx);
    const planId = await mkPlan(ctx);
    const r = await ctx.call("POST", "/subscriptions", u, { planId, startDate: MON, acceptContract: true, contractVersionId: v1 });
    expectErr(r, 409, "contract_changed");
    expect(r.body.error.details).toMatchObject({ currentVersionId: v2 });
  });

  it("[F15] buying with the current version stamps it; the owner reads the accepted text", async () => {
    const u = await mkUser(ctx);
    const planId = await mkPlan(ctx);
    const sub = await ctx.call("POST", "/subscriptions", u, { planId, startDate: MON, acceptContract: true, contractVersionId: v2 });
    expectStatus(sub, 201);
    const c = await ctx.call("GET", `/me/subscriptions/${sub.body.id}/contract`, u);
    expectStatus(c, 200);
    expect(c.body).toMatchObject({ version: 2, body: "contract two" });
    expect(c.body.acceptedAt).toBeTruthy();
    expectStatus(await ctx.call("GET", `/me/subscriptions/${sub.body.id}/contract`, "reception"), 200);
    const other = await mkUser(ctx);
    expectStatus(await ctx.call("GET", `/me/subscriptions/${sub.body.id}/contract`, other), 404);
    // without contractVersionId the current one is still stamped (old clients keep working)
    const u2 = await mkUser(ctx);
    const sub2 = await ctx.call("POST", "/subscriptions", u2, { planId, startDate: MON, acceptContract: true });
    expectStatus(sub2, 201);
    expect((await ctx.call("GET", `/me/subscriptions/${sub2.body.id}/contract`, u2)).body.version).toBe(2);
  });

  it("[F15] the manager lists versions with acceptance counts", async () => {
    const r = await ctx.call("GET", "/admin/contracts", "manager");
    expectStatus(r, 200);
    const two = (r.body as { id: string; acceptedCount: number }[]).find((x) => x.id === v2);
    expect(two!.acceptedCount).toBe(2);
    expectStatus(await ctx.call("GET", "/admin/contracts", "reception"), 403);
  });
});

// =====================================================================
// F5 + S2: device activation and check-in points
// =====================================================================
describe("F5 attendance device activation (passkey)", () => {
  let ctx: Ctx;
  beforeAll(async () => { ctx = await fsetup(); });

  it("[F5] activation needs a photo the member sent (photo_missing); no national ID is asked for", async () => {
    const u = await mkUser(ctx);
    expectErr(await ctx.call("POST", "/reception/activations", "reception", { userId: u }), 422, "photo_missing");
    expectErr(await ctx.call("POST", "/reception/activations", "reception", { userId: "nobody-here" }), 404, "not_found");
    expectStatus(await ctx.call("POST", "/reception/activations", u, { userId: u }), 403);
  });

  it("[F5] a suspended user cannot be activated", async () => {
    const u = await mkUser(ctx);
    await givePhoto(ctx, u);
    await ctx.db.update(s.user).set({ status: "suspended", suspendedUntil: new Date(NOW.getTime() + 86_400_000) }).where(eq(s.user.id, u));
    expectErr(await ctx.call("POST", "/reception/activations", "reception", { userId: u }), 403, "suspended");
  });

  it("[F5] activation token: 10 minutes, only its hash stored; options are for the named user only", async () => {
    const u = await mkUser(ctx);
    await givePhoto(ctx, u);
    const a = await ctx.call("POST", "/reception/activations", "reception", { userId: u });
    expectStatus(a, 201);
    expect(ms(a.body.expiresAt)).toBe(NOW.getTime() + 10 * MIN);
    expect(Buffer.from(a.body.token, "base64url")).toHaveLength(32);
    const stored = await rows(ctx, sql`select token_hash from attendance_challenges where purpose = 'activation' and user_id = ${u}`);
    expect(stored).toHaveLength(1);
    expect(stored[0].token_hash).not.toContain(a.body.token);
    const other = await mkUser(ctx);
    expectErr(await ctx.call("POST", "/attendance/activations/options", other, { token: a.body.token }), 403, "forbidden");
    expectStatus(await ctx.call("POST", "/attendance/activations/options", u, { token: b64u(crypto.randomBytes(32)) }), 404);
    const o = await ctx.call("POST", "/attendance/activations/options", u, { token: a.body.token });
    expectStatus(o, 200);
    expect(o.body.challenge).toBeTruthy();
    expect(o.body.authenticatorSelection).toMatchObject({ authenticatorAttachment: "platform", userVerification: "required" });
    expect(o.body.attestation ?? "none").toBe("none");
  });

  it("[F5] verify registers the passkey as the active device; the token is single use", async () => {
    const u = await mkUser(ctx);
    await givePhoto(ctx, u);
    const a = must(await ctx.call("POST", "/reception/activations", "reception", { userId: u }), 201, "activation");
    const o = must(await ctx.call("POST", "/attendance/activations/options", u, { token: a.body.token }), 200, "options");
    const auth = new SoftAuthenticator(originOf(ctx));
    const v = await ctx.call("POST", "/attendance/activations/verify", u, { token: a.body.token, response: auth.register(o.body) });
    expectStatus(v, 201);
    expect(v.body.deviceId).toBeTruthy();
    const dev = await ctx.call("GET", "/me/attendance-device", u);
    expectStatus(dev, 200);
    expect(dev.body).toMatchObject({ active: true, deviceId: v.body.deviceId });
    const [row] = await ctx.db.select().from(s.attendanceDevices).where(eq(s.attendanceDevices.id, v.body.deviceId));
    expect(row.passkeyCredentialId).toBe(auth.id);
    expect(row.activatedBy).toBe("reception");
    expect(row.revokedAt).toBeNull();
    expectErr(await ctx.call("POST", "/attendance/activations/options", u, { token: a.body.token }), 409, "activation_used");
    const again = await ctx.call("POST", "/attendance/activations/verify", u, { token: a.body.token, response: new SoftAuthenticator(originOf(ctx)).register(o.body) });
    expectErr(again, 409, "activation_used");
  });

  it("[F5] a response for another challenge or origin is refused (passkey_invalid)", async () => {
    const u = await mkUser(ctx);
    await givePhoto(ctx, u);
    const a = must(await ctx.call("POST", "/reception/activations", "reception", { userId: u }), 201, "activation");
    const o = must(await ctx.call("POST", "/attendance/activations/options", u, { token: a.body.token }), 200, "options");
    const wrongChallenge = new SoftAuthenticator(originOf(ctx)).register({ ...o.body, challenge: b64u(crypto.randomBytes(32)) });
    expectErr(await ctx.call("POST", "/attendance/activations/verify", u, { token: a.body.token, response: wrongChallenge }), 422, "passkey_invalid");
    const wrongOrigin = new SoftAuthenticator("https://evil.example").register(o.body);
    expectErr(await ctx.call("POST", "/attendance/activations/verify", u, { token: a.body.token, response: wrongOrigin }), 422, "passkey_invalid");
    expect((await ctx.call("GET", "/me/attendance-device", u)).body.active).toBe(false);
  });

  it("[F5] an expired activation token is refused", async () => {
    const u = await mkUser(ctx);
    await givePhoto(ctx, u);
    const a = must(await ctx.call("POST", "/reception/activations", "reception", { userId: u }), 201, "activation");
    ctx.setNow(new Date(NOW.getTime() + 11 * MIN));
    try {
      expectErr(await ctx.call("POST", "/attendance/activations/options", u, { token: a.body.token }), 409, "activation_expired");
    } finally { ctx.setNow(NOW); }
  });

  it("[F5] a new activation revokes the old device (replaced); only one is active", async () => {
    const u = await mkUser(ctx);
    const first = await enrol(ctx, u);
    const second = await enrol(ctx, u, { photo: false });
    const devs = await rows(ctx, sql`select id, revoked_at, revoked_reason from attendance_devices where user_id = ${u} order by activated_at, id`);
    expect(devs).toHaveLength(2);
    const old = devs.find((d) => d.id === first.deviceId)!;
    const cur = devs.find((d) => d.id === second.deviceId)!;
    expect(old.revoked_at).not.toBeNull();
    expect(old.revoked_reason).toBe("replaced");
    expect(cur.revoked_at).toBeNull();
    expect((await ctx.call("GET", "/me/attendance-device", u)).body.deviceId).toBe(second.deviceId);
  });

  it("[F5] reception revokes a device; revoking again gives no_device", async () => {
    const u = await mkUser(ctx);
    await enrol(ctx, u);
    const r = await ctx.call("POST", `/reception/users/${u}/attendance-device/revoke`, "reception", { reason: "lost phone" });
    expectStatus(r, 200);
    expect(ms(r.body.revokedAt)).toBe(NOW.getTime());
    expect((await ctx.call("GET", "/me/attendance-device", u)).body.active).toBe(false);
    expectErr(await ctx.call("POST", `/reception/users/${u}/attendance-device/revoke`, "reception", { reason: "again" }), 404, "no_device");
  });

  it("[F5] attendance devices cannot be deleted; one active device per user is enforced by the database", async () => {
    const u = await mkUser(ctx);
    await enrol(ctx, u);
    await expect(ctx.db.execute(sql`delete from attendance_devices where user_id = ${u}`)).rejects.toThrow();
    let err: unknown;
    try { await rawDevice(ctx, u); } catch (e) { err = e; }
    expect(pgCode(err)).toBe("23505");
  });
});

describe("S2 check-in points", () => {
  let ctx: Ctx;
  beforeAll(async () => { ctx = await fsetup(); });

  it("[S2] the manager adds a point; the list never shows the key", async () => {
    const key = crypto.randomBytes(16).toString("hex");
    const r = await ctx.call("POST", "/admin/checkin-points", "manager", { name: "Desk 2", tagUid: "04998877665544", sunKey: key });
    expectStatus(r, 201);
    const list = await ctx.call("GET", "/admin/checkin-points", "manager");
    expectStatus(list, 200);
    const p = (list.body as Record<string, unknown>[]).find((x) => x.tagUid === "04998877665544")!;
    expect(p).toMatchObject({ name: "Desk 2", status: "active", lastSunCounter: 0, keySet: true });
    expect(JSON.stringify(list.body).toLowerCase()).not.toContain(key.toLowerCase());
    const [row] = await ctx.db.select().from(s.checkinPoints).where(eq(s.checkinPoints.tagUid, "04998877665544"));
    expect(Buffer.from(row.sunKeyEnc as Uint8Array).toString("hex")).not.toContain(key);
  });

  it("[S2] a duplicate tag UID is refused; bad keys are refused; reception cannot manage points", async () => {
    expectErr(await ctx.call("POST", "/admin/checkin-points", "manager", { name: "dup", tagUid: "04998877665544", sunKey: "00".repeat(16) }), 409, "duplicate");
    expectStatus(await ctx.call("POST", "/admin/checkin-points", "manager", { name: "bad", tagUid: "04000000000001", sunKey: "abc" }), 422);
    expectStatus(await ctx.call("POST", "/admin/checkin-points", "reception", { name: "r", tagUid: "04000000000002", sunKey: "00".repeat(16) }), 403);
    expectStatus(await ctx.call("GET", "/admin/checkin-points", "reception"), 403);
  });

  it("[S2] a new key resets the counter to 0", async () => {
    const r = must(await ctx.call("POST", "/admin/checkin-points", "manager", { name: "P3", tagUid: "04000000000003", sunKey: "11".repeat(16) }), 201, "point");
    const id = r.body.id ?? (await ctx.db.select().from(s.checkinPoints).where(eq(s.checkinPoints.tagUid, "04000000000003")))[0].id;
    await ctx.db.update(s.checkinPoints).set({ lastSunCounter: 42 }).where(eq(s.checkinPoints.id, id));
    expectStatus(await ctx.call("PATCH", `/admin/checkin-points/${id}`, "manager", { sunKey: "22".repeat(16) }), 200);
    const [row] = await ctx.db.select().from(s.checkinPoints).where(eq(s.checkinPoints.id, id));
    expect(row.lastSunCounter).toBe(0);
    expectErr(await ctx.call("PATCH", `/admin/checkin-points/${crypto.randomUUID()}`, "manager", { name: "x" }), 404, "not_found");
  });
});

// =====================================================================
// F6: NFC tap -> passkey -> check-in
// =====================================================================
describe("F6 NFC tap, passkey and check-in", () => {
  let ctx: Ctx;
  const KEY = crypto.randomBytes(16).toString("hex");
  const UID = "04112233445566"; // digits only, so hex case cannot matter
  let counter = 0;
  let pointId: string;
  let alice: string;
  let auth: SoftAuthenticator;
  let firstChallenge: string;
  let firstResponse: ReturnType<SoftAuthenticator["sign"]>;

  const tap = (c = ++counter) => sunTap(KEY, UID, c);
  const deniedCount = async () => (await rows(ctx, sql`select count(*)::int as n from access_events where result = 'denied'`))[0].n as number;

  beforeAll(async () => {
    ctx = await fsetup();
    ctx.setNow(at(MON, "10:00"));
    const p = must(await ctx.call("POST", "/admin/checkin-points", "manager", { name: "Front desk", tagUid: UID, sunKey: KEY }), 201, "point");
    pointId = p.body.id ?? (await ctx.db.select().from(s.checkinPoints).where(eq(s.checkinPoints.tagUid, UID)))[0].id;
    alice = await mkUser(ctx, { name: "Alice NFC" });
    await buySub(ctx, alice);
    auth = await enrol(ctx, alice);
  });

  it("[F6] a valid tap gives passkey options for the caller's active device, valid 60 s", async () => {
    const r = await ctx.call("POST", "/checkins/nfc/options", alice, tap());
    expectStatus(r, 200);
    expect(r.body.challengeId).toBeTruthy();
    expect(r.body.options.userVerification).toBe("required");
    expect(r.body.options.allowCredentials.map((c: { id: string }) => c.id)).toEqual([auth.id]);
    const [pt] = await ctx.db.select().from(s.checkinPoints).where(eq(s.checkinPoints.id, pointId));
    expect(pt.lastSunCounter).toBe(counter);
    firstChallenge = r.body.challengeId;
    firstResponse = auth.sign(r.body.options);
  });

  it("[F6][Q3] tap-in without a seat booking auto-books a free seat and opens the visit", async () => {
    const r = await ctx.call("POST", "/checkins/nfc", alice, { challengeId: firstChallenge, clientEventId: crypto.randomUUID(), response: firstResponse });
    expectStatus(r, 200);
    expect(r.body).toMatchObject({ result: "granted", direction: "in", autoBookedSeat: true, user: { id: alice, name: "Alice NFC" } });
    expect(r.body.user.photoKey).toBeNull(); // the member never gets photo keys
    expect(r.body.user).not.toHaveProperty("nationalIdLast4");
    expect(r.body.visitId).toBeTruthy();
    expect(r.body.subscriptionId).toBeTruthy();
    const seat = await dbBooking(ctx, r.body.bookingId);
    expect(seat.kind).toBe("seat");
    expect(seat.status).toBe("checked_in");
    expect(seat.userId).toBe(alice);
    const [ev] = await rows(ctx, sql`select method::text as method, checkin_point_id, result::text as result from access_events where id = ${r.body.accessEventId}`);
    expect(ev).toMatchObject({ method: "nfc", checkin_point_id: pointId, result: "granted" });
    const now = await ctx.call("GET", "/reception/now", "reception");
    expect(now.body.people.map((p: { userId: string }) => p.userId)).toContain(alice);
  });

  it("[F6] the same challenge cannot be used twice (challenge_used)", async () => {
    const r = await ctx.call("POST", "/checkins/nfc", alice, { challengeId: firstChallenge, clientEventId: crypto.randomUUID(), response: firstResponse });
    expectErr(r, 409, "challenge_used");
  });

  it("[F6] NFC counter must grow: a replayed tap is refused and the refusal is stored", async () => {
    const t = tap();
    must(await ctx.call("POST", "/checkins/nfc/options", alice, t), 200, "first use");
    const before = await deniedCount();
    const replay = await ctx.call("POST", "/checkins/nfc/options", alice, t);
    expectErr(replay, 409, "tag_replayed");
    expect(await deniedCount()).toBe(before + 1);
    expect(replay.body.error.details?.accessEventId).toBeTruthy();
    const lower = await ctx.call("POST", "/checkins/nfc/options", alice, tap(counter - 1));
    expectErr(lower, 409, "tag_replayed");
  });

  it("[F6] a forged or altered tag is refused (tag_invalid)", async () => {
    const t = tap();
    const badMac = { picc: t.picc, cmac: (t.cmac[0] === "0" ? "1" : "0") + t.cmac.slice(1) };
    expectErr(await ctx.call("POST", "/checkins/nfc/options", alice, badMac), 422, "tag_invalid");
    const otherKey = sunTap(crypto.randomBytes(16).toString("hex"), UID, ++counter);
    expectErr(await ctx.call("POST", "/checkins/nfc/options", alice, otherKey), 422, "tag_invalid");
    expectStatus(await ctx.call("POST", "/checkins/nfc/options", alice, { picc: "zz", cmac: "00" }), 422);
  });

  it("[F6] a duplicate clientEventId is refused (duplicate_event)", async () => {
    const used = (await rows(ctx, sql`select client_event_id from access_events where client_event_id is not null limit 1`))[0]?.client_event_id;
    expect(used, "no stored client_event_id from the earlier check-in").toBeTruthy();
    const o = must(await ctx.call("POST", "/checkins/nfc/options", alice, tap()), 200, "options");
    const r = await ctx.call("POST", "/checkins/nfc", alice, { challengeId: o.body.challengeId, clientEventId: used, response: auth.sign(o.body.options) });
    expectErr(r, 409, "duplicate_event");
  });

  it("[F6][Q7] a second tap while inside is a check-out (checkout_type tap)", async () => {
    ctx.setNow(new Date(ctx.now().getTime() + 2 * MIN)); // R8: a tap within min_visit_seconds is a double scan (too_soon)
    const o =must(await ctx.call("POST", "/checkins/nfc/options", alice, tap()), 200, "options");
    const r = await ctx.call("POST", "/checkins/nfc", alice, { challengeId: o.body.challengeId, clientEventId: crypto.randomUUID(), response: auth.sign(o.body.options) });
    expectStatus(r, 200);
    expect(r.body).toMatchObject({ result: "granted", direction: "out" });
    const [v] = await ctx.db.select().from(s.visits).where(eq(s.visits.id, r.body.visitId));
    expect(v.checkoutType).toBe("tap");
    expect(ms(v.checkoutAt)).toBe(ctx.now().getTime());
  });

  it("[F6] an expired challenge is refused (challenge_expired)", async () => {
    const o = must(await ctx.call("POST", "/checkins/nfc/options", alice, tap()), 200, "options");
    const t0 = ctx.now();
    ctx.setNow(new Date(t0.getTime() + 61_000));
    try {
      const r = await ctx.call("POST", "/checkins/nfc", alice, { challengeId: o.body.challengeId, clientEventId: crypto.randomUUID(), response: auth.sign(o.body.options) });
      expectErr(r, 409, "challenge_expired");
    } finally { ctx.setNow(new Date(t0.getTime() + 62_000)); }
  });

  it("[F6] the passkey sign count must grow", async () => {
    const o = must(await ctx.call("POST", "/checkins/nfc/options", alice, tap()), 200, "options");
    const r = await ctx.call("POST", "/checkins/nfc", alice, { challengeId: o.body.challengeId, clientEventId: crypto.randomUUID(), response: auth.sign(o.body.options, { counter: 1 }) }); // below the stored count (signs refused before verification never reach the server)
    expectErr(r, 422, "passkey_invalid");
  });

  it("[F6] a passkey on another device (another key claiming the credential) is refused", async () => {
    const o = must(await ctx.call("POST", "/checkins/nfc/options", alice, tap()), 200, "options");
    const thief = new SoftAuthenticator(originOf(ctx));
    const r = await ctx.call("POST", "/checkins/nfc", alice, {
      challengeId: o.body.challengeId, clientEventId: crypto.randomUUID(), response: thief.sign(o.body.options, { credentialId: auth.id, counter: 999 }),
    });
    expectErr(r, 422, "passkey_invalid");
    expect((await ctx.db.select().from(s.visits).where(eq(s.visits.userId, alice))).filter((v) => !v.checkoutAt)).toHaveLength(0);
  });

  it("[F6] someone signed in to the account on another phone has no device: no_device", async () => {
    const bob = await mkUser(ctx);
    const r = await ctx.call("POST", "/checkins/nfc/options", bob, tap());
    expectErr(r, 422, "no_device");
  });

  it("[F6][F13] after a new activation the old device is refused (device_revoked) and a strike is recorded automatically", async () => {
    const newAuth = await enrol(ctx, alice, { photo: false });
    const o = must(await ctx.call("POST", "/checkins/nfc/options", alice, tap()), 200, "options");
    expect(o.body.options.allowCredentials.map((c: { id: string }) => c.id)).toEqual([newAuth.id]);
    const r = await ctx.call("POST", "/checkins/nfc", alice, { challengeId: o.body.challengeId, clientEventId: crypto.randomUUID(), response: auth.sign(o.body.options) });
    expectErr(r, 403, "device_revoked");
    const strikes = await ctx.db.select().from(s.sharingStrikes).where(eq(s.sharingStrikes.userId, alice));
    expect(strikes.some((x) => x.createdBy === null && x.confirmedAt === null)).toBe(true);
    // the new phone works
    const o2 = must(await ctx.call("POST", "/checkins/nfc/options", alice, tap()), 200, "options");
    const ok = await ctx.call("POST", "/checkins/nfc", alice, { challengeId: o2.body.challengeId, clientEventId: crypto.randomUUID(), response: newAuth.sign(o2.body.options) });
    expectStatus(ok, 200);
    auth = newAuth;
  });

  it("[F6] the database keeps one open visit per person", async () => {
    const u = await mkUser(ctx);
    await ctx.db.insert(s.visits).values({ userId: u, checkinAt: at(MON, "09:30") });
    let err: unknown;
    try { await ctx.db.insert(s.visits).values({ userId: u, checkinAt: at(MON, "09:40") }); } catch (e) { err = e; }
    expect(pgCode(err)).toBe("23505");
  });

  it("[F6] the access event method column exists and manual/offline events need a staff member (check)", async () => {
    let err: unknown;
    try {
      await ctx.db.execute(sql`insert into access_events (user_id, direction, result, occurred_at, method)
        values (${alice}, 'in', 'granted', now(), 'offline_sync')`);
    } catch (e) { err = e; }
    expect(pgCode(err)).toBe("23514");
  });
});

// =====================================================================
// F7: rotating one-time QR
// =====================================================================
describe("F7 rotating QR", () => {
  let ctx: Ctx;
  let u: string;
  let auth: SoftAuthenticator;
  beforeAll(async () => {
    ctx = await fsetup();
    ctx.setNow(at(MON, "10:00"));
    await setSettings(ctx, { passUnlockMin: 7 });
    u = await mkUser(ctx);
    await buySub(ctx, u);
    auth = await enrol(ctx, u);
  });

  it("[F7] no device: options refused with no_device", async () => {
    const other = await mkUser(ctx);
    expectErr(await ctx.call("POST", "/me/pass/options", other), 422, "no_device");
    expectErr(await ctx.call("GET", "/me/pass/qr", other), 422, "no_device");
  });

  it("[F7] the QR is locked until a passkey unlock, which lasts pass_unlock_min", async () => {
    expectErr(await ctx.call("GET", "/me/pass/qr", u), 409, "pass_locked");
    const o = must(await ctx.call("POST", "/me/pass/options", u), 200, "options");
    const bad = await ctx.call("POST", "/me/pass/unlock", u, { challengeId: o.body.challengeId, response: new SoftAuthenticator(originOf(ctx)).sign(o.body.options, { credentialId: auth.id }) });
    expectErr(bad, 422, "passkey_invalid");
    const o2 = must(await ctx.call("POST", "/me/pass/options", u), 200, "options");
    const r = await ctx.call("POST", "/me/pass/unlock", u, { challengeId: o2.body.challengeId, response: auth.sign(o2.body.options) });
    expectStatus(r, 200);
    expect(ms(r.body.unlockedUntil)).toBe(ctx.now().getTime() + 7 * MIN);
    expectErr(await ctx.call("POST", "/me/pass/unlock", u, { challengeId: o2.body.challengeId, response: auth.sign(o2.body.options) }), 409, "challenge_used");
    const q = await ctx.call("GET", "/me/pass/qr", u);
    expectStatus(q, 200);
    expect(q.body.step).toBe(Math.floor(ctx.now().getTime() / 30_000));
    expect(Buffer.from(q.body.token, "base64url")).toHaveLength(16 + 8 + 16);
  });

  it("[F7] reception scans the QR once; the same step again is refused (qr_used) and stored as denied", async () => {
    const q = await passQr(ctx, u, auth);
    const r = await ctx.call("POST", "/checkins/qr", "reception", { token: q.token, clientEventId: crypto.randomUUID() });
    expectStatus(r, 200);
    expect(r.body).toMatchObject({ result: "granted", direction: "in", user: { id: u } });
    const [ev] = await rows(ctx, sql`select method::text as method, qr_step from access_events where id = ${r.body.accessEventId}`);
    expect(ev.method).toBe("qr");
    expect(Number(ev.qr_step)).toBe(q.step);
    const again = await ctx.call("POST", "/checkins/qr", "reception", { token: q.token, clientEventId: crypto.randomUUID() });
    expectErr(again, 409, "qr_used");
    const denied = await rows(ctx, sql`select qr_step, result::text as result from access_events where id = ${again.body.error.details?.accessEventId ?? null}`);
    expect(denied).toHaveLength(1);
    expect(denied[0]).toMatchObject({ result: "denied", qr_step: null });
  });

  it("[F7] the step before the current one is still accepted; two steps old is qr_expired", async () => {
    ctx.setNow(new Date(ctx.now().getTime() + 30_000));
    const q = await passQr(ctx, u, auth);
    ctx.setNow(new Date(ctx.now().getTime() + 30_000));
    const ok = await ctx.call("POST", "/checkins/qr", "reception", { token: q.token, clientEventId: crypto.randomUUID() });
    expectStatus(ok, 200);
    expect(ok.body.direction).toBe("out"); // was inside from the previous test
    ctx.setNow(new Date(ctx.now().getTime() + 30_000));
    const q2 = await passQr(ctx, u, auth);
    ctx.setNow(new Date(ctx.now().getTime() + 61_000));
    expectErr(await ctx.call("POST", "/checkins/qr", "reception", { token: q2.token, clientEventId: crypto.randomUUID() }), 409, "qr_expired");
  });

  it("[F7] a tampered token is refused (qr_invalid); only staff can scan", async () => {
    ctx.setNow(new Date(ctx.now().getTime() + 30_000));
    const q = await passQr(ctx, u, auth);
    const raw = Buffer.from(q.token, "base64url");
    raw[raw.length - 1] ^= 0xff;
    expectErr(await ctx.call("POST", "/checkins/qr", "reception", { token: raw.toString("base64url"), clientEventId: crypto.randomUUID() }), 422, "qr_invalid");
    expectStatus(await ctx.call("POST", "/checkins/qr", u, { token: q.token, clientEventId: crypto.randomUUID() }), 403);
  });

  it("[F7] after the unlock window the QR locks again", async () => {
    ctx.setNow(new Date(ctx.now().getTime() + 8 * MIN));
    expectErr(await ctx.call("GET", "/me/pass/qr", u), 409, "pass_locked");
  });

  it("[F7] a QR from a revoked device is refused (device_revoked)", async () => {
    const q = await passQr(ctx, u, auth);
    must(await ctx.call("POST", `/reception/users/${u}/attendance-device/revoke`, "reception", { reason: "lost" }), 200, "revoke");
    expectErr(await ctx.call("POST", "/checkins/qr", "reception", { token: q.token, clientEventId: crypto.randomUUID() }), 403, "device_revoked");
  });
});

describe("F7 QR and NFC challenges stay apart, and refusals cannot flood the log", () => {
  let ctx: Ctx;
  let u: string;
  let auth: SoftAuthenticator;
  const events = async () => Number((await rows(ctx, sql`select count(*)::int as c from access_events`))[0].c);
  const nfcAnswer = (challengeId: string, o: Res) =>
    ctx.call("POST", "/checkins/nfc", u, { challengeId, clientEventId: crypto.randomUUID(), response: auth.sign(o.body.options) });

  beforeAll(async () => {
    ctx = await fsetup();
    ctx.setNow(at(MON, "10:00"));
    u = await mkUser(ctx);
    await buySub(ctx, u);
    auth = await enrol(ctx, u);
  });

  it("[F7] a pass-unlock challenge is not accepted as an NFC check-in", async () => {
    const o = must(await ctx.call("POST", "/me/pass/options", u), 200, "pass options");
    expectErr(await nfcAnswer(o.body.challengeId, o), 404, "not_found");
    expect(await rows(ctx, sql`select 1 from visits where user_id = ${u}`)).toHaveLength(0);
  });

  it("[F7] an NFC challenge is not accepted as a pass unlock", async () => {
    const [ch] = await ctx.db.insert(s.attendanceChallenges).values({
      purpose: "checkin_nfc", userId: u, challenge: "x", expiresAt: new Date(ctx.now().getTime() + 60_000),
    }).returning({ id: s.attendanceChallenges.id });
    const o = must(await ctx.call("POST", "/me/pass/options", u), 200, "pass options");
    expectErr(await ctx.call("POST", "/me/pass/unlock", u, { challengeId: ch.id, response: auth.sign(o.body.options) }), 404, "not_found");
  });

  it("[F7] an NFC challenge that names no check-in point is refused", async () => {
    const o = must(await ctx.call("POST", "/me/pass/options", u), 200, "pass options");
    const [ch] = await ctx.db.insert(s.attendanceChallenges).values({
      purpose: "checkin_nfc", userId: u, challenge: o.body.options.challenge, expiresAt: new Date(ctx.now().getTime() + 60_000),
    }).returning({ id: s.attendanceChallenges.id });
    expectErr(await nfcAnswer(ch.id, o), 404, "not_found");
    expect(await rows(ctx, sql`select 1 from visits where user_id = ${u}`)).toHaveLength(0);
  });

  it("[F7] a token that names no phone is refused without a record, and a scanner flood is answered with 429", async () => {
    ctx.setNow(new Date("2031-03-03T03:17:00Z"));
    const scan = () => ctx.call("POST", "/checkins/qr", "reception", { token: "x".repeat(20), clientEventId: crypto.randomUUID() });
    const before = await events();
    for (let i = 0; i < 60; i++) expectErr(await scan(), 422, "qr_invalid");
    expect(await events()).toBe(before); // qr_invalid names nobody, so it writes nothing
    expectErr(await scan(), 429, "rate_limited");
    expect(await events()).toBe(before);
    ctx.setNow(new Date(ctx.now().getTime() + 61_000)); // the window has passed
    expectErr(await scan(), 422, "qr_invalid");
  });

  it("[F7] a signed-out or non-reception caller cannot scan", async () => {
    expectStatus(await ctx.call("POST", "/checkins/qr", undefined, { token: "x", clientEventId: crypto.randomUUID() }), 401);
    expectStatus(await ctx.call("POST", "/checkins/qr", u, { token: "x", clientEventId: crypto.randomUUID() }), 403);
    expectStatus(await ctx.call("POST", "/checkins/qr", "manager", { token: "x", clientEventId: crypto.randomUUID() }), 403);
  });
});

// =====================================================================
// F6/F8 admission rule (shared by NFC, QR, guest pass and manual)
// =====================================================================
describe("F6 admission rule", () => {
  let ctx: Ctx;
  beforeAll(async () => {
    ctx = await fsetup();
    ctx.setNow(at(MON, "09:50"));
    await setSettings(ctx, { checkinEarlyMin: 0 });
  });

  it("[F6] no booking and no subscription is denied (no_booking) and the denial is stored", async () => {
    const u = await mkUser(ctx);
    const a = await enrol(ctx, u);
    const r = await qrCheckin(ctx, u, a);
    expectErr(r, 422, "no_booking");
    const id = r.body.error.details?.accessEventId;
    expect(id).toBeTruthy();
    const [ev] = await rows(ctx, sql`select result::text as result, deny_reason from access_events where id = ${id}`);
    expect(ev).toMatchObject({ result: "denied", deny_reason: "no_booking" });
  });

  it("[F6] a room booker may check in checkin_early_min before the start, not earlier", async () => {
    ctx.setNow(at(MON, "09:50"));
    const u = await mkUser(ctx);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = await bookRoom(ctx, u, room, MON, "10:00", "11:00", "cash");
    await payCash(ctx, { bookingId: b.id }, 40);
    const a = await enrol(ctx, u);
    expectErr(await qrCheckin(ctx, u, a), 422, "no_booking");
    await setSettings(ctx, { checkinEarlyMin: 15 });
    const r = await qrCheckin(ctx, u, a);
    expectStatus(r, 200);
    expect(r.body).toMatchObject({ direction: "in", bookingId: b.id, autoBookedSeat: false });
    expect((await dbBooking(ctx, b.id)).status).toBe("checked_in");
    await setSettings(ctx, { checkinEarlyMin: 0 });
  });

  it("[F6] a desk subscription admits without booking a seat", async () => {
    ctx.setNow(at(MON, "10:00"));
    const u = await mkUser(ctx);
    const desk = await mkDesk(ctx);
    const sub = await buySub(ctx, u, { includesDesk: true }, { deskSpaceId: desk });
    const a = await enrol(ctx, u);
    const r = await qrCheckin(ctx, u, a);
    expectStatus(r, 200);
    expect(r.body).toMatchObject({ direction: "in", subscriptionId: sub, bookingId: null, autoBookedSeat: false });
  });

  it("[F6] an existing seat booking is used, not a second one", async () => {
    ctx.setNow(at(MON, "10:00"));
    const u = await mkUser(ctx);
    const sub = await buySub(ctx, u);
    const seat = await bookSeat(ctx, u, sub, MON);
    const a = await enrol(ctx, u);
    const r = await qrCheckin(ctx, u, a);
    expectStatus(r, 200);
    expect(r.body).toMatchObject({ bookingId: seat.id, autoBookedSeat: false });
  });

  it("[F6] an unpaid subscription is denied (subscription_unpaid)", async () => {
    ctx.setNow(at(MON, "10:00"));
    const u = await mkUser(ctx);
    await buySub(ctx, u, {}, { pay: false });
    const a = await enrol(ctx, u);
    expectErr(await qrCheckin(ctx, u, a), 422, "subscription_unpaid");
  });

  it("[F6] an unverified member is denied (not_verified)", async () => {
    ctx.setNow(at(MON, "10:00"));
    const u = await mkUser(ctx, { phoneNumberVerified: false });
    await ctx.db.insert(s.subscriptions).values({
      userId: u, planId: ctx.t.plans.advanced.id, startsAt: at(MON, "00:00"), endsAt: at("2027-02-03", "00:00"),
      status: "active", pricePaid: 100, printPagesQuota: 0, roomMinutesQuota: 0,
    });
    const a = await enrol(ctx, u);
    expectErr(await qrCheckin(ctx, u, a), 403, "not_verified");
  });

  it("[F6] a suspended member is denied (suspended)", async () => {
    ctx.setNow(at(MON, "10:00"));
    const u = await mkUser(ctx);
    await buySub(ctx, u);
    const a = await enrol(ctx, u);
    await ctx.db.update(s.user).set({ status: "suspended", suspendedUntil: new Date(ctx.now().getTime() + 86_400_000) }).where(eq(s.user.id, u));
    expectErr(await qrCheckin(ctx, u, a), 403, "suspended");
  });
});

describe("F6 [Q3] full space", () => {
  it("[F6][Q3] tap-in with no booking when every seat is taken is denied (no_free_seat)", async () => {
    const ctx = await fsetup();
    ctx.setNow(at(MON, "10:00"));
    const seats = await ctx.db.select().from(s.spaces).where(eq(s.spaces.kind, "seat"));
    for (let i = seats.filter((x) => x.status === "active").length; i > 0; i--) {
      const other = await mkUser(ctx);
      const sub = await buySub(ctx, other);
      await bookSeat(ctx, other, sub, MON);
    }
    const u = await mkUser(ctx);
    await buySub(ctx, u);
    const a = await enrol(ctx, u);
    const r = await qrCheckin(ctx, u, a);
    expectErr(r, 409, "no_free_seat");
    expect(await ctx.db.select().from(s.visits).where(eq(s.visits.userId, u))).toHaveLength(0);
  });
});

// =====================================================================
// F10 offline sync + manual check-in, F8 visits review
// =====================================================================
describe("F10 offline sync, manual check-in and F8 review", () => {
  let ctx: Ctx;
  let withSub: string;
  let withSub2: string;
  let noSub: string;
  let ghost: string;
  const ids = { in1: crypto.randomUUID(), out1: crypto.randomUUID(), noEnt: crypto.randomUUID(), dbl1: crypto.randomUUID(), dbl2: crypto.randomUUID(),
    orphanOut: crypto.randomUUID(), future: crypto.randomUUID(), old: crypto.randomUUID(), unknown: crypto.randomUUID() };
  let results: Record<string, { clientEventId: string; status: string; accessEventId?: string; visitId?: string; reason?: string }>;

  beforeAll(async () => {
    ctx = await fsetup();
    ctx.setNow(at(MON, "10:00"));
    withSub = await mkUser(ctx);
    await buySub(ctx, withSub);
    withSub2 = await mkUser(ctx);
    await buySub(ctx, withSub2);
    noSub = await mkUser(ctx);
    ghost = await mkUser(ctx);
    // the harness has 2 seats; this block auto-books more than that (seat count is manager-owned)
    for (let i = 0; i < 6; i++) must(await ctx.call("POST", "/admin/spaces", "manager", { kind: "seat", name: `FS${uniq()}` }), 201, "seat");
  });

  it("[F10] a batch is processed per event in occurredAt order with the contract statuses", async () => {
    const r = await ctx.call("POST", "/checkins/sync", "reception", { events: [
      { clientEventId: ids.out1, userId: withSub, direction: "out", occurredAt: iso(MON, "09:58") }, // sent first, happens second
      { clientEventId: ids.in1, userId: withSub, direction: "in", occurredAt: iso(MON, "09:55") },
      { clientEventId: ids.noEnt, userId: noSub, direction: "in", occurredAt: iso(MON, "09:50") },
      { clientEventId: ids.dbl1, userId: withSub2, direction: "in", occurredAt: iso(MON, "09:40") },
      { clientEventId: ids.dbl2, userId: withSub2, direction: "in", occurredAt: iso(MON, "09:45") },
      { clientEventId: ids.orphanOut, userId: ghost, direction: "out", occurredAt: iso(MON, "09:30") },
      { clientEventId: ids.future, userId: withSub, direction: "in", occurredAt: iso(MON, "10:06") },
      { clientEventId: ids.old, userId: withSub, direction: "in", occurredAt: iso(SUN, "18:00") },
      { clientEventId: ids.unknown, userId: "nobody-here", direction: "in", occurredAt: iso(MON, "09:35") },
    ] });
    expectStatus(r, 200);
    results = Object.fromEntries((r.body.results as { clientEventId: string }[]).map((x) => [x.clientEventId, x])) as typeof results;
    expect(results[ids.in1]).toMatchObject({ status: "accepted" });
    expect(results[ids.out1]).toMatchObject({ status: "accepted" });
    expect(results[ids.noEnt]).toMatchObject({ status: "needs_review" });
    expect(results[ids.dbl1]).toMatchObject({ status: "accepted" });
    expect(results[ids.dbl2]).toMatchObject({ status: "needs_review" });
    expect(results[ids.orphanOut]).toMatchObject({ status: "needs_review" });
    expect(results[ids.future]).toMatchObject({ status: "rejected", reason: "bad_time" });
    expect(results[ids.old]).toMatchObject({ status: "rejected", reason: "bad_time" });
    expect(results[ids.unknown]).toMatchObject({ status: "rejected", reason: "unknown_user" });
  });

  it("[F10] accepted events are stored as offline_sync by the staff member; the out closes the visit as staff at occurredAt", async () => {
    const [ev] = await rows(ctx, sql`select method::text as method, staff_id, manual_reason, result::text as result from access_events where client_event_id = ${ids.in1}`);
    expect(ev).toMatchObject({ method: "offline_sync", staff_id: "reception", manual_reason: "offline", result: "granted" });
    const [v] = await ctx.db.select().from(s.visits).where(eq(s.visits.id, results[ids.in1].visitId!));
    expect(ms(v.checkinAt)).toBe(ms(at(MON, "09:55")));
    expect(ms(v.checkoutAt)).toBe(ms(at(MON, "09:58")));
    expect(v.checkoutType).toBe("staff");
    expect(v.needsReview).toBe(false);
  });

  it("[F10] a refused admission still opens the visit, flagged with the denial code; the event is granted", async () => {
    const [v] = await rows(ctx, sql`select needs_review, review_reason, checkout_at from visits where id = ${results[ids.noEnt].visitId}`);
    expect(v).toMatchObject({ needs_review: true, review_reason: "no_booking", checkout_at: null });
    const [ev] = await rows(ctx, sql`select result::text as result from access_events where client_event_id = ${ids.noEnt}`);
    expect(ev.result).toBe("granted");
  });

  it("[F10] an in while already inside flags the open visit double_checkin", async () => {
    const [v] = await rows(ctx, sql`select needs_review, review_reason from visits where user_id = ${withSub2} and checkout_at is null`);
    expect(v).toMatchObject({ needs_review: true, review_reason: "double_checkin" });
    const [ev] = await rows(ctx, sql`select count(*)::int as n from access_events where client_event_id = ${ids.dbl2}`);
    expect(ev.n).toBe(1);
  });

  it("[F10] rejected events store nothing", async () => {
    const r = await rows(ctx, sql`select count(*)::int as n from access_events where client_event_id in (${ids.future}, ${ids.old}, ${ids.unknown})`);
    expect(r[0].n).toBe(0);
  });

  it("[F10] resending an event is idempotent by client_event_id (duplicate, same ids)", async () => {
    const r = await ctx.call("POST", "/checkins/sync", "reception", { events: [
      { clientEventId: ids.in1, userId: withSub, direction: "in", occurredAt: iso(MON, "09:55") },
    ] });
    expectStatus(r, 200);
    expect(r.body.results[0]).toMatchObject({ status: "duplicate", accessEventId: results[ids.in1].accessEventId, visitId: results[ids.in1].visitId });
    const n = await rows(ctx, sql`select count(*)::int as n from access_events where client_event_id = ${ids.in1}`);
    expect(n[0].n).toBe(1);
    expect((await ctx.db.select().from(s.visits).where(eq(s.visits.userId, withSub)))).toHaveLength(1);
  });

  it("[F10] offline_max_age_min limits how old an event may be", async () => {
    await setSettings(ctx, { offlineMaxAgeMin: 60 });
    const u = await mkUser(ctx);
    await buySub(ctx, u);
    const tooOld = crypto.randomUUID();
    const fine = crypto.randomUUID();
    const r = await ctx.call("POST", "/checkins/sync", "reception", { events: [
      { clientEventId: tooOld, userId: u, direction: "in", occurredAt: iso(MON, "08:30") },
      { clientEventId: fine, userId: u, direction: "in", occurredAt: iso(MON, "09:30") },
    ] });
    expectStatus(r, 200);
    const by = Object.fromEntries(r.body.results.map((x: { clientEventId: string }) => [x.clientEventId, x]));
    expect(by[tooOld]).toMatchObject({ status: "rejected", reason: "bad_time" });
    expect(by[fine].status).toBe("accepted");
    await setSettings(ctx, { offlineMaxAgeMin: null });
  });

  it("[F10] the batch shape is checked (1 to 200 events); subscribers cannot sync", async () => {
    expectStatus(await ctx.call("POST", "/checkins/sync", "reception", { events: [] }), 422);
    const many = Array.from({ length: 201 }, () => ({ clientEventId: crypto.randomUUID(), userId: withSub, direction: "in", occurredAt: iso(MON, "09:00") }));
    expectStatus(await ctx.call("POST", "/checkins/sync", "reception", { events: many }), 422);
    expectStatus(await ctx.call("POST", "/checkins/sync", withSub, { events: [{ clientEventId: crypto.randomUUID(), userId: withSub, direction: "in", occurredAt: iso(MON, "09:00") }] }), 403);
  });

  it("[F10] manual check-in by reception is stored as manual with the reason and audited (manual_checkin)", async () => {
    const u = await mkUser(ctx);
    await buySub(ctx, u);
    const id = crypto.randomUUID();
    const r = await ctx.call("POST", "/reception/checkins", "reception", { clientEventId: id, userId: u, direction: "in", reason: "phone battery dead" });
    expectStatus(r, 200);
    expect(r.body).toMatchObject({ clientEventId: id, status: "accepted" });
    const [ev] = await rows(ctx, sql`select method::text as method, staff_id, manual_reason from access_events where client_event_id = ${id}`);
    expect(ev).toMatchObject({ method: "manual", staff_id: "reception", manual_reason: "phone battery dead" });
    const audit = await rows(ctx, sql`select actor_id from audit_log where action = 'manual_checkin'`);
    expect(audit.some((a) => a.actor_id === "reception")).toBe(true);
    const again = await ctx.call("POST", "/reception/checkins", "reception", { clientEventId: id, userId: u, direction: "in", reason: "phone battery dead" });
    expect(again.body.status).toBe("duplicate");
  });

  it("[F8] the manager lists the day's visits and filters those needing review", async () => {
    const all = await ctx.call("GET", `/admin/visits?date=${MON}`, "manager");
    expectStatus(all, 200);
    expect((all.body as { visitId: string }[]).map((v) => v.visitId)).toEqual(expect.arrayContaining([results[ids.in1].visitId, results[ids.noEnt].visitId]));
    const flagged = await ctx.call("GET", `/admin/visits?date=${MON}&needsReview=true`, "manager");
    expectStatus(flagged, 200);
    expect((flagged.body as { needsReview: boolean }[]).every((v) => v.needsReview)).toBe(true);
    const mine = (flagged.body as { visitId: string; reviewReason: string; user: { id: string } }[]).find((v) => v.visitId === results[ids.noEnt].visitId);
    expect(mine).toMatchObject({ reviewReason: "no_booking", user: { id: noSub } });
    expectStatus(await ctx.call("GET", `/admin/visits?date=${MON}`, "reception"), 403);
    expectStatus(await ctx.call("GET", `/admin/visits?date=not-a-date`, "manager"), 422);
  });

  it("[F8] the manager reviews a flagged visit once; unflagged or already reviewed visits are wrong_state", async () => {
    const id = results[ids.noEnt].visitId!;
    const r = await ctx.call("POST", `/admin/visits/${id}/review`, "manager", { note: "walked in with a friend's pass, ok" });
    expectStatus(r, 200);
    expect(r.body.visitId).toBe(id);
    expect(r.body.reviewedAt).toBeTruthy();
    expectErr(await ctx.call("POST", `/admin/visits/${id}/review`, "manager", { note: "again" }), 409, "wrong_state");
    expectErr(await ctx.call("POST", `/admin/visits/${results[ids.in1].visitId}/review`, "manager", { note: "x" }), 409, "wrong_state");
    expectErr(await ctx.call("POST", `/admin/visits/${crypto.randomUUID()}/review`, "manager", { note: "x" }), 404, "not_found");
  });
});

// =====================================================================
// F13: sharing strikes
// =====================================================================
describe("F13 sharing strikes", () => {
  let ctx: Ctx;
  beforeAll(async () => {
    ctx = await fsetup();
    await setSettings(ctx, { suspensionDays: 7, strikeExpiryDays: null });
  });

  async function grantedEvent(user: string) {
    const [ev] = await ctx.db.insert(s.accessEvents).values({
      userId: user, method: "manual", direction: "in", result: "granted", occurredAt: NOW, staffId: "reception", manualReason: "test",
    }).returning();
    return ev.id;
  }
  async function strikeAndConfirm(user: string) {
    const st = must(await ctx.call("POST", `/admin/users/${user}/strikes`, "manager", { note: "seen sharing" }), 201, "strike");
    return ctx.call("POST", `/admin/strikes/${st.body.id}/confirm`, "manager");
  }
  async function pastStrikes(user: string, levels: ("warning" | "suspension")[], daysAgo = 1) {
    for (const level of levels) {
      await ctx.db.insert(s.sharingStrikes).values({
        userId: user, level, createdBy: "manager", confirmedBy: "manager", confirmedAt: new Date(NOW.getTime() - daysAgo * 86_400_000),
      });
    }
  }

  it("[F13] reception reports sharing on an access event (unconfirmed); a second report is a duplicate", async () => {
    const u = await mkUser(ctx);
    const ev = await grantedEvent(u);
    const r = await ctx.call("POST", `/reception/access-events/${ev}/report-sharing`, "reception", { note: "two people, one pass" });
    expectStatus(r, 201);
    expect(r.body).toMatchObject({ userId: u, accessEventId: ev, createdBy: "reception", confirmedAt: null, dismissedAt: null });
    expectErr(await ctx.call("POST", `/reception/access-events/${ev}/report-sharing`, "reception", { note: "again" }), 409, "duplicate");
    expectErr(await ctx.call("POST", `/reception/access-events/${crypto.randomUUID()}/report-sharing`, "reception", { note: "x" }), 404, "not_found");
    const list = await ctx.call("GET", `/admin/strikes?status=pending&userId=${u}`, "manager");
    expectStatus(list, 200);
    expect(list.body).toHaveLength(1);
  });

  it("[F13] an unconfirmed strike has no effect; the first confirmed one is a warning", async () => {
    const u = await mkUser(ctx);
    const st = must(await ctx.call("POST", `/admin/users/${u}/strikes`, "manager", { note: "n" }), 201, "strike");
    expect((await dbUser(ctx, u)).status).toBe("active");
    const r = await ctx.call("POST", `/admin/strikes/${st.body.id}/confirm`, "manager");
    expectStatus(r, 200);
    expect(r.body.strike).toMatchObject({ level: "warning", confirmedBy: "manager" });
    expect((await dbUser(ctx, u)).status).toBe("active");
    expectErr(await ctx.call("POST", `/admin/strikes/${st.body.id}/confirm`, "manager"), 409, "wrong_state");
    expectStatus(await ctx.call("POST", `/admin/strikes/${st.body.id}/confirm`, "reception"), 403);
  });

  it("[F13] a dismissed strike cannot be confirmed", async () => {
    const u = await mkUser(ctx);
    const st = must(await ctx.call("POST", `/admin/users/${u}/strikes`, "manager", { note: "n" }), 201, "strike");
    const d = await ctx.call("POST", `/admin/strikes/${st.body.id}/dismiss`, "manager", { note: "was a twin" });
    expectStatus(d, 200);
    expect(d.body).toMatchObject({ dismissedBy: "manager" });
    expectErr(await ctx.call("POST", `/admin/strikes/${st.body.id}/confirm`, "manager"), 409, "wrong_state");
    expectErr(await ctx.call("POST", `/admin/strikes/${st.body.id}/dismiss`, "manager", { note: "x" }), 409, "wrong_state");
    const list = await ctx.call("GET", `/admin/strikes?status=dismissed&userId=${u}`, "manager");
    expect(list.body).toHaveLength(1);
  });

  it("[F13][Q14][Q19] suspension cancels bookings in the window (refund tier as credit), closes the open visit, leaves later bookings", async () => {
    const u = await mkUser(ctx);
    await pastStrikes(u, ["warning"]);
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const early = await bookRoom(ctx, u, room, THU, "10:00", "11:00", "cash"); // 74 h ahead: 100 %
    await payCash(ctx, { bookingId: early.id }, 40);
    const soon = await bookRoom(ctx, u, room, MON, "10:00", "11:00", "cash"); // 2 h ahead: 0 %
    await payCash(ctx, { bookingId: soon.id }, 40);
    const sub = await buySub(ctx, u, { roomMinutesQuota: 300 });
    const inc = await bookRoom(ctx, u, room, WED, "10:00", "11:00", "included", { subscriptionId: sub });
    const later = await bookRoom(ctx, u, room, TUE2, "10:00", "11:00", "cash"); // after the 7-day window
    const [visit] = await ctx.db.insert(s.visits).values({ userId: u, checkinAt: new Date(NOW.getTime() - 10 * MIN) }).returning();

    const r = await strikeAndConfirm(u);
    expectStatus(r, 200);
    expect(r.body.strike.level).toBe("suspension");
    expect(ms(r.body.suspendedUntil)).toBe(NOW.getTime() + 7 * 86_400_000);
    const cancelled = r.body.cancelledBookings;
    expect(Array.isArray(cancelled) ? cancelled.length : cancelled).toBe(3);
    const user = await dbUser(ctx, u);
    expect(user.status).toBe("suspended");
    expect(ms(user.suspendedUntil)).toBe(NOW.getTime() + 7 * 86_400_000);
    for (const id of [early.id, soon.id, inc.id]) {
      const b = await dbBooking(ctx, id);
      expect(b.status).toBe("cancelled");
      expect(b.cancelReason).toBe("suspended: account sharing");
      expect(b.changedBy).toBe("manager");
    }
    expect((await dbBooking(ctx, later.id)).status).toBe("pending_payment");
    const usage = await ctx.db.select().from(s.usageEntries).where(eq(s.usageEntries.bookingId, inc.id));
    expect(usage.every((x) => x.reversedAt !== null)).toBe(true);
    const ledger = await creditRows(ctx, u);
    expect(ledger).toEqual([expect.objectContaining({ amount: 40, reason: "refund", booking_id: early.id })]);
    const [v] = await ctx.db.select().from(s.visits).where(eq(s.visits.id, visit.id));
    expect(v.checkoutType).toBe("staff");
    // suspended: cannot book
    expectErr(await ctx.call("POST", "/bookings", u, {
      kind: "room", spaceId: room, startsAt: iso(TUE, "15:00"), endsAt: iso(TUE, "16:00"), attendees: 2, paymentMethod: "cash",
    }), 403, "suspended");

    // when it ends the worker clears it, and the cancelled bookings stay cancelled
    await runJob(ctx, "clear-suspensions", new Date(NOW.getTime() + 7 * 86_400_000));
    expect((await dbUser(ctx, u)).status).toBe("active");
    for (const id of [early.id, soon.id, inc.id]) expect((await dbBooking(ctx, id)).status).toBe("cancelled");
  });

  it("[F13][Q14] termination cancels subscriptions with no refund, revokes the device, keeps the account active", async () => {
    const u = await mkUser(ctx);
    await pastStrikes(u, ["warning", "suspension"]);
    const sub = await buySub(ctx, u, { price: 300 });
    const seat = await bookSeat(ctx, u, sub, TUE);
    await rawDevice(ctx, u);
    const r = await strikeAndConfirm(u);
    expectStatus(r, 200);
    expect(r.body.strike.level).toBe("termination");
    const cs = r.body.cancelledSubscriptions;
    expect(Array.isArray(cs) ? cs.length : cs).toBe(1);
    const [row] = await ctx.db.select().from(s.subscriptions).where(eq(s.subscriptions.id, sub));
    expect(row.status).toBe("cancelled");
    const b = await dbBooking(ctx, seat.id);
    expect(b.status).toBe("cancelled");
    expect(b.cancelReason).toBe("subscription terminated: account sharing");
    expect(await creditRows(ctx, u)).toHaveLength(0);
    const refunds = await ctx.db.select().from(s.payments).where(eq(s.payments.subscriptionId, sub));
    expect(refunds.filter((p) => p.kind === "refund")).toHaveLength(0);
    const [dev] = await rows(ctx, sql`select revoked_at, revoked_reason from attendance_devices where user_id = ${u}`);
    expect(dev.revoked_at).not.toBeNull();
    expect(dev.revoked_reason).toBe("sharing termination");
    expect((await dbUser(ctx, u)).status).toBe("active");
  });

  it("[F13] a terminated account can still book as a daily visitor", async () => {
    const u = await mkUser(ctx);
    await pastStrikes(u, ["warning", "suspension"]);
    await buySub(ctx, u);
    must(await strikeAndConfirm(u), 200, "terminate");
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    expectStatus(await ctx.call("POST", "/bookings", u, {
      kind: "room", spaceId: room, startsAt: iso(WED, "15:00"), endsAt: iso(WED, "16:00"), attendees: 2, paymentMethod: "cash",
    }), 201);
    const daily = await mkPlan(ctx, { kind: "daily", durationDays: 1, price: 20 });
    expectStatus(await ctx.call("POST", "/subscriptions", u, { planId: daily, startDate: TUE, acceptContract: true }), 201);
  });

  it("[F13] strikes older than strike_expiry_days stop counting", async () => {
    const counted = await mkUser(ctx);
    await pastStrikes(counted, ["warning"], 100);
    const r1 = await strikeAndConfirm(counted);
    expect(r1.body.strike.level).toBe("suspension"); // null expiry: old strikes count
    await setSettings(ctx, { strikeExpiryDays: 30 });
    const expired = await mkUser(ctx);
    await pastStrikes(expired, ["warning"], 100);
    const r2 = await strikeAndConfirm(expired);
    expectStatus(r2, 200);
    expect(r2.body.strike.level).toBe("warning");
    expect((await dbUser(ctx, expired)).status).toBe("active");
    await setSettings(ctx, { strikeExpiryDays: null });
  });

  it("[F13] strikes cannot be deleted; a strike cannot be both confirmed and dismissed (checks)", async () => {
    const u = await mkUser(ctx);
    await pastStrikes(u, ["warning"]);
    await expect(ctx.db.execute(sql`delete from sharing_strikes where user_id = ${u}`)).rejects.toThrow();
    let err: unknown;
    try { await ctx.db.execute(sql`update sharing_strikes set dismissed_by = 'manager', dismissed_at = now() where user_id = ${u}`); } catch (e) { err = e; }
    expect(pgCode(err)).toBe("23514");
  });
});

// =====================================================================
// F14: booking attendees and guest pass
// =====================================================================
describe("F14 booking attendees and guest pass", () => {
  let ctx: Ctx;
  let owner: string;
  let bookingId: string;
  let tokens: string[];
  let guest: string;
  let guestAttendee: string;
  let second: string;
  let secondAttendee: string;
  beforeAll(async () => {
    ctx = await fsetup();
    await setSettings(ctx, { checkinEarlyMin: 0 });
    owner = await mkUser(ctx, { name: "Organiser Olga" });
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const b = must(await ctx.call("POST", "/bookings", owner, {
      kind: "room", spaceId: room, startsAt: iso(MON, "10:00"), endsAt: iso(MON, "11:00"), attendees: 4, paymentMethod: "cash",
    }), 201, "room");
    bookingId = b.body.id;
    await payCash(ctx, { bookingId }, 40);
    guest = await mkUser(ctx, { name: "Guest Gina" });
    second = await mkUser(ctx);
  });

  it("[F14] the owner creates invites up to attendees − 1; only the hash is stored", async () => {
    const r = await ctx.call("POST", `/bookings/${bookingId}/invites`, owner, { count: 3 });
    expectStatus(r, 201);
    expect(r.body.invites).toHaveLength(3);
    tokens = r.body.invites.map((i: { token: string }) => i.token);
    expectErr(await ctx.call("POST", `/bookings/${bookingId}/invites`, owner, { count: 1 }), 422, "too_many_attendees");
    const stored = await ctx.db.select().from(s.bookingAttendees).where(eq(s.bookingAttendees.bookingId, bookingId));
    expect(stored).toHaveLength(3);
    for (const t of tokens) expect(stored.some((x) => x.inviteTokenHash === t)).toBe(false);
    expectStatus(await ctx.call("POST", `/bookings/${bookingId}/invites`, guest, { count: 1 }), 404);
  });

  it("[F14] a seat booking has no invites (not_room)", async () => {
    const u = await mkUser(ctx);
    const sub = await buySub(ctx, u);
    const seat = await bookSeat(ctx, u, sub, TUE);
    expectErr(await ctx.call("POST", `/bookings/${seat.id}/invites`, u, { count: 1 }), 422, "not_room");
  });

  it("[F14] the invite page is public", async () => {
    const r = await ctx.call("GET", `/invites/${tokens[0]}`);
    expectStatus(r, 200);
    expect(r.body).toMatchObject({ organiserName: "Organiser Olga" });
    expect(ms(r.body.startsAt)).toBe(ms(at(MON, "10:00")));
    expect(r.body.roomName).toBeTruthy();
    expectStatus(await ctx.call("GET", `/invites/${b64u(crypto.randomBytes(32))}`), 404);
  });

  it("[F14] accepting needs a verified account; each invite works once; one row per guest", async () => {
    const unverified = await mkUser(ctx, { emailVerified: false });
    expectErr(await ctx.call("POST", `/invites/${tokens[0]}/accept`, unverified), 403, "not_verified");
    expectStatus(await ctx.call("POST", `/invites/${tokens[0]}/accept`), 401);
    const r = await ctx.call("POST", `/invites/${tokens[0]}/accept`, guest);
    expectStatus(r, 200);
    expect(r.body.bookingId).toBe(bookingId);
    guestAttendee = r.body.attendeeId;
    expectErr(await ctx.call("POST", `/invites/${tokens[0]}/accept`, second), 409, "invite_used");
    expectErr(await ctx.call("POST", `/invites/${tokens[1]}/accept`, guest), 409, "duplicate");
    const r2 = await ctx.call("POST", `/invites/${tokens[1]}/accept`, second);
    expectStatus(r2, 200);
    secondAttendee = r2.body.attendeeId;
  });

  it("[F14] the owner and staff list attendees; others cannot", async () => {
    const r = await ctx.call("GET", `/bookings/${bookingId}/attendees`, owner);
    expectStatus(r, 200);
    const g = (r.body as { attendeeId: string; user: { id: string } | null; acceptedAt: string | null }[]).find((x) => x.attendeeId === guestAttendee)!;
    expect(g.user!.id).toBe(guest);
    expect(g.acceptedAt).toBeTruthy();
    expectStatus(await ctx.call("GET", `/bookings/${bookingId}/attendees`, "reception"), 200);
    const stranger = await mkUser(ctx);
    expectStatus(await ctx.call("GET", `/bookings/${bookingId}/attendees`, stranger), 404);
  });

  it("[F14] revoking an attendee frees the place; reception adds someone at the door up to the limit", async () => {
    expectStatus(await ctx.call("POST", `/bookings/${bookingId}/attendees/${secondAttendee}/revoke`, owner), 200);
    expectErr(await ctx.call("POST", `/bookings/${bookingId}/attendees/${secondAttendee}/revoke`, owner), 409, "wrong_state");
    const walkIn = await mkUser(ctx);
    const r = await ctx.call("POST", `/reception/bookings/${bookingId}/attendees`, "reception", { userId: walkIn });
    expectStatus(r, 201);
    const [row] = await ctx.db.select().from(s.bookingAttendees).where(eq(s.bookingAttendees.id, r.body.attendeeId));
    expect(row.method).toBe("at_door");
    expectErr(await ctx.call("POST", `/reception/bookings/${bookingId}/attendees`, "reception", { userId: walkIn }), 409, "duplicate");
    const extra = await mkUser(ctx);
    expectErr(await ctx.call("POST", `/reception/bookings/${bookingId}/attendees`, "reception", { userId: extra }), 422, "too_many_attendees");
  });

  it("[F14] the guest pass is served only from the start (minus checkin_early_min) to the end, to the guest only", async () => {
    ctx.setNow(at(MON, "09:30"));
    expectErr(await ctx.call("GET", `/me/guest-passes/${guestAttendee}/qr`, guest), 409, "pass_not_valid_now");
    ctx.setNow(at(MON, "10:05"));
    const r = await ctx.call("GET", `/me/guest-passes/${guestAttendee}/qr`, guest);
    expectStatus(r, 200);
    expect(r.body.step).toBe(Math.floor(ctx.now().getTime() / 30_000));
    expectStatus(await ctx.call("GET", `/me/guest-passes/${guestAttendee}/qr`, second), 404);
  });

  it("[F14] reception scans the guest pass once; it admits to that booking", async () => {
    ctx.setNow(at(MON, "10:06"));
    const q = must(await ctx.call("GET", `/me/guest-passes/${guestAttendee}/qr`, guest), 200, "guest qr").body;
    const r = await ctx.call("POST", "/checkins/guest", "reception", { token: q.token, clientEventId: crypto.randomUUID() });
    expectStatus(r, 200);
    expect(r.body).toMatchObject({ result: "granted", direction: "in", bookingId, user: { id: guest } });
    const [ev] = await rows(ctx, sql`select method::text as method, booking_attendee_id from access_events where id = ${r.body.accessEventId}`);
    expect(ev).toMatchObject({ method: "guest_pass", booking_attendee_id: guestAttendee });
    expectErr(await ctx.call("POST", "/checkins/guest", "reception", { token: q.token, clientEventId: crypto.randomUUID() }), 409, "qr_used");
    const raw = Buffer.from(q.token, "base64url");
    raw[raw.length - 1] ^= 0x01;
    expectErr(await ctx.call("POST", "/checkins/guest", "reception", { token: raw.toString("base64url"), clientEventId: crypto.randomUUID() }), 422, "qr_invalid");
  });

  it("[F14] after the booking ends an unused invite has expired", async () => {
    ctx.setNow(at(MON, "11:30"));
    expectErr(await ctx.call("GET", `/invites/${tokens[2]}`), 409, "invite_expired");
    const late = await mkUser(ctx);
    expectErr(await ctx.call("POST", `/invites/${tokens[2]}/accept`, late), 409, "invite_expired");
    ctx.setNow(NOW);
  });
});

// =====================================================================
// F16: print pages
// =====================================================================
describe("F16 print pages", () => {
  let ctx: Ctx;
  let sub: string;
  let member: string;
  beforeAll(async () => {
    ctx = await fsetup();
    await setSettings(ctx, { extraPagePrice: 0.25 });
    member = await mkUser(ctx);
    sub = await buySub(ctx, member, { printPagesQuota: 10, roomMinutesQuota: 300 });
  });

  it("[F16] the balance shows the plan's print pages and room minutes", async () => {
    const r = await ctx.call("GET", `/subscriptions/${sub}/balance`, member);
    expectStatus(r, 200);
    expect(r.body.printPages).toEqual({ quota: 10, used: 0, left: 10 });
    expect(r.body.roomMinutes).toEqual({ quota: 300, used: 0, left: 300 });
    expect(r.body.periodEndsAt).toBeTruthy();
    expectStatus(await ctx.call("GET", `/subscriptions/${sub}/balance`, "reception"), 200);
    const other = await mkUser(ctx);
    expectStatus(await ctx.call("GET", `/subscriptions/${sub}/balance`, other), 404);
  });

  it("[F16] pages within the quota are written with no payment", async () => {
    const r = await ctx.call("POST", "/reception/usage/print", "reception", { userId: member, subscriptionId: sub, pages: 4 });
    expectStatus(r, 201);
    expect(r.body.entries).toEqual([expect.objectContaining({ quantity: 4, overage: false })]);
    expect(r.body.overage).toBeNull();
    expect((await ctx.call("GET", `/subscriptions/${sub}/balance`, member)).body.printPages).toEqual({ quota: 10, used: 4, left: 6 });
  });

  it("[F16] overage needs a payment choice; the amount uses extra_page_price; nothing is written before", async () => {
    const r = await ctx.call("POST", "/reception/usage/print", "reception", { userId: member, subscriptionId: sub, pages: 8 });
    expectErr(r, 422, "overage_payment_required");
    expect(r.body.error.details).toMatchObject({ overagePages: 2, amount: 0.5 });
    expectErr(await ctx.call("POST", "/reception/usage/print", "reception", { userId: member, subscriptionId: sub, pages: 8, pay: "cash" }), 422, "receipt_required");
    const noShift = await mkStaff(ctx);
    expectErr(await ctx.call("POST", "/reception/usage/print", noShift, { userId: member, subscriptionId: sub, pages: 8, pay: "cash", receiptNo: nextReceipt() }), 422, "no_open_shift");
    expect((await ctx.call("GET", `/subscriptions/${sub}/balance`, member)).body.printPages.used).toBe(4);
  });

  it("[F16] overage paid in cash: the quota part and the overage part, one print payment into the shift", async () => {
    const rn = nextReceipt();
    const r = await ctx.call("POST", "/reception/usage/print", "reception", { userId: member, subscriptionId: sub, pages: 8, pay: "cash", receiptNo: rn });
    expectStatus(r, 201);
    const entries = r.body.entries as { quantity: number; overage: boolean }[];
    expect(entries.find((e) => !e.overage)!.quantity).toBe(6);
    expect(entries.find((e) => e.overage)!.quantity).toBe(2);
    expect(r.body.overage).toMatchObject({ pages: 2, amount: 0.5 });
    const [p] = await rows(ctx, sql`select purpose::text as purpose, method::text as method, status::text as status, amount::float8 as amount,
      subscription_id, booking_id, shift_id, receipt_no from payments where id = ${r.body.overage.paymentId}`);
    expect(p).toMatchObject({ purpose: "print", method: "cash", status: "paid", amount: 0.5, subscription_id: sub, booking_id: null });
    expect(p.shift_id).toBeTruthy();
    expect(Number(p.receipt_no)).toBe(rn);
    expectErr(await ctx.call("POST", "/reception/usage/print", "reception", { userId: member, subscriptionId: sub, pages: 1, pay: "cash", receiptNo: rn }), 409, "duplicate");
  });

  it("[F16][Q16] a non-subscriber pays every page; credit must cover it", async () => {
    const u = await mkUser(ctx);
    const none = await ctx.call("POST", "/reception/usage/print", "reception", { userId: u, pages: 3 });
    expectErr(none, 422, "overage_payment_required");
    expect(none.body.error.details).toMatchObject({ overagePages: 3, amount: 0.75 });
    const poor = await ctx.call("POST", "/reception/usage/print", "reception", { userId: u, pages: 3, pay: "credit" });
    expectErr(poor, 422, "insufficient_credit");
    expect(poor.body.error.details).toMatchObject({ balance: 0, amount: 0.75 });
    await giveCredit(ctx, u, 10);
    const ok = await ctx.call("POST", "/reception/usage/print", "reception", { userId: u, pages: 3, pay: "credit" });
    expectStatus(ok, 201);
    expect(ok.body.overage).toMatchObject({ pages: 3, amount: 0.75 });
    expect(await creditBalanceDb(ctx, u)).toBe(9.25);
    const [p] = await rows(ctx, sql`select method::text as method, purpose::text as purpose, subscription_id from payments where id = ${ok.body.overage.paymentId}`);
    expect(p).toMatchObject({ method: "credit", purpose: "print", subscription_id: null });
    const usage = await rows(ctx, sql`select subscription_id, user_id, quantity, payment_id from usage_entries where user_id = ${u}`);
    expect(usage).toEqual([expect.objectContaining({ subscription_id: null, user_id: u, quantity: 3, payment_id: ok.body.overage.paymentId })]);
  });

  it("[F16] a non-subscriber may pay print in cash", async () => {
    const u = await mkUser(ctx);
    const r = await ctx.call("POST", "/reception/usage/print", "reception", { userId: u, pages: 2, pay: "cash", receiptNo: nextReceipt() });
    expectStatus(r, 201);
    expect(r.body.overage).toMatchObject({ pages: 2, amount: 0.5 });
  });

  it("[F16] with a page price of 0 the overage is written without a payment", async () => {
    await setSettings(ctx, { extraPagePrice: 0 });
    try {
      const u = await mkUser(ctx);
      const r = await ctx.call("POST", "/reception/usage/print", "reception", { userId: u, pages: 2 });
      expectStatus(r, 201);
      const usage = await rows(ctx, sql`select payment_id, quantity from usage_entries where user_id = ${u}`);
      expect(usage).toEqual([expect.objectContaining({ payment_id: null, quantity: 2 })]);
    } finally { await setSettings(ctx, { extraPagePrice: 0.25 }); }
  });

  it("[F16] an inactive subscription is refused; subscribers cannot enter pages", async () => {
    const u = await mkUser(ctx);
    const unpaid = await buySub(ctx, u, { printPagesQuota: 10 }, { pay: false });
    expectErr(await ctx.call("POST", "/reception/usage/print", "reception", { userId: u, subscriptionId: unpaid, pages: 1 }), 409, "subscription_inactive");
    expectStatus(await ctx.call("POST", "/reception/usage/print", member, { userId: member, subscriptionId: sub, pages: 1 }), 403);
    expectStatus(await ctx.call("POST", "/reception/usage/print", "reception", { userId: member, subscriptionId: sub, pages: 0 }), 422);
  });

  it("[F16] the room-minute balance excludes reversed entries", async () => {
    const room = await mkRoom(ctx, { hourlyPrice: 40 });
    const keep = await bookRoom(ctx, member, room, TUE, "10:00", "12:00", "included", { subscriptionId: sub });
    const drop = await bookRoom(ctx, member, room, WED, "10:00", "11:00", "included", { subscriptionId: sub });
    must(await ctx.call("PATCH", `/bookings/${drop.id}`, member, { action: "cancel" }), 200, "cancel");
    expect(keep.id).toBeTruthy();
    const r = await ctx.call("GET", `/subscriptions/${sub}/balance`, member);
    expect(r.body.roomMinutes).toEqual({ quota: 300, used: 120, left: 180 });
  });
});
