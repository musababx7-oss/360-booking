"use client";
// The assistant: a round button in the bottom corner that opens a chat panel (full screen on phones),
// like the help chats of booking and coworking sites. Each role gets its own assistant; the server
// decides which tools it has. Nothing changes until the user presses "تأكيد" on a card.
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check, CircleAlert, RotateCcw, Sparkles, Square, X } from "lucide-react";
import { useLang, useT } from "@/components/lang";
import { PayPanel } from "@/components/pay-panel";
import { Button } from "@/components/ui/button";
import { ChatContainerContent, ChatContainerRoot, ChatContainerScrollAnchor } from "@/components/ui/chat-container";
import { Loader } from "@/components/ui/loader";
import { Message, MessageContent } from "@/components/ui/message";
import { PromptInput, PromptInputAction, PromptInputActions, PromptInputTextarea } from "@/components/ui/prompt-input";
import { PromptSuggestion } from "@/components/ui/prompt-suggestion";
import { ScrollButton } from "@/components/ui/scroll-button";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { QuickAnswers, QuickCard, type QuickKind } from "./quick-answers";
import { reasonText, useAssistant, type Area, type Card, type Turn } from "./use-assistant";

const GREETING: Record<Area, { ar: string; en: string }> = {
  member: {
    ar: "أهلًا! أستطيع مساعدتك في حجوزاتك واشتراكك والأوقات المتاحة، وأجهّز لك الحجز لتؤكده بنفسك.",
    en: "Hi! I can help with your bookings, your subscription and open times, and get a booking ready for you to confirm.",
  },
  reception: {
    ar: "أهلًا! أساعدك في حجوزات اليوم والبحث عن الأعضاء ومن بالداخل، وأجهّز الحجز أو تسجيل الدخول لتؤكده.",
    en: "Hi! I can help with today's bookings, finding members and who's inside, and get a booking or check-in ready for you to confirm.",
  },
  manager: {
    ar: "أهلًا! أقرأ لك ملخص اليوم والإيرادات والزيارات والإنذارات المعلّقة والإعدادات. التعديل يبقى في صفحات الإدارة.",
    en: "Hi! I can read you today's summary, revenue, visits, pending strikes and settings. Changes stay in the admin pages.",
  },
};

