// Sends a plain-text email through Brevo's transactional API (free plan: 300 emails a day, no extra dependency).
// Without BREVO_API_KEY, development prints the message and production refuses, so a code is never silently lost.
export type Mail = { to: string; subject: string; text: string };

type Env = Record<string, string | undefined>;
const ENDPOINT = "https://api.brevo.com/v3/smtp/email";

export async function sendMail(mail: Mail, env: Env = process.env, fetcher: typeof fetch = fetch): Promise<void> {
  const key = env.BREVO_API_KEY;
  if (!key) {
    if (env.NODE_ENV === "production") throw new Error("Sending email is not configured: set BREVO_API_KEY and MAIL_FROM.");
    console.info(`[dev] email to ${mail.to}: ${mail.subject}: ${mail.text}`);
    return;
  }
  const from = env.MAIL_FROM;
  if (!from) throw new Error("MAIL_FROM is not set: it must be a sender address you verified in Brevo.");
  const res = await fetcher(ENDPOINT, {
    method: "POST",
    headers: { "api-key": key, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { email: from, name: env.MAIL_FROM_NAME || "360 Space" },
      to: [{ email: mail.to }],
      subject: mail.subject,
      textContent: mail.text,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const detail = await res.json().then((j: { message?: string }) => j.message, () => undefined);
    throw new Error(`Brevo refused the email (HTTP ${res.status}${detail ? `: ${detail}` : ""}).`);
  }
}
