// The site speaks Arabic and English. The choice is a cookie ("lang"); without it the browser's language decides
// (Arabic browsers get Arabic, everything else English). Links never change: the proxy serves /[lang] behind them.
export const LANGS = ["ar", "en"] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_COOKIE = "lang";

export const isLang = (v: unknown): v is Lang => v === "ar" || v === "en";
export const dirOf = (lang: Lang) => (lang === "ar" ? "rtl" : "ltr");

/** The language for a request: the saved choice first, then the browser's language. */
export function pickLang(cookie: string | undefined | null, acceptLanguage: string | undefined | null): Lang {
  if (isLang(cookie)) return cookie;
  if (!acceptLanguage) return "ar";
  const first = acceptLanguage.split(",")[0]?.trim().toLowerCase() ?? "";
  return first.startsWith("ar") ? "ar" : "en";
}

/** Reads the "lang" cookie out of a Cookie header. */
export const cookieLang = (cookieHeader: string | null | undefined) =>
  /(?:^|;\s*)lang=(ar|en)\b/.exec(cookieHeader ?? "")?.[1] as Lang | undefined;

/** In the browser only: the language of the page being shown. */
export const currentLang = (): Lang =>
  typeof document !== "undefined" && document.documentElement.lang === "en" ? "en" : "ar";

/** Picks the text for a language: t(lang, "عربي", "English"). */
export const tr = (lang: Lang, ar: string, en: string) => (lang === "en" ? en : ar);