export function AssistantWidget() {
  const t = useT();
  const lang = useLang();
  const [userId, setUserId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const a = useAssistant(userId);
  // Instant answers shown in the chat; `after` is how many turns came before, so they appear in order.
  const [quick, setQuick] = useState<{ id: number; kind: QuickKind; after: number }[]>([]);
  const pickQuick = (kind: QuickKind) => setQuick((q) => [...q, { id: Date.now(), kind, after: a.turns.length }]);
  const quickAt = (n: number) => quick.filter((q) => q.after === n).map((q) => <QuickCard key={q.id} kind={q.kind} />);

  // Who is signed in. Signed-out visitors see no assistant.
  useEffect(() => {
    let live = true;
    api<{ id: string }>("/me").then((m) => live && setUserId(m.id), () => live && setUserId(null));
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!open) return;
    a.reloadConfig();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!userId || !a.config) return null;
  if (!a.config.available && a.config.reason !== "unverified" && a.config.reason !== "daily_limit") return null;

  const submit = (text = input) => {
    if (!text.trim() || a.busy || !a.config?.available) return;
    setInput("");
    void a.send(text);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? t("أغلق المساعد", "Close the assistant") : t("افتح المساعد", "Open the assistant")}
        aria-expanded={open}
        className={cn(
          "fixed bottom-5 end-5 z-50 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30",
          "transition-transform duration-200 hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40",
          open && "max-sm:hidden",
        )}
      >
        {open ? <X className="size-6" /> : <Sparkles className="size-6" />}
      </button>

      {open && (
        <section
          role="dialog"
          aria-label={t("المساعد", "Assistant")}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden bg-background shadow-2xl",
            "inset-0 sm:inset-auto sm:bottom-24 sm:end-5 sm:h-[min(640px,calc(100dvh-8rem))] sm:w-[400px] sm:rounded-2xl sm:border",
            "animate-in fade-in-0 slide-in-from-bottom-4 duration-200",
          )}
        >
          <header className="flex items-center gap-3 border-b bg-primary px-4 py-3 text-primary-foreground">
            <span className="grid size-9 place-items-center rounded-full bg-primary-foreground/15"><Sparkles className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <h2 className="font-bold leading-tight text-primary-foreground">{t("مساعد فضاء 360", "360 Space assistant")}</h2>
              <p className="text-xs opacity-80">
                {a.config.available
                  ? t(`متبقٍ اليوم: ${a.config.remaining} رسالة`, `${a.config.remaining} message${a.config.remaining === 1 ? "" : "s"} left today`)
                  : reasonText(lang, a.config.reason)}
              </p>
            </div>
            {(a.turns.length > 0 || quick.length > 0) && (
              <Button variant="ghost" size="icon" className="text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground"
                onClick={() => { a.reset(); setQuick([]); }} aria-label={t("محادثة جديدة", "New chat")} title={t("محادثة جديدة", "New chat")}>
                <RotateCcw className="size-4" />
              </Button>
            )}
            <Button variant="ghost" size="icon" className="text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground"
              onClick={() => setOpen(false)} aria-label={t("أغلق", "Close")}>
              <X className="size-5" />
            </Button>
          </header>

          <ChatContainerRoot className="relative min-h-0 flex-1 bg-muted/40">
            <ChatContainerContent className="gap-4 p-4">
              <Message className="justify-start">
                <Bubble role="assistant">{t(GREETING[a.config.area].ar, GREETING[a.config.area].en)}</Bubble>
              </Message>
              {quickAt(0)}
              {a.turns.map((turn, i) => (
                <div key={turn.id} className="contents">
                  <TurnView turn={turn} onConfirm={a.confirm} onDismiss={a.dismiss} onPaid={a.markPaid} />
                  {quickAt(i + 1)}
                </div>
              ))}
              <ChatContainerScrollAnchor />
            </ChatContainerContent>
            <div className="absolute bottom-3 start-1/2 -translate-x-1/2 rtl:translate-x-1/2">
              <ScrollButton className="shadow-sm" />
            </div>
          </ChatContainerRoot>

          <div className="border-t bg-background px-4 pt-3">
            <QuickAnswers area={a.config.area} onPick={pickQuick} />
          </div>
          {a.turns.length === 0 && quick.length === 0 && a.config.available && (
            <div className="flex flex-wrap gap-2 bg-background px-4 pt-2">
              {a.config.suggestions.map((s) => (
                <PromptSuggestion key={s} onClick={() => submit(s)} className="h-auto rounded-full px-3 py-1.5 text-xs">{s}</PromptSuggestion>
              ))}
            </div>
          )}

          <div className="bg-background p-3">
            <PromptInput value={input} onValueChange={setInput} onSubmit={() => submit()} isLoading={a.busy}
              disabled={!a.config.available} className="rounded-2xl">
              <PromptInputTextarea placeholder={a.config.available ? t("اكتب سؤالك…", "Type your question…") : reasonText(lang, a.config.reason)} aria-label={t("رسالتك للمساعد", "Your message to the assistant")} />
              <PromptInputActions className="justify-end pt-2">
                <PromptInputAction tooltip={a.busy ? t("أوقف", "Stop") : t("أرسل", "Send")}>
                  <Button size="icon" className="size-8 rounded-full" aria-label={a.busy ? t("أوقف", "Stop") : t("أرسل", "Send")}
                    onClick={a.busy ? a.stop : () => submit()} disabled={!a.busy && !input.trim()}>
                    {a.busy ? <Square className="size-3.5 fill-current" /> : <ArrowUp className="size-4" />}
                  </Button>
                </PromptInputAction>
              </PromptInputActions>
            </PromptInput>
            <p className="mt-2 text-center text-[11px] text-muted-foreground">{t("قد يخطئ المساعد. راجع البطاقة قبل الضغط على «تأكيد».", "The assistant can make mistakes. Check the card before you press “Confirm”.")}</p>
          </div>
        </section>
      )}
    </>
  );
}

