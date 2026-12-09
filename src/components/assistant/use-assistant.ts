"use client";
// The assistant chat: config, the streamed conversation and the confirmation cards.
// The conversation lives in this tab only (sessionStorage), tied to the signed-in account:
// it is cleared when the account changes or the tab closes. The server keeps no transcript.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLang } from "@/components/lang";
import { api, arabicError } from "@/lib/api";
import { tr, type Lang } from "@/lib/i18n";

export type Area = "member" | "reception" | "manager";
export type Config = { area: Area; available: boolean; reason?: string; remaining: number; suspended?: boolean; suggestions: string[] };

export type Card = {
  token: string; kind: string; title: string; lines: string[];
  state: "ready" | "running" | "done" | "failed" | "dismissed";
  message?: string;
  /** A room booked online that still needs paying. */
  toPay?: { bookingId: string; amount: number; payBy: string | null };
};
export type Step = { name: string; label: string };
export type Turn =
  | { id: string; role: "user"; text: string }
  | { id: string; role: "assistant"; text: string; steps: Step[]; cards: Card[]; streaming: boolean; error?: string };

const KEY = "space360.assistant";
const uid = () => Math.random().toString(36).slice(2);

const STREAM_ERRORS: Record<string, { ar: string; en: string }> = {
  busy: { ar: "المساعد مشغول الآن. حاول بعد لحظات.", en: "The assistant is busy right now. Try again in a moment." },
  too_long: { ar: "الطلب طويل. قسّمه إلى خطوات أصغر.", en: "That request is too long. Split it into smaller steps." },
  failed: { ar: "تعذّر الرد الآن. حاول مرة أخرى.", en: "Couldn't reply right now. Try again." },
  daily_limit: { ar: "استخدمت رسائل اليوم. يتجدد الرصيد غدًا.", en: "You've used today's messages. More tomorrow." },
  unverified: { ar: "أكّد رقم هاتفك أو بريدك لاستخدام المساعد.", en: "Verify your phone number or email to use the assistant." },
  assistant_off: { ar: "المساعد متوقف حاليًا لهذا القسم.", en: "The assistant is turned off for this area for now." },
  assistant_unavailable: { ar: "المساعد غير مفعّل على هذا الخادم.", en: "The assistant isn't set up on this server." },
};
export const reasonText = (lang: Lang, code?: string) => {
  const m = code ? STREAM_ERRORS[code] : undefined;
  return m ? tr(lang, m.ar, m.en) : arabicError(code ?? "internal");
};

