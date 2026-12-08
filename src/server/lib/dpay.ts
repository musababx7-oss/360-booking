// DPay hosted checkout behind an interface. The real HTTP client waits for the DPay v2 credentials and docs;
// tests and development use the stub.
import { randomUUID } from "node:crypto";
import { hmac, sameBytes } from "./crypto";
import { ApiError } from "./errors";

export type DpaySessionStatus = "pending" | "paid" | "failed" | "expired";
export type DpaySession = { sessionId: string; status: DpaySessionStatus; amount: number; amountCharged: number | null; reference: string };

export interface DpayProvider {
  createSession(i: { amount: number; reference: string; description: string; returnUrl: string; callbackUrl: string }):
    Promise<{ sessionId: string; checkoutUrl: string }>;
  /** The webhook is only a hint: the API always re-reads the session before trusting it. */
  getSession(sessionId: string): Promise<DpaySession>;
  verifyWebhook(rawBody: string, headers: Headers): boolean;
}

export const SIGNATURE_HEADER = "x-dpay-signature";

function verifyHmac(secret: string, rawBody: string, headers: Headers) {
  const sent = headers.get(SIGNATURE_HEADER);
  if (!sent || !/^[0-9a-f]{64}$/i.test(sent)) return false;
  return sameBytes(Buffer.from(sent, "hex"), hmac(Buffer.from(secret, "utf8"), Buffer.from(rawBody, "utf8")));
}

/** Not wired yet: needs the DPay v2 API docs and the client's merchant credentials. */
export class HttpDpayProvider implements DpayProvider {
  constructor(private baseUrl?: string, private apiKey?: string, private webhookSecret?: string) {}
  private notReady(): never {
    throw new ApiError(503, "not_configured", "Online payment is not configured yet.");
  }
  async createSession(): Promise<{ sessionId: string; checkoutUrl: string }> {
    if (!this.baseUrl || !this.apiKey) this.notReady();
    this.notReady();
  }
  async getSession(): Promise<DpaySession> {
    this.notReady();
  }
  verifyWebhook(rawBody: string, headers: Headers) {
    return !!this.webhookSecret && verifyHmac(this.webhookSecret, rawBody, headers);
  }
}

/** In-memory DPay for tests and development. */
export class StubDpayProvider implements DpayProvider {
  sessions = new Map<string, DpaySession & { checkoutUrl: string }>();
  constructor(public webhookSecret = "stub-webhook-secret") {}

  async createSession(i: { amount: number; reference: string }) {
    const sessionId = `stub_${randomUUID()}`;
    const checkoutUrl = `https://dpay.test/checkout/${sessionId}`;
    this.sessions.set(sessionId, { sessionId, status: "pending", amount: i.amount, amountCharged: null, reference: i.reference, checkoutUrl });
    return { sessionId, checkoutUrl };
  }
  async getSession(sessionId: string): Promise<DpaySession> {
    const s = this.sessions.get(sessionId);
    if (!s) throw new ApiError(404, "not_found", "Unknown DPay session.");
    return { sessionId: s.sessionId, status: s.status, amount: s.amount, amountCharged: s.amountCharged, reference: s.reference };
  }
  verifyWebhook(rawBody: string, headers: Headers) {
    return verifyHmac(this.webhookSecret, rawBody, headers);
  }

  // ---- test helpers ----
  markPaid(sessionId: string, amountCharged?: number) {
    const s = this.sessions.get(sessionId)!;
    s.status = "paid";
    s.amountCharged = amountCharged ?? s.amount;
  }
  markFailed(sessionId: string) {
    this.sessions.get(sessionId)!.status = "failed";
  }
  sign(rawBody: string) {
    return hmac(Buffer.from(this.webhookSecret, "utf8"), Buffer.from(rawBody, "utf8")).toString("hex");
  }
}