function Bubble({ role, children }: { role: "user" | "assistant"; children: string }) {
  return role === "user" ? (
    <MessageContent className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-ee-sm bg-primary px-3.5 py-2 text-sm text-primary-foreground">{children}</MessageContent>
  ) : (
    <MessageContent markdown className="max-w-[90%] rounded-2xl rounded-es-sm border bg-background px-3.5 py-2 text-sm [&_ol]:list-decimal [&_ol]:ps-5 [&_p]:my-1 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:ps-5">{children}</MessageContent>
  );
}

function TurnView({ turn, onConfirm, onDismiss, onPaid }: {
  turn: Turn; onConfirm: (c: Card) => void; onDismiss: (c: Card) => void; onPaid: (c: Card) => void;
}) {
  if (turn.role === "user") {
    return <Message className="justify-end"><Bubble role="user">{turn.text}</Bubble></Message>;
  }
  const lastStep = turn.steps.at(-1);
  return (
    <div className="flex flex-col items-start gap-2">
      {turn.steps.length > 0 && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {turn.steps.map((s, i) => {
            const running = turn.streaming && s === lastStep && !turn.text;
            return (
              <li key={i} className="flex items-center gap-1.5">
                {running ? <Loader variant="circular" size="sm" /> : <Check className="size-3.5 text-primary" />}
                {running ? <TextShimmer>{`${s.label}…`}</TextShimmer> : <span>{s.label}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {turn.text ? (
        <Message className="justify-start"><Bubble role="assistant">{turn.text}</Bubble></Message>
      ) : turn.streaming && turn.steps.length === 0 ? (
        <div className="rounded-2xl border bg-background px-3.5 py-3"><Loader variant="typing" size="sm" /></div>
      ) : null}
      {turn.cards.map((c) => <ActionCard key={c.token} card={c} onConfirm={onConfirm} onDismiss={onDismiss} onPaid={onPaid} />)}
      {turn.error && (
        <p className="flex items-center gap-1.5 text-sm text-destructive"><CircleAlert className="size-4" />{turn.error}</p>
      )}
    </div>
  );
}

function ActionCard({ card, onConfirm, onDismiss, onPaid }: {
  card: Card; onConfirm: (c: Card) => void; onDismiss: (c: Card) => void; onPaid: (c: Card) => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (card.state === "ready") ref.current?.focus(); }, [card.state]);
  if (card.state === "dismissed") {
    return <p className="text-xs text-muted-foreground">{t("أُلغيت البطاقة: ", "Card dismissed: ")}{card.title}</p>;
  }
  return (
    <div ref={ref} tabIndex={-1} className="w-full max-w-[90%] rounded-2xl border-2 border-primary/30 bg-background p-3.5 shadow-sm outline-none">
      <div className="mb-2 flex items-center gap-2">
        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{t("يحتاج تأكيدك", "Needs your confirmation")}</span>
        <h3 className="font-bold">{card.title}</h3>
      </div>
      <ul className="mb-3 space-y-1 text-sm">
        {card.lines.map((l) => <li key={l} className="text-muted-foreground">{l}</li>)}
      </ul>
      {card.state === "ready" && (
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => onConfirm(card)}>{t("تأكيد", "Confirm")}</Button>
          <Button variant="outline" onClick={() => onDismiss(card)}>{t("إلغاء", "Cancel")}</Button>
        </div>
      )}
      {card.state === "running" && <div className="flex items-center gap-2 text-sm"><Loader variant="circular" size="sm" />{t("جارٍ التنفيذ…", "Working…")}</div>}
      {card.state === "done" && (
        <div className="space-y-3">
          <p className="flex items-center gap-1.5 text-sm font-medium text-primary"><Check className="size-4" />{card.message}</p>
          {card.toPay && (
            <PayPanel target={{ bookingId: card.toPay.bookingId }} amount={card.toPay.amount} payBy={card.toPay.payBy} cashAllowed={false} onPaid={() => onPaid(card)} />
          )}
        </div>
      )}
      {card.state === "failed" && <p className="flex items-center gap-1.5 text-sm text-destructive"><CircleAlert className="size-4" />{card.message}</p>}
    </div>
  );
}