export function useAssistant(userId: string | null) {
  const lang = useLang();
  const [config, setConfig] = useState<Config | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const loadConfig = useCallback(() => {
    api<Config>("/assistant/config").then(setConfig, () => setConfig(null));
  }, []);

  // Load the config, then restore this account's conversation and drop anyone else's.
  useEffect(() => {
    if (!userId) return;
    let live = true;
    api<Config>("/assistant/config").then((c) => {
      if (!live) return;
      setConfig(c);
      let restored: Turn[] = [];
      try {
        const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { userId: string; turns: Turn[] } | null;
        if (saved?.userId === userId) restored = saved.turns.map((t) => (t.role === "assistant" ? { ...t, streaming: false } : t));
        else sessionStorage.removeItem(KEY);
      } catch { sessionStorage.removeItem(KEY); }
      setTurns(restored);
    }, () => live && setConfig(null));
    return () => { live = false; };
  }, [userId]);

  useEffect(() => {
    if (userId) sessionStorage.setItem(KEY, JSON.stringify({ userId, turns }));
  }, [userId, turns]);

  const patchLast = (f: (t: Extract<Turn, { role: "assistant" }>) => Extract<Turn, { role: "assistant" }>) =>
    setTurns((all) => {
      const i = all.length - 1;
      const last = all[i];
      if (!last || last.role !== "assistant") return all;
      return [...all.slice(0, i), f(last)];
    });

  const send = useCallback(async (text: string) => {
    const msg = text.trim();
    if (!msg || busy) return;
    const history = [...turns, { id: uid(), role: "user", text: msg } as Turn];
    setTurns([...history, { id: uid(), role: "assistant", text: "", steps: [], cards: [], streaming: true }]);
    setBusy(true);
    const ac = new AbortController();
    abort.current = ac;
    try {
      const messages = history
        .filter((t) => t.text.trim())
        .slice(-20)
        .map((t) => ({ role: t.role, text: t.text.slice(0, 4000) }));
      const res = await fetch("/api/v1/assistant/chat", {
        method: "POST", credentials: "include", signal: ac.signal,
        headers: { "content-type": "application/json" }, body: JSON.stringify({ messages }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null);
        patchLast((t) => ({ ...t, streaming: false, error: reasonText(lang, data?.error?.code) }));
        return;
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let cut: number;
        while ((cut = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, cut);
          buf = buf.slice(cut + 2);
          const event = /^event: (.*)$/m.exec(block)?.[1];
          const raw = /^data: (.*)$/m.exec(block)?.[1];
          if (!event || !raw) continue;
          const data = JSON.parse(raw);
          if (event === "text") patchLast((t) => ({ ...t, text: t.text + data.t }));
          else if (event === "tool") patchLast((t) => ({ ...t, steps: [...t.steps, data as Step] }));
          else if (event === "proposal") patchLast((t) => ({ ...t, cards: [...t.cards, { ...data, state: "ready" } as Card] }));
          else if (event === "done") setConfig((c) => (c ? { ...c, remaining: data.remaining } : c));
          else if (event === "error") patchLast((t) => ({ ...t, error: reasonText(lang, data.code) }));
        }
      }
    } catch {
      if (!ac.signal.aborted) patchLast((t) => ({ ...t, error: reasonText(lang, "failed") }));
    } finally {
      patchLast((t) => ({ ...t, streaming: false }));
      setBusy(false);
      abort.current = null;
    }
  }, [busy, turns, lang]);

  const stop = useCallback(() => abort.current?.abort(), []);

  const setCard = (token: string, f: (c: Card) => Card) =>
    setTurns((all) => all.map((t) => (t.role === "assistant" ? { ...t, cards: t.cards.map((c) => (c.token === token ? f(c) : c)) } : t)));

  const confirm = useCallback(async (card: Card) => {
    setCard(card.token, (c) => ({ ...c, state: "running" }));
    try {
      type R = { ok: boolean; status: number; kind: string; result: { id?: string; amountDue?: number; payBy?: string | null; error?: { code: string } } | null };
      const r = await api<R>("/assistant/confirm", { body: { token: card.token } });
      if (!r.ok) {
        setCard(card.token, (c) => ({ ...c, state: "failed", message: arabicError(r.result?.error?.code ?? "internal") }));
        return;
      }
      const due = r.result?.amountDue ?? 0;
      const toPay = card.kind === "book_room" && r.result?.id && due > 0 ? { bookingId: r.result.id, amount: due, payBy: r.result.payBy ?? null } : undefined;
      setCard(card.token, (c) => ({ ...c, state: "done", toPay, message: toPay ? tr(lang, "تم الحجز. أكمل الدفع لتثبيته.", "Booked. Finish paying to secure it.") : tr(lang, "تم بنجاح.", "Done.") }));
    } catch (e) {
      const code = (e as { code?: string }).code;
      setCard(card.token, (c) => ({ ...c, state: "failed", message: code?.startsWith("card_") ? tr(lang, "انتهت صلاحية هذه البطاقة. اطلب من المساعد تجهيزها من جديد.", "This card has expired. Ask the assistant to prepare it again.") : reasonText(lang, code) }));
    }
  }, [lang]);

  const dismiss = useCallback((card: Card) => setCard(card.token, (c) => ({ ...c, state: "dismissed" })), []);
  const markPaid = useCallback((card: Card) => setCard(card.token, (c) => ({ ...c, toPay: undefined, message: tr(lang, "تم الدفع، وحجزك مثبّت.", "Paid. Your booking is secured.") })), [lang]);

  const reset = useCallback(() => { abort.current?.abort(); setTurns([]); sessionStorage.removeItem(KEY); }, []);

  return { config, turns, busy, send, stop, confirm, dismiss, markPaid, reset, reloadConfig: loadConfig };
}
