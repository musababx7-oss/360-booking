"use client";
// The page language for client components: useT() for text, useFormat() for dates and money, LangSwitch to change it.
import { createContext, useContext, useMemo } from "react";
import { Languages } from "lucide-react";
import * as fmt from "@/lib/format";
import { LANG_COOKIE, tr, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const LangContext = createContext<Lang>("ar");

export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);

/** t("عربي", "English") returns the text for the page language. */
export function useT() {
  const lang = useLang();
  return useMemo(() => (ar: string, en: string) => tr(lang, ar, en), [lang]);
}

/** Date, time and money formatting in the page language. */
export function useFormat() {
  const lang = useLang();
  return useMemo(() => ({
    dateLong: (d: string | Date) => fmt.dateLong(d, lang),
    dateShort: (d: string | Date) => fmt.dateShort(d, lang),
    time: (d: string | Date) => fmt.time(d, lang),
    money: (n: number) => fmt.money(n, lang),
  }), [lang]);
}

/** Switches between Arabic and English. The choice is kept for a year. */
export function LangSwitch({ className }: { className?: string }) {
  const lang = useLang();
  const next: Lang = lang === "ar" ? "en" : "ar";
  return (
    <button
      type="button"
      lang={next}
      onClick={() => {
        document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
        window.location.reload();
      }}
      className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium hover:bg-muted", className)}
      aria-label={next === "en" ? "Switch to English" : "التبديل إلى العربية"}
    >
      <Languages className="size-4" aria-hidden />
      {next === "en" ? "English" : "العربية"}
    </button>
  );
}
