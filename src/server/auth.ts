// Account sign-in (email + phone, code by WhatsApp or SMS). Attendance check-in is separate: see attendance_devices.
import os from "node:os";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { emailOTP } from "better-auth/plugins/email-otp";
import { phoneNumber } from "better-auth/plugins/phone-number";
import { eq } from "drizzle-orm";
import { db } from "@db/client";
import * as schema from "@db/schema";
import { cookieLang, pickLang, tr, type Lang } from "../lib/i18n";

// The code message in the language the user is using: the "lang" cookie, else the browser's language.
const langOf = (h: Headers | undefined): Lang => pickLang(cookieLang(h?.get("cookie")), h?.get("accept-language"));
const otpMessage = (lang: Lang, code: string) =>
  tr(lang, `رمز التحقق في فضاء 360: ${code}. صالح لمدة 10 دقائق. لا تشاركه مع أحد.`,
    `Your 360 Space verification code is ${code}. It is valid for 10 minutes. Do not share it with anyone.`);

/** Development only: this computer's Wi-Fi/LAN addresses, so a phone on the same network can sign in. */
const lanOrigins = () =>
  process.env.NODE_ENV === "production" ? [] : Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal)
    .map((i) => `http://${i!.address}:${process.env.PORT ?? 3000}`);

export const auth = betterAuth({
  // Read on each request, so a new Wi-Fi address works without a restart. Dev also accepts Cloudflare quick tunnels.
  trustedOrigins: () => (process.env.NODE_ENV === "production" ? [] : [...lanOrigins(), "https://*.trycloudflare.com"]),
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
  }),
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  user: {
    additionalFields: {
      role: { type: "string", input: false, defaultValue: "subscriber" },
      status: { type: "string", input: false, defaultValue: "active" },
      suspendedUntil: { type: "date", required: false, input: false },
      otpChannel: { type: ["whatsapp", "sms"], required: false, defaultValue: "whatsapp" }, // anything else is refused
    },
  },
  plugins: [
    // Email is confirmed with a 6-digit code, like the phone. Booking needs both confirmed.
    emailOTP({
      otpLength: 6,
      expiresIn: 600,
      sendVerificationOTP: async ({ email, otp, type }, ctx) => {
        const text = otpMessage(langOf(ctx?.headers), otp);
        // Needs an email provider (keys from the client); until then development prints the message.
        if (process.env.NODE_ENV === "production") throw new Error("Sending email codes is not configured yet.");
        console.info(`[dev] email (${type}) to ${email}: ${text}`);
      },
    }),
    phoneNumber({
      requireVerification: true,
      sendOTP: async ({ phoneNumber: phone, code }, ctx) => {
        const text = otpMessage(langOf(ctx?.headers), code);
        const [u] = await db.select({ channel: schema.user.otpChannel }).from(schema.user).where(eq(schema.user.phoneNumber, phone));
        const channel = u?.channel ?? "whatsapp";
        // The WhatsApp Cloud API and Resala need the client's API keys; until then development prints the code.
        if (process.env.NODE_ENV === "production") throw new Error(`Sending codes by ${channel} is not configured yet.`);
        console.info(`[dev] ${channel} to ${phone}: ${text}`);
      },
    }),
  ],
});
