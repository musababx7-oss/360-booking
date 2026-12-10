// The email sender: what it sends to Brevo, and what it does without a key.
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendMail } from "@/server/lib/mail";

const mail = { to: "a@test.ly", subject: "Your code", text: "123456" };
const env = { BREVO_API_KEY: "key-1", MAIL_FROM: "no-reply@360space.ly", MAIL_FROM_NAME: "360 Space" };
const reply = (status: number, body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

afterEach(() => vi.restoreAllMocks());

describe("sendMail", () => {
  it("posts the message to Brevo with the key, the verified sender and the recipient", async () => {
    const f = reply(201, { messageId: "m1" });
    await sendMail(mail, env, f);
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["api-key"]).toBe("key-1");
    expect(JSON.parse(init.body as string)).toEqual({
      sender: { email: "no-reply@360space.ly", name: "360 Space" },
      to: [{ email: "a@test.ly" }],
      subject: "Your code",
      textContent: "123456",
    });
  });

  it("throws with Brevo's reason when it refuses, without leaking the key", async () => {
    const err = await sendMail(mail, env, reply(401, { message: "Key not found" })).catch((e: Error) => e);
    expect((err as Error).message).toBe("Brevo refused the email (HTTP 401: Key not found).");
    expect((err as Error).message).not.toContain("key-1");
    await expect(sendMail(mail, env, reply(500, "not json"))).rejects.toThrow("HTTP 500");
  });

  it("needs MAIL_FROM once there is a key", async () => {
    const f = reply(201);
    await expect(sendMail(mail, { BREVO_API_KEY: "key-1" }, f)).rejects.toThrow("MAIL_FROM");
    expect(f).not.toHaveBeenCalled();
  });

  it("without a key, development prints the message and sends nothing", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const f = reply(201);
    await sendMail(mail, { NODE_ENV: "development" }, f);
    await sendMail(mail, {}, f);
    expect(f).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledTimes(2);
    expect(info.mock.calls[0][0]).toContain("123456");
  });

  it("without a key, production refuses instead of losing the code", async () => {
    const f = reply(201);
    await expect(sendMail(mail, { NODE_ENV: "production" }, f)).rejects.toThrow("BREVO_API_KEY");
    expect(f).not.toHaveBeenCalled();
  });
});
