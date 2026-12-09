// An in-memory PostgreSQL (PGlite) with the real migrations, so tests hit the real constraints and triggers.
import fs from "node:fs";
import type { AssistantRunner } from "../src/server/assistant/runner";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import * as s from "@db/schema";
import { createApp } from "@/server/app";
import { StubDpayProvider } from "@/server/lib/dpay";
import type { FeatureDeps } from "@/server/lib/features";
import type { Db, SessionUser } from "@/server/types";

export const NOW = new Date("2027-01-04T08:00:00+02:00"); // a Monday morning in Benghazi

/** Feature keys for tests: fixed, so fixtures can sign with them. */
export function testFeatures(): FeatureDeps & { dpay: StubDpayProvider } {
  return {
    encryptionKey: Buffer.alloc(32, 7),
    guestPassKey: Buffer.alloc(32, 9),
    webauthn: { rpID: "localhost", rpName: "360 Space", origin: "http://localhost:3000" },
    dpay: new StubDpayProvider(),
    photoDir: fs.mkdtempSync(path.join(os.tmpdir(), "space360-photos-")),
    publicUrl: "http://localhost:3000",
  };
}

export async function setup(opts: { assistant?: AssistantRunner } = {}) {
  const client = new PGlite({ extensions: { btree_gist } });
  const dir = path.resolve(__dirname, "../db/migrations");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) {
      if (stmt.trim()) await client.exec(stmt);
    }
  }
  const db = drizzle({ client, schema: s, casing: "snake_case" }) as unknown as Db;

  await db.insert(s.settings).values({
    releaseAfterMin: 30, restoreWindowMin: 60, payHoldMin: 15, extraPagePrice: 0.5, extraRoomHourPrice: 50,
  });
  await db.insert(s.openingHours).values(
    [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
      weekday === 5 ? { weekday, closed: true } : { weekday, opensAt: "09:00", closesAt: "21:00", closed: false }),
  );
  const [daily, advanced] = await db.insert(s.plans).values([
    { name: "يومي", kind: "daily", price: 50, durationDays: 1 },
    { name: "Advanced", kind: "monthly", price: 750, durationDays: 30, printPagesQuota: 45, roomMinutesQuota: 300, includesLocker: true },
  ]).returning();
  await db.insert(s.contractVersions).values({ version: 1, body: "test contract", effectiveFrom: "2026-01-01" });
  const spaces = await db.insert(s.spaces).values([
    { kind: "seat", name: "S1" },
    { kind: "seat", name: "S2" },
    { kind: "desk", name: "D1" },
    { kind: "room", name: "R1", capacity: 10, slotMinutes: 60, minMinutes: 60, maxMinutes: 180, dailyCapMinutes: 180, hourlyPrice: 50 },
  ]).returning();
  await db.insert(s.lockers).values({ number: "L01" });
  await db.insert(s.refundTiers).values([
    { bookingKind: "seat", minHoursBefore: 24, refundPercent: 100 },
    { bookingKind: "seat", minHoursBefore: 0, refundPercent: 0 },
    { bookingKind: "room", minHoursBefore: 48, refundPercent: 100 },
    { bookingKind: "room", minHoursBefore: 24, refundPercent: 50 },
    { bookingKind: "room", minHoursBefore: 0, refundPercent: 0 },
  ]);
  const verified = { emailVerified: true, phoneNumberVerified: true };
  await db.insert(s.user).values([
    { id: "manager", name: "Manager", email: "m@test", role: "manager" },
    { id: "reception", name: "Reception", email: "r@test", role: "reception" },
    { id: "alice", name: "Alice", email: "a@test", ...verified },
    { id: "bob", name: "Bob", email: "b@test", ...verified },
    { id: "carol", name: "Carol", email: "c@test", ...verified },
    { id: "minor", name: "Minor", email: "minor@test", dateOfBirth: "2012-05-01", ...verified },
    { id: "dave", name: "Dave", email: "d@test" }, // has not confirmed email or phone
  ]);

  const getUser = async (headers: Headers): Promise<SessionUser | null> => {
    const id = headers.get("x-test-user");
    if (!id) return null;
    const [u] = await db.select().from(s.user).where(eq(s.user.id, id));
    return u ? { id: u.id, name: u.name, role: u.role, status: u.status, suspendedUntil: u.suspendedUntil } : null;
  };
  // The clock starts at NOW; tests that need time to pass call setNow.
  const clock = { now: NOW };
  const features = testFeatures();
  const app = createApp({ db, getUser, now: () => clock.now, features, assistant: opts.assistant });

  async function call(method: string, url: string, user?: string, body?: unknown, headers: Record<string, string> = {}) {
    const raw = typeof body === "string" || body instanceof Uint8Array;
    const res = await app.request(`/api/v1${url}`, {
      method,
      headers: { "content-type": "application/json", ...(user ? { "x-test-user": user } : {}), ...headers },
      body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body),
    });
    const text = await res.text();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (text ? JSON.parse(text) : null) as any };
  }

  const space = (name: string) => spaces.find((x) => x.name === name)!;
  const setNow = (d: Date) => { clock.now = d; };
  return { db, app, call, plans: { daily, advanced }, space, features, setNow, now: () => clock.now };
}
