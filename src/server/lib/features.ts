// Secrets and providers the feature routes need. Passed in through Deps, so tests use test keys and the DPay stub.
import type { Context } from "hono";
import { ApiError } from "./errors";
import { HttpDpayProvider, type DpayProvider } from "./dpay";
import type { AppEnv } from "../types";

export type FeatureDeps = {
  /** 32 bytes: seals national IDs, QR seeds and NFC tag keys. */
  encryptionKey: Buffer;
  /** Signs guest-pass QRs. */
  guestPassKey: Buffer;
  webauthn: { rpID: string; rpName: string; origin: string };
  dpay: DpayProvider;
  /** Folder for ID photos. */
  photoDir: string;
  /** Site URL, for DPay return and callback links. */
  publicUrl: string;
};

/** The feature dependencies, or 503 when the server was started without them. */
export function features(c: Context<AppEnv>): FeatureDeps {
  const f = c.get("features");
  if (!f) throw new ApiError(503, "not_configured", "This feature is not configured on the server.");
  // Development only: WEBAUTHN_RP_ID=auto ties passkeys to the address the page was opened from
  // (localhost, or an HTTPS tunnel whose address changes on every run).
  if (f.webauthn.rpID === "auto" && process.env.NODE_ENV !== "production") {
    const host = (c.req.header("x-forwarded-host") ?? c.req.header("host") ?? "localhost").split(",")[0].trim();
    const proto = (c.req.header("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")).split(",")[0].trim();
    return { ...f, webauthn: { ...f.webauthn, rpID: host.replace(/:d+$/, ""), origin: `${proto}://${host}` } };
  }
  return f;
}

const key = (v: string | undefined) => {
  const b = v ? Buffer.from(v, "base64") : null;
  return b && b.length === 32 ? b : null;
};

/** Reads the feature settings from the environment; undefined when the keys are missing (feature routes then answer 503). */
export function featuresFromEnv(env: NodeJS.ProcessEnv): FeatureDeps | undefined {
  const encryptionKey = key(env.APP_ENCRYPTION_KEY);
  const guestPassKey = key(env.GUEST_PASS_KEY);
  if (!encryptionKey || !guestPassKey || !env.WEBAUTHN_RP_ID || !env.WEBAUTHN_ORIGIN) return undefined;
  return {
    encryptionKey,
    guestPassKey,
    webauthn: { rpID: env.WEBAUTHN_RP_ID, rpName: env.WEBAUTHN_RP_NAME ?? "360 Space", origin: env.WEBAUTHN_ORIGIN },
    dpay: new HttpDpayProvider(env.DPAY_BASE_URL, env.DPAY_API_KEY, env.DPAY_WEBHOOK_SECRET),
    photoDir: env.PHOTO_DIR ?? "./storage/photos",
    publicUrl: env.BETTER_AUTH_URL ?? "http://localhost:3000",
  };
}
