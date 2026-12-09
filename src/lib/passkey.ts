// Asking the phone for its passkey (fingerprint, face or screen lock).
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { api } from "@/lib/api";
import { currentLang, tr } from "@/lib/i18n";

type Options = { challengeId: string; options: Record<string, unknown> };

/** Gets a challenge from `optionsPath`, signs it on this phone, and posts the answer to `answerPath`. */
export async function provePasskey<T>(optionsPath: string, answerPath: string, body: Record<string, unknown> = {}) {
  const { challengeId, options } = await api<Options>(optionsPath, { body });
  const response = await startAuthentication({ optionsJSON: options as never });
  return api<T>(answerPath, { body: { ...body, challengeId, response } });
}

export async function registerPasskey(token: string) {
  const options = await api<Record<string, unknown>>("/attendance/activations/options", { body: { token } });
  const response = await startRegistration({ optionsJSON: options as never });
  return api<{ deviceId: string; activatedAt: string }>("/attendance/activations/verify", { body: { token, response } });
}

/** The person closed the passkey prompt, or it timed out. */
export const cancelled = (e: unknown) => e instanceof Error && (e.name === "NotAllowedError" || e.name === "AbortError");

/**
 * Why passkeys cannot work here, or null when they can. WebAuthn needs a secure page (HTTPS, or localhost),
 * so opening the dev site from a phone over the network by IP address cannot use them.
 */
export function passkeyBlocker(): string | null {
  if (typeof window === "undefined") return null;
  if (!window.isSecureContext) return tr(currentLang(), "البصمة تحتاج اتصالًا آمنًا (https). افتح الموقع من رابطه الرسمي، لا من عنوان IP.", "Fingerprint needs a secure connection (https). Open the site from its official link, not an IP address.");
  if (!("PublicKeyCredential" in window)) return tr(currentLang(), "هذا المتصفح لا يدعم مفاتيح المرور. حدّثه أو استعمل Chrome أو Safari.", "This browser doesn't support passkeys. Update it or use Chrome or Safari.");
  return null;
}
